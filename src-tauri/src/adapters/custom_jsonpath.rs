use crate::adapters::nodes::{record_preferred_node, resolve_provider_nodes};
use crate::adapters::{parse_json_f64, BalanceAdapter, FetchOutcome, ResolvedCredentials};
use crate::core::http_client::build_client_with_connect;
use crate::models::{AdapterSchema, ConfigFieldSchema, Provider, SelectOption};
use crate::security::masker::mask_sensitive;
use anyhow::{anyhow, Result};
use async_trait::async_trait;
use reqwest::Method;
use serde_json::{json, Value};
use serde_json_path::JsonPath;
use std::time::Instant;

pub struct CustomJsonPathAdapter;

#[async_trait]
impl BalanceAdapter for CustomJsonPathAdapter {
    fn adapter_type(&self) -> &'static str {
        "custom_jsonpath"
    }

    fn schema(&self) -> AdapterSchema {
        AdapterSchema {
            adapter_type: "custom_jsonpath".into(),
            display_name: "通用 HTTP + JSONPath / Custom REST API".into(),
            description: "通用 REST 余额查询模板：支持 GET/POST、自定义鉴权位置、多节点备用故障转移与 RFC 9535 JSONPath 提取"
                .into(),
            default_base_url: "".into(),
            default_fallback_urls: vec![],
            default_auth_mode: "dpapi".into(),
            default_env_var: "".into(),
            default_unit_name: "USD".into(),
            default_conversion_mode: "usd_live_discount".into(),
            default_conversion_factor: 1.0,
            default_proxy_mode: "direct".into(),
            supports_auto_poll: true,
            fields: vec![
                ConfigFieldSchema {
                    key: "endpoint_path".into(),
                    label: "接口路径 / Endpoint Path (可选)".into(),
                    field_type: "text".into(),
                    placeholder: "留空则直接请求主节点 URL；填写如 /v1/balance 时会拼接到每个主/备节点后".into(),
                    help: "当配置了多个备用域名节点时，将公共路径写在此处即可自动故障转移".into(),
                    default_value: json!(""),
                    options: vec![],
                    is_secret: false,
                },
                ConfigFieldSchema {
                    key: "http_method".into(),
                    label: "HTTP 方法 / Method".into(),
                    field_type: "select".into(),
                    placeholder: "".into(),
                    help: "默认 GET".into(),
                    default_value: json!("GET"),
                    options: vec![
                        SelectOption { value: "GET".into(), label: "GET".into() },
                        SelectOption { value: "POST".into(), label: "POST".into() },
                    ],
                    is_secret: false,
                },
                ConfigFieldSchema {
                    key: "json_path".into(),
                    label: "JSONPath 余额提取路径".into(),
                    field_type: "text".into(),
                    placeholder: "$.data.balance".into(),
                    help: "遵循 RFC 9535，例如 $.data.balance、$.data.credits 或 $.balance_infos[0].total_balance".into(),
                    default_value: json!("$.data.balance"),
                    options: vec![],
                    is_secret: false,
                },
                ConfigFieldSchema {
                    key: "auth_placement".into(),
                    label: "密钥传递方式 / Auth Placement".into(),
                    field_type: "select".into(),
                    placeholder: "".into(),
                    help: "选择将 API Key 放到请求头还是 URL Query 参数".into(),
                    default_value: json!("header_bearer"),
                    options: vec![
                        SelectOption { value: "header_bearer".into(), label: "Header: Authorization: Bearer <Key>".into() },
                        SelectOption { value: "header_raw".into(), label: "Header: 自定义头 = <Key>".into() },
                        SelectOption { value: "query".into(), label: "Query 参数 (?<param>=<Key>)".into() },
                        SelectOption { value: "none".into(), label: "不附加密钥 / None".into() },
                    ],
                    is_secret: false,
                },
                ConfigFieldSchema {
                    key: "auth_param_name".into(),
                    label: "自定义 Header / Query 参数名".into(),
                    field_type: "text".into(),
                    placeholder: "X-API-Key 或 apikey".into(),
                    help: "当传递方式为自定义头或 Query 参数时生效".into(),
                    default_value: json!("apikey"),
                    options: vec![],
                    is_secret: false,
                },
                ConfigFieldSchema {
                    key: "extra_headers_json".into(),
                    label: "附加请求头 / Extra Headers (JSON)".into(),
                    field_type: "textarea".into(),
                    placeholder: r#"{"Accept": "application/json"}"#.into(),
                    help: "可选 JSON 对象，支持 {{API_KEY}} 占位符".into(),
                    default_value: json!("{}"),
                    options: vec![],
                    is_secret: false,
                },
                ConfigFieldSchema {
                    key: "request_body".into(),
                    label: "POST 请求体 / Request Body (JSON)".into(),
                    field_type: "textarea".into(),
                    placeholder: "".into(),
                    help: "仅在 HTTP 方法为 POST 时发送".into(),
                    default_value: json!(""),
                    options: vec![],
                    is_secret: false,
                },
            ],
        }
    }

    async fn fetch_balance(
        &self,
        provider: &Provider,
        creds: &ResolvedCredentials,
    ) -> Result<FetchOutcome> {
        let cfg = &provider.adapter_config;
        let endpoint_path = cfg
            .get("endpoint_path")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim();

        let resolved_nodes = resolve_provider_nodes(provider);
        if resolved_nodes.is_empty() {
            return Err(anyhow!("请至少添加一个有效的节点地址"));
        }

        let placement = cfg
            .get("auth_placement")
            .and_then(|v| v.as_str())
            .unwrap_or("header_bearer");
        if placement != "none" && provider.auth_mode != "none" && creds.primary_secret.is_none() {
            return if provider.auth_mode == "env" {
                Err(anyhow!(
                    "未检测到环境变量 {}，请在系统环境变量中配置或切换为本地 DPAPI 加密存储",
                    provider.auth_env_var
                ))
            } else {
                Err(anyhow!("尚未配置该站点的 API Key"))
            };
        }

        let method_str = cfg
            .get("http_method")
            .and_then(|v| v.as_str())
            .unwrap_or("GET");
        let method = if method_str.eq_ignore_ascii_case("POST") {
            Method::POST
        } else {
            Method::GET
        };
        let jp_str = cfg
            .get("json_path")
            .and_then(|v| v.as_str())
            .unwrap_or("$.data.balance")
            .trim();
        let path = JsonPath::parse(jp_str)
            .map_err(|e| anyhow!("JSONPath 语法错误 ({jp_str}): {e}"))?;

        let param_name = cfg
            .get("auth_param_name")
            .and_then(|v| v.as_str())
            .unwrap_or("apikey")
            .trim();

        let secrets = creds.all_secrets();
        let start = Instant::now();
        let total_timeout = if resolved_nodes.len() > 1 { 8 } else { 12 };
        let mut errors: Vec<String> = Vec::new();

        for node in &resolved_nodes {
            let node_label = node.display_name();
            let url = if endpoint_path.is_empty() {
                node.url.clone()
            } else {
                format!(
                    "{}/{}",
                    node.url.trim_end_matches('/'),
                    endpoint_path.trim_start_matches('/')
                )
            };

            let client =
                match build_client_with_connect(&node.proxy_mode, &node.proxy_url, total_timeout, 5)
                {
                    Ok(c) => c,
                    Err(e) => {
                        errors.push(format!("{node_label}: {e}"));
                        continue;
                    }
                };
            let mut req = client.request(method.clone(), &url);

            if let Some(secret) = creds.primary_secret.as_deref() {
                match placement {
                    "header_bearer" => req = req.bearer_auth(secret),
                    "header_raw" if !param_name.is_empty() => req = req.header(param_name, secret),
                    "query" if !param_name.is_empty() => req = req.query(&[(param_name, secret)]),
                    _ => {}
                }
            }

            if let Some(headers_raw) = cfg.get("extra_headers_json").and_then(|v| v.as_str()) {
                let trimmed = headers_raw.trim();
                if !trimmed.is_empty() && trimmed != "{}" {
                    if let Ok(map) =
                        serde_json::from_str::<serde_json::Map<String, Value>>(trimmed)
                    {
                        for (k, v) in map {
                            if let Some(s) = v.as_str() {
                                let val = if let Some(sec) = creds.primary_secret.as_deref() {
                                    s.replace("{{API_KEY}}", sec)
                                } else {
                                    s.to_string()
                                };
                                req = req.header(k, val);
                            }
                        }
                    }
                }
            }

            if method == Method::POST {
                if let Some(body) = cfg.get("request_body").and_then(|v| v.as_str()) {
                    if !body.trim().is_empty() {
                        req = req
                            .header("Content-Type", "application/json")
                            .body(body.to_string());
                    }
                }
            }

            let resp = match req.send().await {
                Ok(r) => r,
                Err(e) => {
                    errors.push(mask_sensitive(&format!("{node_label}: {e}"), &secrets));
                    continue;
                }
            };

            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            if !status.is_success() {
                let code = status.as_u16();
                let hint = match code {
                    401 => "鉴权失败，请检查密钥是否有效 (HTTP 401)",
                    403 => "无权限访问该接口 (HTTP 403)",
                    404 => "接口地址不存在，请核对 URL 与路径 (HTTP 404)",
                    429 => "请求过于频繁，稍后会自动重试 (HTTP 429)",
                    _ => "接口返回异常",
                };
                errors.push(mask_sensitive(
                    &format!(
                        "{node_label}: {hint} (HTTP {code}): {}",
                        text.chars().take(120).collect::<String>()
                    ),
                    &secrets,
                ));
                continue;
            }

            let json_val: Value = match serde_json::from_str(&text) {
                Ok(v) => v,
                Err(e) => {
                    errors.push(format!("{node_label}: 响应不是有效 JSON ({e})"));
                    continue;
                }
            };

            let matched = path
                .query(&json_val)
                .at_most_one()
                .ok()
                .flatten()
                .or_else(|| path.query(&json_val).first());

            let Some(matched_val) = matched else {
                errors.push(format!("{node_label}: JSONPath `{jp_str}` 未匹配到任何字段"));
                continue;
            };

            let Some(balance) = parse_json_f64(matched_val) else {
                errors.push(format!(
                    "{node_label}: JSONPath `{jp_str}` 匹配到的值不是数字: {matched_val}"
                ));
                continue;
            };

            record_preferred_node(&provider.id, &node.url);

            return Ok(FetchOutcome {
                raw_balance: balance,
                unit_override: None,
                breakdown: json!({
                    "node": node_label,
                    "node_url": node.url,
                    "proxy_mode": node.proxy_mode,
                    "json_path": jp_str,
                    "matched_value": balance
                }),
                latency_ms: start.elapsed().as_millis() as i64,
                is_manual: false,
            });
        }

        Err(anyhow!("{}", errors.join("；")))
    }
}
