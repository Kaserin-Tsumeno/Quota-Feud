use crate::adapters::{parse_json_f64, BalanceAdapter, FetchOutcome, ResolvedCredentials};
use crate::models::{AdapterSchema, ConfigFieldSchema, Provider};
use anyhow::{anyhow, Result};
use async_trait::async_trait;
use serde_json::{json, Value};
use std::process::Command;
use std::time::Instant;

pub struct ManualExternalAdapter;

#[async_trait]
impl BalanceAdapter for ManualExternalAdapter {
    fn adapter_type(&self) -> &'static str {
        "manual_external"
    }

    fn schema(&self) -> AdapterSchema {
        AdapterSchema {
            adapter_type: "manual_external".into(),
            display_name: "手动记账 / 外部脚本 / CLI 同步".into(),
            description: "适用于暂无公开余额接口的平台；支持界面手动更新、CLI 推送或定时调用本地脚本获取余额"
                .into(),
            default_base_url: "".into(),
            default_fallback_urls: vec![],
            default_auth_mode: "none".into(),
            default_env_var: "".into(),
            default_unit_name: "credits".into(),
            default_conversion_mode: "points_only".into(),
            default_conversion_factor: 1.0,
            default_proxy_mode: "direct".into(),
            supports_auto_poll: false,
            fields: vec![
                ConfigFieldSchema {
                    key: "external_command".into(),
                    label: "可选外部同步脚本命令 / External Script".into(),
                    field_type: "text".into(),
                    placeholder: r#"例如 python C:\scripts\fetch_balance.py"#.into(),
                    help: "留空则为纯手动/CLI 记账模式；脚本 stdout 输出纯数字或 {\"balance\": 123} 即可自动同步".into(),
                    default_value: json!(""),
                    options: vec![],
                    is_secret: false,
                },
                ConfigFieldSchema {
                    key: "memo".into(),
                    label: "平台备注 / Note".into(),
                    field_type: "text".into(),
                    placeholder: "可选，记录平台说明或账号备注".into(),
                    help: "仅用于界面展示与备注".into(),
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
        _creds: &ResolvedCredentials,
    ) -> Result<FetchOutcome> {
        let cmd_str = provider
            .adapter_config
            .get("external_command")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_string();

        if cmd_str.is_empty() {
            return Err(anyhow!("MANUAL_ONLY"));
        }

        let start = Instant::now();
        let output = tokio::task::spawn_blocking(move || {
            #[cfg(windows)]
            {
                Command::new("cmd").args(["/C", &cmd_str]).output()
            }
            #[cfg(not(windows))]
            {
                Command::new("sh").args(["-c", &cmd_str]).output()
            }
        })
        .await??;

        if !output.status.success() {
            let err = String::from_utf8_lossy(&output.stderr);
            return Err(anyhow!("外部脚本退出失败: {}", err.trim()));
        }

        let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
        if let Ok(num) = stdout.parse::<f64>() {
            return Ok(FetchOutcome {
                raw_balance: num,
                unit_override: None,
                breakdown: json!({ "source": "external_script" }),
                latency_ms: start.elapsed().as_millis() as i64,
                is_manual: false,
            });
        }

        let val: Value = serde_json::from_str(&stdout)
            .map_err(|_| anyhow!("外部脚本输出既不是数字也不是 JSON: {stdout}"))?;
        let balance = val
            .get("balance")
            .or_else(|| val.get("credits"))
            .and_then(parse_json_f64)
            .ok_or_else(|| anyhow!("脚本输出 JSON 缺少 balance/credits 数值"))?;

        Ok(FetchOutcome {
            raw_balance: balance,
            unit_override: None,
            breakdown: val,
            latency_ms: start.elapsed().as_millis() as i64,
            is_manual: false,
        })
    }
}
