use crate::models::Provider;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::{OnceLock, RwLock};

fn default_inherit() -> String {
    "inherit".to_string()
}

fn default_true() -> bool {
    true
}

/// 存放在 `adapter_config.nodes` 中的单个节点定义（零数据库表迁移，兼容旧配置）
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct ProviderNode {
    #[serde(default)]
    pub label: String,
    pub url: String,
    /// "inherit" | "direct" | "system" | "custom"
    #[serde(default = "default_inherit")]
    pub proxy_mode: String,
    #[serde(default)]
    pub proxy_url: String,
    #[serde(default = "default_true")]
    pub enabled: bool,
}

/// 解析完继承代理后的可执行节点
#[derive(Debug, Clone, PartialEq)]
pub struct ResolvedNode {
    pub label: String,
    pub url: String,
    pub proxy_mode: String,
    pub proxy_url: String,
}

impl ResolvedNode {
    /// 用于界面和报错展示的友好节点名
    pub fn display_name(&self) -> String {
        let trimmed_label = self.label.trim();
        let host = self
            .url
            .split_once("://")
            .map(|(_, rest)| rest.split('/').next().unwrap_or(rest))
            .unwrap_or(&self.url);
        if trimmed_label.is_empty() {
            host.to_string()
        } else {
            format!("{trimmed_label} ({host})")
        }
    }
}

fn preferred_store() -> &'static RwLock<HashMap<String, String>> {
    static STORE: OnceLock<RwLock<HashMap<String, String>>> = OnceLock::new();
    STORE.get_or_init(|| RwLock::new(HashMap::new()))
}

fn normalize_url(u: &str) -> String {
    u.trim().trim_end_matches('/').to_string()
}

/// 记录某站点最近一次成功通信的节点 URL
pub fn record_preferred_node(provider_id: &str, url: &str) {
    if provider_id.trim().is_empty() {
        return;
    }
    let norm = normalize_url(url);
    if norm.is_empty() {
        return;
    }
    if let Ok(mut guard) = preferred_store().write() {
        guard.insert(provider_id.to_string(), norm);
    }
}

/// 仅当内存中尚未记录该站点首选节点时，用历史快照预热（支持跨重启记住上次通的节点）
pub fn seed_preferred_node(provider_id: &str, url: &str) {
    if provider_id.trim().is_empty() {
        return;
    }
    let norm = normalize_url(url);
    if norm.is_empty() {
        return;
    }
    if let Ok(mut guard) = preferred_store().write() {
        guard.entry(provider_id.to_string()).or_insert(norm);
    }
}

pub fn get_preferred_node(provider_id: &str) -> Option<String> {
    if provider_id.trim().is_empty() {
        return None;
    }
    preferred_store()
        .read()
        .ok()
        .and_then(|g| g.get(provider_id).cloned())
}

fn push_unique_node(
    nodes: &mut Vec<ResolvedNode>,
    provider: &Provider,
    label: String,
    url: String,
    proxy_mode: String,
    proxy_url: String,
) {
    let clean_url = url.trim().to_string();
    if clean_url.is_empty() {
        return;
    }
    let norm = normalize_url(&clean_url);
    if nodes.iter().any(|n| normalize_url(&n.url) == norm) {
        return;
    }
    let (eff_mode, eff_proxy) = match proxy_mode.trim() {
        "direct" => ("direct".to_string(), String::new()),
        "system" => ("system".to_string(), String::new()),
        "custom" => {
            let pu = if proxy_url.trim().is_empty() {
                provider.proxy_url.clone()
            } else {
                proxy_url.trim().to_string()
            };
            ("custom".to_string(), pu)
        }
        _ => (provider.proxy_mode.clone(), provider.proxy_url.clone()),
    };
    nodes.push(ResolvedNode {
        label: label.trim().to_string(),
        url: clean_url,
        proxy_mode: eff_mode,
        proxy_url: eff_proxy,
    });
}

/// 解析站点全部已启用节点：
/// - 优先读取 `adapter_config.nodes`
/// - 若未配置则自动兼容旧字段 `base_url` + `fallback_urls`
/// - 自动把上次成功的节点置顶（顺序切换 + 记住上次成功节点）
pub fn resolve_provider_nodes(provider: &Provider) -> Vec<ResolvedNode> {
    let mut nodes: Vec<ResolvedNode> = Vec::new();

    if let Some(raw_arr) = provider.adapter_config.get("nodes").and_then(|v| v.as_array()) {
        if !raw_arr.is_empty() {
            for item in raw_arr {
                if let Ok(n) = serde_json::from_value::<ProviderNode>(item.clone()) {
                    if n.enabled {
                        push_unique_node(&mut nodes, provider, n.label, n.url, n.proxy_mode, n.proxy_url);
                    }
                }
            }
        }
    }

    if nodes.is_empty() {
        push_unique_node(
            &mut nodes,
            provider,
            String::new(),
            provider.base_url.clone(),
            "inherit".to_string(),
            String::new(),
        );
        for fb in &provider.fallback_urls {
            push_unique_node(
                &mut nodes,
                provider,
                String::new(),
                fb.clone(),
                "inherit".to_string(),
                String::new(),
            );
        }
    }

    order_nodes_with_preferred(&provider.id, nodes)
}

pub fn order_nodes_with_preferred(
    provider_id: &str,
    mut nodes: Vec<ResolvedNode>,
) -> Vec<ResolvedNode> {
    if nodes.len() <= 1 {
        return nodes;
    }
    if let Some(pref) = get_preferred_node(provider_id) {
        if let Some(pos) = nodes.iter().position(|n| normalize_url(&n.url) == pref) {
            if pos > 0 {
                let item = nodes.remove(pos);
                nodes.insert(0, item);
            }
        }
    }
    nodes
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn sample_provider(adapter_config: serde_json::Value) -> Provider {
        Provider {
            id: "test-multi-node".into(),
            name: "Grsai".into(),
            adapter_type: "custom_jsonpath".into(),
            enabled: true,
            sort_order: 1,
            base_url: "https://grsai.dakka.com.cn".into(),
            fallback_urls: vec!["https://api.grsai.com".into()],
            auth_mode: "none".into(),
            auth_env_var: String::new(),
            auth_secret_enc: None,
            extra_secrets_enc: None,
            adapter_config,
            proxy_mode: "direct".into(),
            proxy_url: "http://127.0.0.1:7890".into(),
            unit_name: "pts".into(),
            conversion_mode: "divide_by".into(),
            conversion_factor: 20000.0,
            alert_threshold_cny: None,
            alert_threshold_raw: None,
            alert_cooldown_min: 360,
            last_alert_at: None,
            created_at: String::new(),
            updated_at: String::new(),
        }
    }

    #[test]
    fn falls_back_to_legacy_base_and_fallback_urls() {
        let p = sample_provider(json!({}));
        let nodes = resolve_provider_nodes(&p);
        assert_eq!(nodes.len(), 2);
        assert_eq!(nodes[0].url, "https://grsai.dakka.com.cn");
        assert_eq!(nodes[0].proxy_mode, "direct");
        assert_eq!(nodes[1].url, "https://api.grsai.com");
    }

    #[test]
    fn parses_per_node_proxy_and_skips_disabled() {
        let p = sample_provider(json!({
            "nodes": [
                { "label": "国内", "url": "https://grsai.dakka.com.cn", "proxy_mode": "direct", "enabled": true },
                { "label": "已禁用", "url": "https://disabled.example.com", "proxy_mode": "direct", "enabled": false },
                { "label": "海外", "url": "https://api.grsai.com", "proxy_mode": "system", "enabled": true },
                { "label": "自定义", "url": "https://grsaiapi.com", "proxy_mode": "custom", "proxy_url": "http://127.0.0.1:7897", "enabled": true }
            ]
        }));
        let nodes = resolve_provider_nodes(&p);
        assert_eq!(nodes.len(), 3);
        assert_eq!(nodes[0].proxy_mode, "direct");
        assert_eq!(nodes[1].proxy_mode, "system");
        assert_eq!(nodes[2].proxy_mode, "custom");
        assert_eq!(nodes[2].proxy_url, "http://127.0.0.1:7897");
    }

    #[test]
    fn prioritizes_last_successful_node() {
        let mut p = sample_provider(json!({
            "nodes": [
                { "label": "国内", "url": "https://grsai.dakka.com.cn/", "proxy_mode": "direct", "enabled": true },
                { "label": "海外", "url": "https://api.grsai.com", "proxy_mode": "system", "enabled": true }
            ]
        }));
        p.id = "test-pref-order".into();
        record_preferred_node(&p.id, "https://api.grsai.com/");
        let nodes = resolve_provider_nodes(&p);
        assert_eq!(nodes[0].url, "https://api.grsai.com");
        assert_eq!(nodes[1].url, "https://grsai.dakka.com.cn/");
    }
}
