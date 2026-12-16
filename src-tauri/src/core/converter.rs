use crate::core::formula::eval_provider_formula;
use crate::core::http_client::build_client;
use crate::models::Provider;
use anyhow::{anyhow, Result};
use serde_json::Value;

/// Converts a raw balance into CNY according to the provider's conversion rule.
/// Returns `(cny_balance, effective_rate_or_factor_used)`.
pub fn convert_to_cny(raw_balance: f64, provider: &Provider, usd_cny_rate: f64) -> (f64, f64) {
    let factor = if provider.conversion_factor.is_finite() && provider.conversion_factor > 0.0 {
        provider.conversion_factor
    } else {
        1.0
    };

    match provider.conversion_mode.as_str() {
        "native_cny" => (raw_balance, 1.0),
        "divide_by" => (raw_balance / factor, 1.0 / factor),
        "multiply_fixed" => (raw_balance * factor, factor),
        "usd_live_discount" => {
            let eff = usd_cny_rate * factor;
            (raw_balance * eff, eff)
        }
        "custom_formula" => {
            let expr = provider
                .adapter_config
                .get("conversion_formula")
                .and_then(|v| v.as_str())
                .unwrap_or("raw");
            let cny = eval_provider_formula(expr, raw_balance, usd_cny_rate, factor)
                .unwrap_or(raw_balance);
            let eff = if raw_balance.abs() > 1e-9 {
                cny / raw_balance
            } else {
                usd_cny_rate
            };
            (cny, eff)
        }
        "points_only" => (0.0, 0.0),
        _ => (raw_balance, 1.0),
    }
}

/// Fetches live USD -> CNY exchange rate from public no-key endpoint `open.er-api.com`.
pub async fn fetch_live_usd_cny(proxy_url: &str) -> Result<(f64, String)> {
    // Try system proxy first, then direct, then custom proxy if configured
    let modes = [("system", ""), ("direct", ""), ("custom", proxy_url)];
    let mut last_err = String::new();

    for (mode, url) in modes {
        if mode == "custom" && url.trim().is_empty() {
            continue;
        }
        let client = match build_client(mode, url, 10) {
            Ok(c) => c,
            Err(e) => {
                last_err = e.to_string();
                continue;
            }
        };
        match client
            .get("https://open.er-api.com/v6/latest/USD")
            .send()
            .await
        {
            Ok(resp) if resp.status().is_success() => {
                if let Ok(json) = resp.json::<Value>().await {
                    if let Some(rate) = json
                        .get("rates")
                        .and_then(|r| r.get("CNY"))
                        .and_then(|v| v.as_f64())
                    {
                        if rate > 1.0 && rate < 20.0 {
                            return Ok((rate, "open.er-api.com".to_string()));
                        }
                    }
                }
            }
            Ok(resp) => {
                last_err = format!("HTTP {}", resp.status());
            }
            Err(e) => {
                last_err = e.to_string();
            }
        }
    }

    Err(anyhow!("在线汇率获取失败: {last_err}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn dummy_provider(mode: &str, factor: f64) -> Provider {
        Provider {
            id: "test".into(),
            name: "Test".into(),
            adapter_type: "custom_jsonpath".into(),
            enabled: true,
            sort_order: 0,
            base_url: String::new(),
            fallback_urls: vec![],
            auth_mode: "none".into(),
            auth_env_var: String::new(),
            auth_secret_enc: None,
            extra_secrets_enc: None,
            adapter_config: json!({}),
            proxy_mode: "direct".into(),
            proxy_url: String::new(),
            unit_name: "pts".into(),
            conversion_mode: mode.into(),
            conversion_factor: factor,
            alert_threshold_cny: None,
            alert_threshold_raw: None,
            alert_cooldown_min: 360,
            last_alert_at: None,
            created_at: String::new(),
            updated_at: String::new(),
        }
    }

    #[test]
    fn converts_divided_points() {
        let p = dummy_provider("divide_by", 20000.0);
        let (cny, _) = convert_to_cny(420_000.0, &p, 7.25);
        assert!((cny - 21.0).abs() < 1e-6);
    }

    #[test]
    fn converts_usd_with_discount() {
        let p = dummy_provider("usd_live_discount", 0.3);
        let (cny, rate) = convert_to_cny(10.0, &p, 7.2);
        assert!((rate - 2.16).abs() < 1e-6);
        assert!((cny - 21.6).abs() < 1e-6);
    }
}
