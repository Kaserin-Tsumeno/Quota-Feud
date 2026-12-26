use crate::adapters::{get_adapter, resolve_credentials};
use crate::core::converter::convert_to_cny;
use crate::core::periodic::PeriodicPolicy;
use crate::models::{
    ManualAdjustInput, Provider, ProviderInput, TestConnectionResult,
};
use crate::security::dpapi::{decrypt_secret, encrypt_secret};
use crate::security::masker::mask_sensitive;
use crate::storage::db::Database;
use anyhow::{anyhow, Result};
use chrono::{DateTime, Duration, Local};
use serde_json::{json, Map, Value};
use std::collections::HashMap;

#[derive(Debug, Clone)]
pub struct AlertNotification {
    pub provider_id: String,
    pub title: String,
    pub body: String,
}

fn is_low_balance(provider: &Provider, raw_balance: f64, cny_balance: f64) -> bool {
    let low_cny = provider
        .alert_threshold_cny
        .map(|t| cny_balance < t)
        .unwrap_or(false);
    let low_raw = provider
        .alert_threshold_raw
        .map(|t| raw_balance < t)
        .unwrap_or(false);
    low_cny || low_raw
}

fn should_fire_alert(provider: &Provider) -> bool {
    let cooldown = Duration::minutes(provider.alert_cooldown_min.max(1));
    match provider.last_alert_at.as_deref() {
        Some(ts) => match DateTime::parse_from_rfc3339(ts) {
            Ok(dt) => Local::now().signed_duration_since(dt.with_timezone(&Local)) >= cooldown,
            Err(_) => true,
        },
        None => true,
    }
}

/// Checks if a periodic-reset provider has entered a new cycle (e.g. monthly day 2, daily, calendar month).
/// If a new cycle began and a cycle quota is configured, automatically resets or accumulates the balance
/// and records a clean `adjust`/`topup` ledger entry so resets never distort consumption stats.
pub fn apply_periodic_cycle_if_due(db: &Database, provider: &Provider) -> Result<bool> {
    let policy = PeriodicPolicy::from_provider(provider);
    if !policy.is_periodic() {
        return Ok(false);
    }

    let today = Local::now().date_naive();
    let (cycle_start, _) = policy.cycle_bounds(today);
    let cycle_key = cycle_start.format("%Y-%m-%d").to_string();
    let setting_key = format!("provider_cycle_key:{}", provider.id);
    let last_key = db.get_setting(&setting_key, "");

    // First time periodic mode is enabled: establish current cycle watermark without wiping existing balance
    if last_key.is_empty() {
        db.set_setting(&setting_key, &cycle_key)?;
        return Ok(false);
    }

    if cycle_key <= last_key {
        return Ok(false);
    }

    // Entered a brand new cycle!
    db.set_setting(&setting_key, &cycle_key)?;

    let Some(quota_raw) = policy.cycle_quota_raw else {
        return Ok(false);
    };

    let prev = db.get_last_valid_snapshot(&provider.id)?;
    let prev_raw = prev.as_ref().and_then(|s| s.raw_balance).unwrap_or(0.0);
    let prev_cny = prev.as_ref().and_then(|s| s.cny_balance).unwrap_or(0.0);

    let (new_raw, entry_type, tag) = if policy.cycle_rollover == "accumulate" {
        (prev_raw + quota_raw, "topup", "周期发放")
    } else {
        (quota_raw, "adjust", "周期重置")
    };

    let (usd_cny, _) = db.effective_usd_cny();
    let (new_cny, fx_used) = convert_to_cny(new_raw, provider, usd_cny);
    let status = if provider.adapter_type == "manual_external" {
        "manual"
    } else {
        "ok"
    };

    let snap_id = db.record_snapshot(
        &provider.id,
        status,
        Some(new_raw),
        Some(new_cny),
        Some(fx_used),
        &json!({
            "source": "periodic_cycle",
            "cycle_key": cycle_key,
            "policy": policy.human_label()
        }),
        Some(0),
        None,
    )?;

    db.insert_ledger_entry(
        &provider.id,
        entry_type,
        prev_raw,
        new_raw,
        prev_cny,
        new_cny,
        &provider.unit_name,
        fx_used,
        "periodic_cycle",
        tag,
        &format!("{} ({})", policy.human_label(), cycle_key),
        Some(snap_id),
    )?;

    Ok(true)
}

pub async fn poll_provider(db: &Database, provider: &Provider) -> Result<Option<AlertNotification>> {
    // Check periodic cycle reset/grant before polling (also handles manual/script-synced sites)
    let _ = apply_periodic_cycle_if_due(db, provider);

    let adapter = get_adapter(&provider.adapter_type)?;
    let creds = match resolve_credentials(provider) {
        Ok(c) => c,
        Err(e) => {
            let msg = mask_sensitive(&e.to_string(), &[]);
            db.record_snapshot(
                &provider.id,
                "error",
                None,
                None,
                None,
                &json!({}),
                None,
                Some(&msg),
            )?;
            return Ok(None);
        }
    };

    if let Ok(Some(prev)) = db.get_latest_snapshot(&provider.id) {
        if let Some(node_url) = prev.breakdown.get("node_url").and_then(|v| v.as_str()) {
            crate::adapters::nodes::seed_preferred_node(&provider.id, node_url);
        }
    }

    let secrets = creds.all_secrets();
    let outcome = match adapter.fetch_balance(provider, &creds).await {
        Ok(o) => o,
        Err(e) => {
            let err_str = e.to_string();
            if err_str == "MANUAL_ONLY" {
                // Manual provider without external script: preserve existing state cleanly
                if db.get_latest_snapshot(&provider.id)?.is_none() {
                    db.record_snapshot(
                        &provider.id,
                        "manual",
                        Some(0.0),
                        Some(0.0),
                        Some(1.0),
                        &json!({"mode": "manual"}),
                        None,
                        None,
                    )?;
                }
                return Ok(None);
            }

            let is_unconfigured = err_str.contains("尚未配置") || err_str.contains("未检测到环境变量");
            let status = if is_unconfigured {
                "unconfigured"
            } else {
                "error"
            };
            let masked = mask_sensitive(&err_str, &secrets);
            db.record_snapshot(
                &provider.id,
                status,
                None,
                None,
                None,
                &json!({}),
                None,
                Some(&masked),
            )?;
            return Ok(None);
        }
    };

    let (usd_cny, _) = db.effective_usd_cny();
    let (cny_balance, fx_used) = convert_to_cny(outcome.raw_balance, provider, usd_cny);
    let prev_valid = db.get_last_valid_snapshot(&provider.id)?;

    let low = is_low_balance(provider, outcome.raw_balance, cny_balance);
    let status = if outcome.is_manual {
        "manual"
    } else if low {
        "warning"
    } else {
        "ok"
    };

    let snapshot_id = db.record_snapshot(
        &provider.id,
        status,
        Some(outcome.raw_balance),
        Some(cny_balance),
        Some(fx_used),
        &outcome.breakdown,
        Some(outcome.latency_ms),
        None,
    )?;

    // Diff against last valid snapshot to automatically generate ledger entry
    if let Some(prev) = prev_valid {
        if let (Some(prev_raw), Some(prev_cny)) = (prev.raw_balance, prev.cny_balance) {
            let raw_delta = outcome.raw_balance - prev_raw;
            let cny_delta = cny_balance - prev_cny;
            if raw_delta.abs() > 1e-4 || cny_delta.abs() >= 0.005 {
                let entry_type = if raw_delta < 0.0 { "consume" } else { "topup" };
                let unit = outcome
                    .unit_override
                    .as_deref()
                    .unwrap_or(&provider.unit_name);
                db.insert_ledger_entry(
                    &provider.id,
                    entry_type,
                    prev_raw,
                    outcome.raw_balance,
                    prev_cny,
                    cny_balance,
                    unit,
                    fx_used,
                    "auto_poll",
                    if entry_type == "topup" { "余额增加" } else { "" },
                    "",
                    Some(snapshot_id),
                )?;
            }
        }
    }

    if low && should_fire_alert(provider) {
        let now = Local::now().to_rfc3339();
        let _ = db.set_provider_last_alert(&provider.id, &now);
        return Ok(Some(AlertNotification {
            provider_id: provider.id.clone(),
            title: format!("低余额预警：{}", provider.name),
            body: format!(
                "当前剩余 {:.2} {}（折合 ¥{:.2}），已低于设定的预警阈值。",
                outcome.raw_balance, provider.unit_name, cny_balance
            ),
        }));
    }

    Ok(None)
}

pub async fn poll_all_providers(db: &Database) -> Result<Vec<AlertNotification>> {
    let providers = db.list_providers()?;
    let mut handles = Vec::new();

    for p in providers.into_iter().filter(|p| p.enabled) {
        let db_clone = db.clone();
        handles.push(tokio::spawn(async move { poll_provider(&db_clone, &p).await }));
    }

    let mut alerts = Vec::new();
    for h in handles {
        if let Ok(Ok(Some(alert))) = h.await {
            alerts.push(alert);
        }
    }
    Ok(alerts)
}

pub fn apply_manual_balance(
    db: &Database,
    input: ManualAdjustInput,
) -> Result<Option<AlertNotification>> {
    let provider = db
        .get_provider(&input.provider_id)?
        .ok_or_else(|| anyhow!("找不到站点: {}", input.provider_id))?;

    let (usd_cny, _) = db.effective_usd_cny();
    let (cny_after, fx_used) = convert_to_cny(input.new_raw_balance, &provider, usd_cny);
    let prev_valid = db.get_last_valid_snapshot(&provider.id)?;

    let low = is_low_balance(&provider, input.new_raw_balance, cny_after);
    let status = if low { "warning" } else { "manual" };

    let source = input.source.as_deref().unwrap_or("manual");
    let snap_id = db.record_snapshot(
        &provider.id,
        status,
        Some(input.new_raw_balance),
        Some(cny_after),
        Some(fx_used),
        &json!({ "source": source, "note": input.note }),
        Some(0),
        None,
    )?;

    let (raw_before, cny_before) = prev_valid
        .and_then(|s| Some((s.raw_balance?, s.cny_balance?)))
        .unwrap_or((input.new_raw_balance, cny_after));

    let raw_delta = input.new_raw_balance - raw_before;
    let cny_delta = cny_after - cny_before;
    let resolved_type = match input.entry_type.as_deref() {
        Some("consume") => "consume",
        Some("topup") => "topup",
        Some("adjust") => "adjust",
        _ => {
            if raw_delta < -1e-6 {
                "consume"
            } else if raw_delta > 1e-6 {
                "topup"
            } else {
                "adjust"
            }
        }
    };

    if raw_delta.abs() > 1e-6 || cny_delta.abs() > 1e-6 || !input.note.trim().is_empty() {
        db.insert_ledger_entry(
            &provider.id,
            resolved_type,
            raw_before,
            input.new_raw_balance,
            cny_before,
            cny_after,
            &provider.unit_name,
            fx_used,
            source,
            &input.tag,
            &input.note,
            Some(snap_id),
        )?;
    }

    if low && should_fire_alert(&provider) {
        let now = Local::now().to_rfc3339();
        let _ = db.set_provider_last_alert(&provider.id, &now);
        return Ok(Some(AlertNotification {
            provider_id: provider.id,
            title: format!("低余额预警：{}", provider.name),
            body: format!(
                "当前剩余 {:.2} {}（折合 ¥{:.2}），已低于预警阈值。",
                input.new_raw_balance, provider.unit_name, cny_after
            ),
        }));
    }

    Ok(None)
}

pub async fn test_provider_input(
    db: &Database,
    input: ProviderInput,
) -> Result<TestConnectionResult> {
    let existing = match input.id.as_deref().filter(|s| !s.trim().is_empty()) {
        Some(id) => db.get_provider(id)?,
        None => None,
    };

    let auth_secret_enc = match input.auth_secret_plain.as_deref().map(str::trim) {
        Some(s) if !s.is_empty() => Some(encrypt_secret(s)?),
        _ => existing.as_ref().and_then(|p| p.auth_secret_enc.clone()),
    };

    let extra_secrets_enc = if let Some(new_map) = &input.extra_secrets_plain {
        let mut merged: Map<String, Value> = existing
            .as_ref()
            .and_then(|p| p.extra_secrets_enc.as_deref())
            .and_then(|enc| decrypt_secret(enc).ok())
            .and_then(|raw| serde_json::from_str::<Map<String, Value>>(&raw).ok())
            .unwrap_or_default();
        for (k, v) in new_map {
            if let Some(s) = v.as_str() {
                if !s.trim().is_empty() {
                    merged.insert(k.clone(), Value::String(s.trim().to_string()));
                }
            }
        }
        if merged.is_empty() {
            None
        } else {
            Some(encrypt_secret(&serde_json::to_string(&merged)?)?)
        }
    } else {
        existing.as_ref().and_then(|p| p.extra_secrets_enc.clone())
    };

    let temp_provider = Provider {
        id: input.id.unwrap_or_else(|| "test_preview".into()),
        name: input.name,
        adapter_type: input.adapter_type,
        enabled: true,
        sort_order: 0,
        base_url: input.base_url,
        fallback_urls: input.fallback_urls,
        auth_mode: input.auth_mode,
        auth_env_var: input.auth_env_var,
        auth_secret_enc,
        extra_secrets_enc,
        adapter_config: input.adapter_config,
        proxy_mode: input.proxy_mode,
        proxy_url: input.proxy_url,
        unit_name: input.unit_name,
        conversion_mode: input.conversion_mode,
        conversion_factor: input.conversion_factor,
        alert_threshold_cny: input.alert_threshold_cny,
        alert_threshold_raw: input.alert_threshold_raw,
        alert_cooldown_min: input.alert_cooldown_min.unwrap_or(360),
        last_alert_at: None,
        created_at: String::new(),
        updated_at: String::new(),
    };

    let adapter = get_adapter(&temp_provider.adapter_type)?;
    let creds = resolve_credentials(&temp_provider)?;
    let secrets = creds.all_secrets();
    let (usd_cny, _) = db.effective_usd_cny();

    match adapter.fetch_balance(&temp_provider, &creds).await {
        Ok(outcome) => {
            let (cny, fx_used) = convert_to_cny(outcome.raw_balance, &temp_provider, usd_cny);
            let unit = outcome
                .unit_override
                .unwrap_or_else(|| temp_provider.unit_name.clone());
            Ok(TestConnectionResult {
                ok: true,
                raw_balance: Some(outcome.raw_balance),
                cny_balance: Some((cny * 100.0).round() / 100.0),
                unit_name: unit,
                fx_rate_used: fx_used,
                latency_ms: outcome.latency_ms,
                breakdown: outcome.breakdown,
                message: "连接测试成功".into(),
            })
        }
        Err(e) => {
            let msg = if e.to_string() == "MANUAL_ONLY" {
                "手动记账模式无需远程测试，保存后可直接点击「记一笔」更新余额。".to_string()
            } else {
                mask_sensitive(&e.to_string(), &secrets)
            };
            Ok(TestConnectionResult {
                ok: e.to_string() == "MANUAL_ONLY",
                raw_balance: None,
                cny_balance: None,
                unit_name: temp_provider.unit_name,
                fx_rate_used: usd_cny,
                latency_ms: 0,
                breakdown: json!({}),
                message: msg,
            })
        }
    }
}

/// Sanitizes provider list for safe template export (strips ALL encrypted secrets).
pub fn export_sanitized_providers(db: &Database) -> Result<Value> {
    let list = db.list_providers()?;
    let mut cleaned = Vec::new();
    for p in list {
        let mut map = HashMap::<&str, Value>::new();
        map.insert("id", json!(p.id));
        map.insert("name", json!(p.name));
        map.insert("adapter_type", json!(p.adapter_type));
        map.insert("enabled", json!(p.enabled));
        map.insert("base_url", json!(p.base_url));
        map.insert("fallback_urls", json!(p.fallback_urls));
        map.insert("auth_mode", json!(p.auth_mode));
        map.insert("auth_env_var", json!(p.auth_env_var));
        map.insert("adapter_config", p.adapter_config);
        map.insert("proxy_mode", json!(p.proxy_mode));
        map.insert("proxy_url", json!(p.proxy_url));
        map.insert("unit_name", json!(p.unit_name));
        map.insert("conversion_mode", json!(p.conversion_mode));
        map.insert("conversion_factor", json!(p.conversion_factor));
        map.insert("alert_threshold_cny", json!(p.alert_threshold_cny));
        map.insert("alert_threshold_raw", json!(p.alert_threshold_raw));
        cleaned.push(json!(map));
    }
    Ok(json!({
        "version": 1,
        "note": "所有 API Key 与加密凭据已自动剥离，绝不包含明文密钥",
        "providers": cleaned
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::LedgerQuery;

    #[test]
    fn manual_balance_records_consume_and_topup_ledger() {
        let db = Database::open_in_memory().unwrap();
        db.upsert_provider(ProviderInput {
            id: Some("demo_site".into()),
            name: "Demo Site".into(),
            adapter_type: "manual_external".into(),
            enabled: true,
            sort_order: Some(0),
            base_url: "https://example.com".into(),
            fallback_urls: vec![],
            auth_mode: "none".into(),
            auth_env_var: "".into(),
            auth_secret_plain: None,
            extra_secrets_plain: None,
            adapter_config: json!({}),
            proxy_mode: "direct".into(),
            proxy_url: "".into(),
            unit_name: "credits".into(),
            conversion_mode: "divide_by".into(),
            conversion_factor: 10.0,
            alert_threshold_cny: Some(5.0),
            alert_threshold_raw: None,
            alert_cooldown_min: Some(60),
        })
        .unwrap();

        // Baseline: 100 credits = ¥10
        let alert1 = apply_manual_balance(
            &db,
            ManualAdjustInput {
                provider_id: "demo_site".into(),
                new_raw_balance: 100.0,
                entry_type: Some("adjust".into()),
                tag: "init".into(),
                note: "initial".into(),
                source: Some("manual".into()),
            },
        )
        .unwrap();
        assert!(alert1.is_none());

        // Consume 60 credits -> 40 credits = ¥4 (< ¥5 threshold -> alert!)
        let alert2 = apply_manual_balance(
            &db,
            ManualAdjustInput {
                provider_id: "demo_site".into(),
                new_raw_balance: 40.0,
                entry_type: None,
                tag: "usage".into(),
                note: "".into(),
                source: Some("manual".into()),
            },
        )
        .unwrap();
        assert!(alert2.is_some());

        // Topup 100 credits -> 140 credits = ¥14
        let alert3 = apply_manual_balance(
            &db,
            ManualAdjustInput {
                provider_id: "demo_site".into(),
                new_raw_balance: 140.0,
                entry_type: None,
                tag: "topup".into(),
                note: "".into(),
                source: Some("manual".into()),
            },
        )
        .unwrap();
        assert!(alert3.is_none());

        let ledger = db
            .query_ledger(&LedgerQuery {
                provider_id: Some("demo_site".into()),
                entry_type: None,
                start_date: None,
                end_date: None,
                search: None,
                limit: Some(10),
            })
            .unwrap();
        assert_eq!(ledger.len(), 3);
        assert_eq!(ledger[0].entry_type, "topup");
        assert!((ledger[0].cny_delta - 10.0).abs() < 1e-6);
        assert_eq!(ledger[1].entry_type, "consume");
        assert!((ledger[1].cny_delta - (-6.0)).abs() < 1e-6);
    }
}
