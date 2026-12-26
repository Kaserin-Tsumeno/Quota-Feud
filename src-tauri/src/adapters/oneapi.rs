use crate::adapters::nodes::{record_preferred_node, resolve_provider_nodes};
use crate::adapters::{parse_json_f64, BalanceAdapter, FetchOutcome, ResolvedCredentials};
use crate::core::http_client::build_client_with_connect;
use crate::models::{AdapterSchema, ConfigFieldSchema, Provider, SelectOption};
use crate::security::masker::mask_sensitive;
use anyhow::{anyhow, Result};
use async_trait::async_trait;
use chrono::{Duration, Local};
use serde_json::{json, Value};
use std::time::Instant;

pub struct OneApiAdapter;

#[async_trait]
impl BalanceAdapter for OneApiAdapter {
    fn adapter_type(&self) -> &'static str {
        "oneapi_newapi"
    }

    fn schema(&self) -> AdapterSchema {
        AdapterSchema {
            adapter_type: "oneapi_newapi".into(),
            display_name: "通用 One-API / New-API 协议模板".into(),
            description: "优先探测方案 A (/v1/dashboard/billing)，遇到无限额度或关闭账单接口时自动回退方案 B (/api/user/self)"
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
                    key: "billing_mode".into(),
                    label: "探测模式".into(),
                    field_type: "select".into(),
                    placeholder: "".into(),
                    help: "默认自动：先尝试 OpenAI 账单接口（方案 A），失败且填了管理令牌时自动回退方案 B".into(),
                    default_value: json!("auto"),
                    options: vec![
                        SelectOption { value: "auto".into(), label: "自动探测（优先方案 A，失败回退方案 B）".into() },
                        SelectOption { value: "openai_billing".into(), label: "仅方案 A (/v1/dashboard/billing)".into() },
                        SelectOption { value: "newapi_self".into(), label: "仅方案 B (/api/user/self 管理令牌)".into() },
                    ],
                    is_secret: false,
                },
                ConfigFieldSchema {
                    key: "usage_days".into(),
                    label: "方案 A 用量回溯天数".into(),
                    field_type: "number".into(),
                    placeholder: "90".into(),
                    help: "部分中转站 usage 接口限制单次查询跨度（默认 90 天）".into(),
                    default_value: json!(90),
                    options: vec![],
                    is_secret: false,
                },
                ConfigFieldSchema {
                    key: "quota_per_usd".into(),
                    label: "方案 B 额度换算率 (Quota / 1 USD)".into(),
                    field_type: "number".into(),
                    placeholder: "500000".into(),
                    help: "New-API / One-API 默认 500000 quota = $1.00".into(),
                    default_value: json!(500000),
                    options: vec![],
                    is_secret: false,
                },
                ConfigFieldSchema {
                    key: "new_api_user".into(),
                    label: "方案 B 用户 ID (New-Api-User)".into(),
                    field_type: "text".into(),
                    placeholder: "例如 12345".into(),
                    help: "若站点关闭了 /v1/dashboard/billing，在后台个人设置查看 User ID".into(),
                    default_value: json!(""),
                    options: vec![],
                    is_secret: false,
                },
                ConfigFieldSchema {
                    key: "access_token".into(),
                    label: "方案 B 管理令牌 (AccessToken，必填以查账户余额)".into(),
                    field_type: "secret".into(),
                    placeholder: "在网页后台「个人设置」生成系统访问令牌（不是 sk- 开头的接口密钥）".into(),
                    help: "注意：普通 sk- 密钥只能调用模型，查询 /api/user/self 账户余额必须填后台「系统访问令牌」并搭配上方数字 User ID；本地 DPAPI 加密保存".into(),
                    default_value: json!(""),
                    options: vec![],
                    is_secret: true,
                },
            ],
        }
    }

    async fn fetch_balance(
        &self,
        provider: &Provider,
        creds: &ResolvedCredentials,
    ) -> Result<FetchOutcome> {
        let resolved_nodes = resolve_provider_nodes(provider);
        if resolved_nodes.is_empty() {
            return Err(anyhow!("请至少添加一个中转站节点地址（如 https://api.example.com）"));
        }

        let mode = provider
            .adapter_config
            .get("billing_mode")
            .and_then(|v| v.as_str())
            .unwrap_or("auto");

        let secrets = creds.all_secrets();
        let start = Instant::now();
        let try_plan_a = mode == "auto" || mode == "openai_billing";
        let try_plan_b = mode == "auto" || mode == "newapi_self";
        let total_timeout = if resolved_nodes.len() > 1 { 8 } else { 12 };

        let access_token = creds.extra_secrets.get("access_token").map(String::as_str);
        let user_id = provider
            .adapter_config
            .get("new_api_user")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim();
        let fallback_token = if mode == "newapi_self" {
            creds.primary_secret.as_deref()
        } else {
            None
        };
        let effective_token = access_token.or(fallback_token);

        let mut errors: Vec<String> = Vec::new();
        let multi = resolved_nodes.len() > 1;

        for node in &resolved_nodes {
            let base = node.url.trim().trim_end_matches('/');
            let node_label = node.display_name();
            let client =
                match build_client_with_connect(&node.proxy_mode, &node.proxy_url, total_timeout, 5)
                {
                    Ok(c) => c,
                    Err(e) => {
                        errors.push(if multi {
                            format!("{node_label}: {e}")
                        } else {
                            e.to_string()
                        });
                        continue;
                    }
                };

            let mut plan_a_err: Option<String> = None;

            if try_plan_a {
                if let Some(api_key) = creds.primary_secret.as_deref() {
                    match fetch_plan_a(&client, base, api_key, provider, &secrets, start).await {
                        Ok(mut outcome) => {
                            record_preferred_node(&provider.id, &node.url);
                            if let Some(obj) = outcome.breakdown.as_object_mut() {
                                obj.insert("node".into(), json!(node_label));
                                obj.insert("node_url".into(), json!(node.url));
                                obj.insert("proxy_mode".into(), json!(node.proxy_mode));
                            }
                            return Ok(outcome);
                        }
                        Err(e) => {
                            plan_a_err = Some(e.to_string());
                            if !try_plan_b {
                                errors.push(if multi {
                                    format!("{node_label}: {e}")
                                } else {
                                    e.to_string()
                                });
                                continue;
                            }
                        }
                    }
                } else if !try_plan_b {
                    return Err(anyhow!("尚未配置中转站 API Key"));
                } else {
                    plan_a_err = Some("未配置主 API Key".into());
                }
            }

            if try_plan_b {
                if let Some(token) = effective_token {
                    match fetch_plan_b(&client, base, token, user_id, provider, &secrets, start)
                        .await
                    {
                        Ok(mut outcome) => {
                            record_preferred_node(&provider.id, &node.url);
                            if let Some(obj) = outcome.breakdown.as_object_mut() {
                                obj.insert("node".into(), json!(node_label));
                                obj.insert("node_url".into(), json!(node.url));
                                obj.insert("proxy_mode".into(), json!(node.proxy_mode));
                            }
                            return Ok(outcome);
                        }
                        Err(e) => {
                            let msg = if let Some(err_a) = plan_a_err {
                                format!("{err_a}；回退方案 B 也失败：{e}")
                            } else {
                                e.to_string()
                            };
                            errors.push(if multi {
                                format!("{node_label}: {msg}")
                            } else {
                                msg
                            });
                        }
                    }
                } else if let Some(err_a) = plan_a_err {
                    return Err(anyhow!(
                        "{err_a}（点「配置」填入后台「个人设置」里的系统访问令牌 AccessToken 与数字用户 ID 即可）"
                    ));
                } else {
                    return Err(anyhow!(
                        "尚未配置管理令牌：请点「配置」填入后台「个人设置」里的系统访问令牌 (AccessToken) 与数字用户 ID"
                    ));
                }
            }
        }

        if errors.is_empty() {
            Err(anyhow!("无法探测该站点余额"))
        } else {
            Err(anyhow!("{}", errors.join("；")))
        }
    }
}

async fn fetch_plan_a(
    client: &reqwest::Client,
    base: &str,
    api_key: &str,
    provider: &Provider,
    secrets: &[&str],
    start: Instant,
) -> Result<FetchOutcome> {
    let sub_url = format!("{base}/v1/dashboard/billing/subscription");
    let sub_resp = client
        .get(&sub_url)
        .bearer_auth(api_key)
        .send()
        .await
        .map_err(|e| anyhow!("{}", mask_sensitive(&e.to_string(), secrets)))?;

    let sub_status = sub_resp.status();
    let sub_text = sub_resp.text().await.unwrap_or_default();
    if !sub_status.is_success() {
        let code = sub_status.as_u16();
        let hint = match code {
            401 => "API Key 无效或已过期 (HTTP 401)，请检查配置中的密钥",
            403 => "站点禁止通过 OpenAI 账单接口查余额 (HTTP 403)，请改用方案 B（系统访问令牌 + 用户 ID）",
            404 => "站点已关闭 OpenAI 账单接口 (HTTP 404)，请改用方案 B（系统访问令牌 + 用户 ID）",
            _ => "账单接口请求失败",
        };
        return Err(anyhow!("{hint} (HTTP {code})"));
    }

    let sub_json: Value =
        serde_json::from_str(&sub_text).map_err(|e| anyhow!("subscription 非 JSON: {e}"))?;
    let hard_limit = sub_json
        .get("hard_limit_usd")
        .or_else(|| sub_json.get("system_hard_limit_usd"))
        .and_then(parse_json_f64)
        .ok_or_else(|| anyhow!("subscription 响应缺少 hard_limit_usd"))?;

    let usage_days = provider
        .adapter_config
        .get("usage_days")
        .and_then(parse_json_f64)
        .unwrap_or(90.0)
        .clamp(1.0, 3650.0) as i64;
    let now = Local::now();
    let start_date = (now - Duration::days(usage_days)).format("%Y-%m-%d").to_string();
    let end_date = (now + Duration::days(1)).format("%Y-%m-%d").to_string();

    let usage_url = format!(
        "{base}/v1/dashboard/billing/usage?start_date={start_date}&end_date={end_date}"
    );
    let usage_resp = client
        .get(&usage_url)
        .bearer_auth(api_key)
        .send()
        .await
        .map_err(|e| anyhow!("{}", mask_sensitive(&e.to_string(), secrets)))?;

    let usage_status = usage_resp.status();
    let usage_text = usage_resp.text().await.unwrap_or_default();
    let used_usd = if usage_status.is_success() {
        serde_json::from_str::<Value>(&usage_text)
            .ok()
            .and_then(|v| v.get("total_usage").and_then(parse_json_f64))
            .map(|cents| cents / 100.0)
            .unwrap_or(0.0)
    } else {
        0.0
    };

    let remaining = (hard_limit - used_usd).max(0.0);
    // One-API / New-API returns hard_limit_usd = 100,000,000 for "Unlimited Quota" API keys.
    // In that case Plan A cannot know the real account balance, so fail over to Plan B (/api/user/self).
    if hard_limit >= 10_000_000.0 {
        return Err(anyhow!(
            "当前 Key 为「无限额度」令牌（已用 ${used_usd:.2}），方案 A 无法读取账户真实余额；请补填方案 B 的 AccessToken 与 New-Api-User"
        ));
    }
    Ok(FetchOutcome {
        raw_balance: remaining,
        unit_override: Some("USD".into()),
        breakdown: json!({
            "plan": "A (/v1/dashboard/billing)",
            "hard_limit_usd": hard_limit,
            "used_usd": used_usd,
            "remaining_usd": remaining
        }),
        latency_ms: start.elapsed().as_millis() as i64,
        is_manual: false,
    })
}

async fn fetch_plan_b(
    client: &reqwest::Client,
    base: &str,
    access_token: &str,
    user_id: &str,
    provider: &Provider,
    secrets: &[&str],
    start: Instant,
) -> Result<FetchOutcome> {
    let url = format!("{base}/api/user/self");
    let mut req = client.get(&url).bearer_auth(access_token);
    if !user_id.is_empty() {
        req = req.header("New-Api-User", user_id);
        req = req.header("Rix-Api-User", user_id);
    }

    let resp = req
        .send()
        .await
        .map_err(|e| anyhow!("{}", mask_sensitive(&e.to_string(), secrets)))?;
    let status = resp.status();
    let text = resp.text().await.unwrap_or_default();
    if !status.is_success() {
        let code = status.as_u16();
        let hint = match code {
            401 => "鉴权失败 (HTTP 401)：请填写中转站网页后台「个人设置」中的「系统访问令牌 (AccessToken)」和数字「用户 ID (New-Api-User)」，注意不能用普通 sk- 接口密钥",
            403 => "无权限访问 (HTTP 403)：请核对「用户 ID (New-Api-User)」是否与令牌所属账号一致",
            404 => "未找到 /api/user/self 接口 (HTTP 404)：该中转站可能不是标准 One-API / New-API 架构",
            _ => "查询账户余额失败",
        };
        return Err(anyhow!("{hint} (HTTP {code})"));
    }

    let json_val: Value =
        serde_json::from_str(&text).map_err(|e| anyhow!("/api/user/self 非 JSON: {e}"))?;
    let data = json_val
        .get("data")
        .ok_or_else(|| anyhow!("/api/user/self 响应缺少 data"))?;

    let quota = data
        .get("quota")
        .and_then(parse_json_f64)
        .ok_or_else(|| anyhow!("/api/user/self 缺少 data.quota"))?;
    let used_quota = data
        .get("used_quota")
        .and_then(parse_json_f64)
        .unwrap_or(0.0);
    let quota_per_usd = provider
        .adapter_config
        .get("quota_per_usd")
        .and_then(parse_json_f64)
        .filter(|v| *v > 0.0)
        .unwrap_or(500_000.0);

    let remaining_usd = quota / quota_per_usd;
    let used_usd = used_quota / quota_per_usd;

    Ok(FetchOutcome {
        raw_balance: remaining_usd,
        unit_override: Some("USD".into()),
        breakdown: json!({
            "plan": "B (/api/user/self)",
            "quota": quota,
            "used_quota": used_quota,
            "quota_per_usd": quota_per_usd,
            "remaining_usd": remaining_usd,
            "used_usd": used_usd,
            "username": data.get("username").and_then(|v| v.as_str()).unwrap_or("")
        }),
        latency_ms: start.elapsed().as_millis() as i64,
        is_manual: false,
    })
}
