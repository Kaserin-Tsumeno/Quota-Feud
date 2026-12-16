use crate::core::http_client::build_client;
use crate::models::Provider;
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use regex::Regex;
use std::sync::OnceLock;

fn icon_link_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r#"(?is)<link[^>]+rel=["'][^"']*icon[^"']*["'][^>]*href=["']([^"']+)["']"#)
            .expect("valid regex")
    })
}

fn icon_link_rev_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r#"(?is)<link[^>]+href=["']([^"']+)["'][^>]*rel=["'][^"']*icon[^"']*["']"#)
            .expect("valid regex")
    })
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

fn build_candidate_origins(provider: &Provider) -> Vec<String> {
    let mut origins = Vec::new();
    let mut push_unique = |o: String| {
        if !o.is_empty() && !origins.contains(&o) {
            origins.push(o);
        }
    };

    if let Some((scheme, host)) = extract_origin(&provider.base_url) {
        push_unique(format!("{scheme}://{host}"));
        if let Some(stripped) = host.strip_prefix("api.") {
            push_unique(format!("{scheme}://{stripped}"));
            push_unique(format!("{scheme}://www.{stripped}"));
        }
    }

    for fb in &provider.fallback_urls {
        if let Some((scheme, host)) = extract_origin(fb) {
            push_unique(format!("{scheme}://{host}"));
            if let Some(stripped) = host.strip_prefix("api.") {
                push_unique(format!("{scheme}://{stripped}"));
                push_unique(format!("{scheme}://www.{stripped}"));
            }
        }
    }

    origins
}

fn detect_image_mime(bytes: &[u8], content_type: &str) -> Option<&'static str> {
    if bytes.is_empty() || bytes.len() > 262_144 {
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
    if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        return Some("image/webp");
    }
    let head = String::from_utf8_lossy(&bytes[..bytes.len().min(256)]);
    if head.contains("<svg") || content_type.contains("image/svg+xml") {
        return Some("image/svg+xml");
    }
    None
}

async fn try_fetch_image(client: &reqwest::Client, url: &str) -> Option<String> {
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

fn resolve_href(origin: &str, href: &str) -> String {
    let h = href.trim();
    if h.starts_with("http://") || h.starts_with("https://") {
        h.to_string()
    } else if h.starts_with("//") {
        format!("https:{h}")
    } else if h.starts_with('/') {
        format!("{}{h}", origin.trim_end_matches('/'))
    } else {
        format!("{}/{h}", origin.trim_end_matches('/'))
    }
}

/// Attempts to fetch a site's favicon like a browser bookmark (trying /favicon.ico, /favicon.png,
/// and HTML <link rel="icon"> tags), returning a base64 data URI if found.
pub async fn fetch_provider_favicon(provider: &Provider) -> Option<String> {
    let client = build_client(&provider.proxy_mode, &provider.proxy_url, 6).ok()?;
    let origins = build_candidate_origins(provider);

    for origin in &origins {
        // 1. Direct common favicon paths
        for path in ["/favicon.ico", "/favicon.png", "/favicon.svg", "/logo.png"] {
            let url = format!("{origin}{path}");
            if let Some(data_uri) = try_fetch_image(&client, &url).await {
                return Some(data_uri);
            }
        }

        // 2. Parse <link rel="icon"> from homepage HTML
        if let Ok(resp) = client.get(origin).send().await {
            if resp.status().is_success() {
                if let Ok(html) = resp.text().await {
                    let snippet = &html[..html.len().min(16_384)];
                    let href = icon_link_re()
                        .captures(snippet)
                        .or_else(|| icon_link_rev_re().captures(snippet))
                        .and_then(|c| c.get(1))
                        .map(|m| m.as_str().to_string());
                    if let Some(h) = href {
                        if h.starts_with("data:image/") {
                            return Some(h);
                        }
                        let icon_url = resolve_href(origin, &h);
                        if let Some(data_uri) = try_fetch_image(&client, &icon_url).await {
                            return Some(data_uri);
                        }
                    }
                }
            }
        }
    }

    None
}
