use crate::adapters::nodes::resolve_provider_nodes;
use crate::core::http_client::build_client_with_connect;
use crate::models::Provider;
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use regex::Regex;
use serde_json::Value;
use std::sync::OnceLock;

/// 单张图标的最大字节数（与前端上传上限保持一致）
pub const MAX_ICON_BYTES: usize = 262_144;

fn link_tag_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r#"(?is)<link\b[^>]*>"#).expect("valid regex"))
}

fn attr_re(name: &str) -> Regex {
    Regex::new(&format!(r#"(?is)\b{name}\s*=\s*["']([^"']+)["']"#)).expect("valid regex")
}

fn rel_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| attr_re("rel"))
}

fn href_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| attr_re("href"))
}

fn extract_origin(url: &str) -> Option<(String, String)> {
    let trimmed = url.trim();
    let (scheme, rest) = trimmed.split_once("://")?;
    let host_port = rest.split('/').next()?.trim();
    if host_port.is_empty() {
        return None;
    }
    Some((scheme.to_lowercase(), host_port.to_lowercase()))
}

fn origin_candidates(url: &str) -> Vec<String> {
    let mut origins = Vec::new();
    let mut push_unique = |o: String| {
        if !o.is_empty() && !origins.contains(&o) {
            origins.push(o);
        }
    };
    if let Some((scheme, host)) = extract_origin(url) {
        push_unique(format!("{scheme}://{host}"));
        if let Some(stripped) = host.strip_prefix("api.") {
            push_unique(format!("{scheme}://{stripped}"));
            push_unique(format!("{scheme}://www.{stripped}"));
        }
    }
    origins
}

pub fn detect_image_mime(bytes: &[u8], content_type: &str) -> Option<&'static str> {
    if bytes.is_empty() || bytes.len() > MAX_ICON_BYTES {
        return None;
    }
    if bytes.starts_with(&[0x89, 0x50, 0x4E, 0x47]) {
        return Some("image/png");
    }
    if bytes.starts_with(&[0x00, 0x00, 0x01, 0x00]) || bytes.starts_with(&[0x00, 0x00, 0x02, 0x00]) {
        return Some("image/x-icon");
    }
    if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        return Some("image/jpeg");
    }
    if bytes.starts_with(b"GIF8") {
        return Some("image/gif");
    }
    if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        return Some("image/webp");
    }
    let head = String::from_utf8_lossy(&bytes[..bytes.len().min(512)]);
    if head.contains("<svg") || content_type.contains("image/svg+xml") {
        return Some("image/svg+xml");
    }
    None
}

/// 下载一张图片并转为 data URI；非图片、过大、HTTP 失败均返回 None。
pub async fn try_fetch_image(client: &reqwest::Client, url: &str) -> Option<String> {
    let resp = client.get(url).send().await.ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let ct = resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_lowercase();
    let bytes = resp.bytes().await.ok()?;
    let mime = detect_image_mime(&bytes, &ct)?;
    Some(format!("data:{mime};base64,{}", B64.encode(&bytes)))
}

pub fn resolve_href(origin: &str, href: &str) -> String {
    let h = href.trim();
    if h.starts_with("http://") || h.starts_with("https://") || h.starts_with("data:") {
        h.to_string()
    } else if h.starts_with("//") {
        format!("https:{h}")
    } else if h.starts_with('/') {
        format!("{}{h}", origin.trim_end_matches('/'))
    } else {
        format!("{}/{h}", origin.trim_end_matches('/'))
    }
}

/// 从网页 HTML 中提取站点自己声明的图标地址，按清晰度优先级排序：
/// apple-touch-icon（通常 180px）> icon / shortcut icon。排除 mask-icon（单色剪影）。
pub fn extract_icon_hrefs(html: &str) -> Vec<String> {
    let mut touch = Vec::new();
    let mut normal = Vec::new();
    for tag in link_tag_re().find_iter(html) {
        let tag = tag.as_str();
        let rel = match rel_re().captures(tag).and_then(|c| c.get(1)) {
            Some(m) => m.as_str().to_lowercase(),
            None => continue,
        };
        let href = match href_re().captures(tag).and_then(|c| c.get(1)) {
            Some(m) => m.as_str().trim().to_string(),
            None => continue,
        };
        if href.is_empty() || rel.contains("mask-icon") {
            continue;
        }
        let tokens: Vec<&str> = rel.split_whitespace().collect();
        if tokens.iter().any(|t| t.starts_with("apple-touch-icon")) {
            touch.push(href);
        } else if tokens.iter().any(|t| *t == "icon") {
            normal.push(href);
        }
    }
    touch.extend(normal);
    touch.dedup();
    touch
}

/// 从 One-API / New-API 的 `/api/status` 响应中提取站长自定义的 Logo 地址。
pub fn extract_status_logo(body: &Value) -> Option<String> {
    let data = body.get("data").unwrap_or(body);
    let logo = data.get("logo")?.as_str()?.trim();
    if logo.is_empty() {
        None
    } else {
        Some(logo.to_string())
    }
}

async fn fetch_href(client: &reqwest::Client, origin: &str, href: &str) -> Option<String> {
    if href.starts_with("data:image/") {
        return if href.len() <= MAX_ICON_BYTES * 2 {
            Some(href.to_string())
        } else {
            None
        };
    }
    try_fetch_image(client, &resolve_href(origin, href)).await
}

/// 抓取站点图标，返回 data URI。顺序：
/// 1. 逐节点使用各自独立代理策略（上次成功节点优先）
/// 2. One-API / New-API 中转站：`/api/status` 中站长设置的 Logo
/// 3. 首页 HTML 声明的图标（apple-touch-icon 优先）
/// 4. 常见路径 `/favicon.ico` 等
pub async fn fetch_provider_favicon(provider: &Provider) -> Option<String> {
    let nodes = resolve_provider_nodes(provider);
    let mut visited = Vec::<String>::new();

    for node in &nodes {
        let Ok(client) = build_client_with_connect(&node.proxy_mode, &node.proxy_url, 6, 4) else {
            continue;
        };

        for origin in origin_candidates(&node.url) {
            let dedup_key = format!("{}|{}|{origin}", node.proxy_mode, node.proxy_url);
            if visited.contains(&dedup_key) {
                continue;
            }
            visited.push(dedup_key);

            if provider.adapter_type == "oneapi_newapi" {
                if let Ok(resp) = client.get(format!("{origin}/api/status")).send().await {
                    if resp.status().is_success() {
                        if let Ok(body) = resp.json::<Value>().await {
                            if let Some(logo) = extract_status_logo(&body) {
                                if let Some(d) = fetch_href(&client, &origin, &logo).await {
                                    return Some(d);
                                }
                            }
                        }
                    }
                }
            }

            if let Ok(resp) = client.get(&origin).send().await {
                if resp.status().is_success() {
                    if let Ok(html) = resp.text().await {
                        let cut = html
                            .char_indices()
                            .nth(65_536)
                            .map(|(i, _)| i)
                            .unwrap_or(html.len());
                        for href in extract_icon_hrefs(&html[..cut]) {
                            if let Some(d) = fetch_href(&client, &origin, &href).await {
                                return Some(d);
                            }
                        }
                    }
                }
            }

            for path in ["/favicon.ico", "/favicon.png", "/favicon.svg", "/logo.png"] {
                if let Some(d) = try_fetch_image(&client, &format!("{origin}{path}")).await {
                    return Some(d);
                }
            }
        }
    }

    None
}

/// 校验用户上传的自定义图标 data URI。
pub fn validate_custom_icon(data_uri: &str) -> Result<(), String> {
    let d = data_uri.trim();
    let Some(rest) = d.strip_prefix("data:image/") else {
        return Err("图标必须是图片（data:image/...）".into());
    };
    let Some((_, b64)) = rest.split_once(";base64,") else {
        return Err("图标必须是 base64 编码".into());
    };
    let bytes = B64
        .decode(b64.trim())
        .map_err(|_| "图标 base64 解码失败".to_string())?;
    if bytes.len() > MAX_ICON_BYTES {
        return Err(format!(
            "图标过大（{} KB），请小于 {} KB",
            bytes.len() / 1024,
            MAX_ICON_BYTES / 1024
        ));
    }
    if detect_image_mime(&bytes, if d.contains("svg") { "image/svg+xml" } else { "" }).is_none() {
        return Err("无法识别的图片格式".into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn prefers_apple_touch_icon_and_skips_mask_icon() {
        let html = r##"
            <link rel="mask-icon" href="/mask.svg" color="#000">
            <link rel="icon" type="image/png" href="/favicon-32.png">
            <link href="/apple.png" rel="apple-touch-icon" sizes="180x180">
            <link rel="stylesheet" href="/x.css">
        "##;
        assert_eq!(extract_icon_hrefs(html), vec!["/apple.png", "/favicon-32.png"]);
    }

    #[test]
    fn handles_shortcut_icon_and_single_quotes() {
        let html = "<LINK REL='shortcut icon' HREF='//cdn.example.com/i.ico'>";
        assert_eq!(extract_icon_hrefs(html), vec!["//cdn.example.com/i.ico"]);
        assert_eq!(
            resolve_href("https://a.com", "//cdn.example.com/i.ico"),
            "https://cdn.example.com/i.ico"
        );
    }

    #[test]
    fn extracts_newapi_status_logo() {
        let body = json!({"success": true, "data": {"logo": " https://x.com/logo.png ", "system_name": "X"}});
        assert_eq!(extract_status_logo(&body).as_deref(), Some("https://x.com/logo.png"));
        assert_eq!(extract_status_logo(&json!({"data": {"logo": ""}})), None);
        assert_eq!(extract_status_logo(&json!({"data": {}})), None);
    }

    #[test]
    fn validates_custom_icon() {
        let png = [0x89u8, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0];
        let ok = format!("data:image/png;base64,{}", B64.encode(png));
        assert!(validate_custom_icon(&ok).is_ok());
        assert!(validate_custom_icon("data:text/plain;base64,AAAA").is_err());
        let big = vec![0x89u8; MAX_ICON_BYTES + 10];
        let too_big = format!("data:image/png;base64,{}", B64.encode(big));
        assert!(validate_custom_icon(&too_big).is_err());
        let not_img = format!("data:image/png;base64,{}", B64.encode(b"hello world"));
        assert!(validate_custom_icon(&not_img).is_err());
    }
}
