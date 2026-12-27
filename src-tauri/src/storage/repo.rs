use crate::core::periodic::PeriodicPolicy;
use crate::models::{
    AnalyticsResult, AppSettings, BalanceSnapshot, LedgerEntry, LedgerQuery, Provider,
    ProviderInput, ProviderSpendShare, ProviderView, SummaryStats, TimeSeriesPoint,
};
use crate::security::dpapi::{decrypt_secret, encrypt_secret};
use crate::storage::db::Database;
use anyhow::{anyhow, Result};
use chrono::{Datelike, Duration, Local};
use rusqlite::{params, OptionalExtension, Row};
use serde_json::{Map, Value};
use std::collections::BTreeMap;
use uuid::Uuid;

fn row_to_provider(row: &Row) -> rusqlite::Result<Provider> {
    let fallback_str: String = row.get("fallback_urls")?;
    let fallback_urls: Vec<String> = serde_json::from_str(&fallback_str).unwrap_or_default();
    let cfg_str: String = row.get("adapter_config")?;
    let adapter_config: Value =
        serde_json::from_str(&cfg_str).unwrap_or_else(|_| Value::Object(Map::new()));

    Ok(Provider {
        id: row.get("id")?,
        name: row.get("name")?,
        adapter_type: row.get("adapter_type")?,
        enabled: row.get::<_, i64>("enabled")? != 0,
        sort_order: row.get("sort_order")?,
        base_url: row.get("base_url")?,
        fallback_urls,
        auth_mode: row.get("auth_mode")?,
        auth_env_var: row.get("auth_env_var")?,
        auth_secret_enc: row.get("auth_secret_enc")?,
        extra_secrets_enc: row.get("extra_secrets_enc")?,
        adapter_config,
        proxy_mode: row.get("proxy_mode")?,
        proxy_url: row.get("proxy_url")?,
        unit_name: row.get("unit_name")?,
        conversion_mode: row.get("conversion_mode")?,
        conversion_factor: row.get("conversion_factor")?,
        alert_threshold_cny: row.get("alert_threshold_cny")?,
        alert_threshold_raw: row.get("alert_threshold_raw")?,
        alert_cooldown_min: row.get("alert_cooldown_min")?,
        last_alert_at: row.get("last_alert_at")?,
        created_at: row.get("created_at")?,
        updated_at: row.get("updated_at")?,
    })
}

fn row_to_snapshot(row: &Row) -> rusqlite::Result<BalanceSnapshot> {
    let bd_str: String = row.get("breakdown_json")?;
    let breakdown: Value =
        serde_json::from_str(&bd_str).unwrap_or_else(|_| Value::Object(Map::new()));
    Ok(BalanceSnapshot {
        id: row.get("id")?,
        provider_id: row.get("provider_id")?,
        fetched_at: row.get("fetched_at")?,
        verified_at: row.get("verified_at")?,
        status: row.get("status")?,
        raw_balance: row.get("raw_balance")?,
        cny_balance: row.get("cny_balance")?,
        fx_rate_used: row.get("fx_rate_used")?,
        breakdown,
        latency_ms: row.get("latency_ms")?,
        error_message: row.get("error_message")?,
    })
}

impl Database {
    pub fn list_providers(&self) -> Result<Vec<Provider>> {
        self.with_conn(|conn| {
            let mut stmt =
                conn.prepare("SELECT * FROM providers ORDER BY sort_order ASC, created_at ASC")?;
            let rows = stmt
                .query_map([], row_to_provider)?
                .collect::<rusqlite::Result<Vec<_>>>()?;
            Ok(rows)
        })
    }

    pub fn get_provider(&self, id: &str) -> Result<Option<Provider>> {
        self.with_conn(|conn| {
            let mut stmt = conn.prepare("SELECT * FROM providers WHERE id = ?1")?;
            let res = stmt.query_row(params![id], row_to_provider).optional()?;
            Ok(res)
        })
    }

    pub fn upsert_provider(&self, input: ProviderInput) -> Result<Provider> {
        let now = Local::now().to_rfc3339();
        let existing = match &input.id {
            Some(id) if !id.trim().is_empty() => self.get_provider(id)?,
            _ => None,
        };
        let id = existing
            .as_ref()
            .map(|p| p.id.clone())
            .or_else(|| input.id.filter(|s| !s.trim().is_empty()))
            .unwrap_or_else(|| format!("p_{}", Uuid::new_v4().simple()));

        // Primary secret handling: keep existing if new plain secret not supplied
        let auth_secret_enc = match input.auth_secret_plain.as_deref().map(str::trim) {
            Some(s) if !s.is_empty() => Some(encrypt_secret(s)?),
            _ => existing.as_ref().and_then(|p| p.auth_secret_enc.clone()),
        };

        // Extra secrets merge (for fields like New-API access_token / user_id)
        let extra_secrets_enc = if let Some(new_map) = &input.extra_secrets_plain {
            let mut merged: Map<String, Value> = existing
                .as_ref()
                .and_then(|p| p.extra_secrets_enc.as_deref())
                .and_then(|enc| decrypt_secret(enc).ok())
                .and_then(|raw| serde_json::from_str::<Map<String, Value>>(&raw).ok())
                .unwrap_or_default();

            let mut changed = false;
            for (k, v) in new_map {
                if let Some(s) = v.as_str() {
                    if !s.trim().is_empty() {
                        merged.insert(k.clone(), Value::String(s.trim().to_string()));
                        changed = true;
                    }
                }
            }
            if changed || !merged.is_empty() {
                let json = serde_json::to_string(&merged)?;
                Some(encrypt_secret(&json)?)
            } else {
                None
            }
        } else {
            existing.as_ref().and_then(|p| p.extra_secrets_enc.clone())
        };

        let sort_order = input.sort_order.unwrap_or_else(|| {
            existing.as_ref().map(|p| p.sort_order).unwrap_or_else(|| {
                self.list_providers()
                    .map(|list| list.len() as i32)
                    .unwrap_or(0)
            })
        });
        let cooldown = input.alert_cooldown_min.unwrap_or(360).max(1);
        let fallback_json = serde_json::to_string(&input.fallback_urls)?;
        let config_json = serde_json::to_string(&input.adapter_config)?;

        self.with_conn(|conn| {
            if existing.is_some() {
                conn.execute(
                    "UPDATE providers SET
                        name=?2, adapter_type=?3, enabled=?4, sort_order=?5,
                        base_url=?6, fallback_urls=?7, auth_mode=?8, auth_env_var=?9,
                        auth_secret_enc=?10, extra_secrets_enc=?11, adapter_config=?12,
                        proxy_mode=?13, proxy_url=?14, unit_name=?15,
                        conversion_mode=?16, conversion_factor=?17,
                        alert_threshold_cny=?18, alert_threshold_raw=?19,
                        alert_cooldown_min=?20, updated_at=?21
                     WHERE id=?1",
                    params![
                        &id,
                        &input.name,
                        &input.adapter_type,
                        if input.enabled { 1 } else { 0 },
                        sort_order,
                        &input.base_url,
                        &fallback_json,
                        &input.auth_mode,
                        &input.auth_env_var,
                        &auth_secret_enc,
                        &extra_secrets_enc,
                        &config_json,
                        &input.proxy_mode,
                        &input.proxy_url,
                        &input.unit_name,
                        &input.conversion_mode,
                        input.conversion_factor,
                        input.alert_threshold_cny,
                        input.alert_threshold_raw,
                        cooldown,
                        &now
                    ],
                )?;
            } else {
                conn.execute(
                    "INSERT INTO providers (
                        id, name, adapter_type, enabled, sort_order,
                        base_url, fallback_urls, auth_mode, auth_env_var,
                        auth_secret_enc, extra_secrets_enc, adapter_config,
                        proxy_mode, proxy_url, unit_name,
                        conversion_mode, conversion_factor,
                        alert_threshold_cny, alert_threshold_raw,
                        alert_cooldown_min, created_at, updated_at
                    ) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,?21,?21)",
                    params![
                        &id,
                        &input.name,
                        &input.adapter_type,
                        if input.enabled { 1 } else { 0 },
                        sort_order,
                        &input.base_url,
                        &fallback_json,
                        &input.auth_mode,
                        &input.auth_env_var,
                        &auth_secret_enc,
                        &extra_secrets_enc,
                        &config_json,
                        &input.proxy_mode,
                        &input.proxy_url,
                        &input.unit_name,
                        &input.conversion_mode,
                        input.conversion_factor,
                        input.alert_threshold_cny,
                        input.alert_threshold_raw,
                        cooldown,
                        &now
                    ],
                )?;
            }
            Ok(())
        })?;

        self.get_provider(&id)?
            .ok_or_else(|| anyhow!("Failed to load saved provider"))
    }

    pub fn delete_provider(&self, id: &str) -> Result<()> {
        self.with_conn(|conn| {
            conn.execute("DELETE FROM providers WHERE id = ?1", params![id])?;
            Ok(())
        })
    }

    pub fn set_provider_last_alert(&self, id: &str, ts: &str) -> Result<()> {
        self.with_conn(|conn| {
            conn.execute(
                "UPDATE providers SET last_alert_at = ?2 WHERE id = ?1",
                params![id, ts],
            )?;
            Ok(())
        })
    }

    pub fn get_latest_snapshot(&self, provider_id: &str) -> Result<Option<BalanceSnapshot>> {
        self.with_conn(|conn| {
            let mut stmt = conn.prepare(
                "SELECT * FROM balance_snapshots WHERE provider_id = ?1 ORDER BY id DESC LIMIT 1",
            )?;
            let res = stmt
                .query_row(params![provider_id], row_to_snapshot)
                .optional()?;
            Ok(res)
        })
    }

    /// Returns the most recent snapshot that had a valid numeric balance (ignoring transient errors).
    pub fn get_last_valid_snapshot(&self, provider_id: &str) -> Result<Option<BalanceSnapshot>> {
        self.with_conn(|conn| {
            let mut stmt = conn.prepare(
                "SELECT * FROM balance_snapshots
                 WHERE provider_id = ?1 AND raw_balance IS NOT NULL
                 ORDER BY id DESC LIMIT 1",
            )?;
            let res = stmt
                .query_row(params![provider_id], row_to_snapshot)
                .optional()?;
            Ok(res)
        })
    }

    /// Inserts a snapshot, or updates `verified_at` in place if status & balance are unchanged within the same hour.
    pub fn record_snapshot(
        &self,
        provider_id: &str,
        status: &str,
        raw_balance: Option<f64>,
        cny_balance: Option<f64>,
        fx_rate_used: Option<f64>,
        breakdown: &Value,
        latency_ms: Option<i64>,
        error_message: Option<&str>,
    ) -> Result<i64> {
        let now = Local::now().to_rfc3339();
        let bd_str = serde_json::to_string(breakdown)?;

        if let Some(latest) = self.get_latest_snapshot(provider_id)? {
            let same_status = latest.status == status;
            let same_raw = match (latest.raw_balance, raw_balance) {
                (Some(a), Some(b)) => (a - b).abs() < 1e-6,
                (None, None) => true,
                _ => false,
            };
            let same_err = latest.error_message.as_deref() == error_message;
            let same_hour = latest.fetched_at.get(0..13) == now.get(0..13);
            if same_status && same_raw && same_err && same_hour {
                self.with_conn(|conn| {
                    conn.execute(
                        "UPDATE balance_snapshots
                         SET verified_at = ?2, latency_ms = ?3, breakdown_json = ?4, cny_balance = ?5, fx_rate_used = ?6
                         WHERE id = ?1",
                        params![latest.id, &now, latency_ms, &bd_str, cny_balance, fx_rate_used],
                    )?;
                    Ok(latest.id)
                })?;
                return Ok(latest.id);
            }
        }

        self.with_conn(|conn| {
            conn.execute(
                "INSERT INTO balance_snapshots (
                    provider_id, fetched_at, verified_at, status,
                    raw_balance, cny_balance, fx_rate_used, breakdown_json,
                    latency_ms, error_message
                ) VALUES (?1,?2,?2,?3,?4,?5,?6,?7,?8,?9)",
                params![
                    provider_id,
                    &now,
                    status,
                    raw_balance,
                    cny_balance,
                    fx_rate_used,
                    &bd_str,
                    latency_ms,
                    error_message
                ],
            )?;
            Ok(conn.last_insert_rowid())
        })
    }

    #[allow(clippy::too_many_arguments)]
    pub fn insert_ledger_entry(
        &self,
        provider_id: &str,
        entry_type: &str,
        raw_before: f64,
        raw_after: f64,
        cny_before: f64,
        cny_after: f64,
        unit_name: &str,
        fx_rate_used: f64,
        source: &str,
        tag: &str,
        note: &str,
        snapshot_id: Option<i64>,
    ) -> Result<i64> {
        let now = Local::now().to_rfc3339();
        let raw_delta = raw_after - raw_before;
        let cny_delta = cny_after - cny_before;
        self.with_conn(|conn| {
            conn.execute(
                "INSERT INTO ledger_entries (
                    provider_id, recorded_at, entry_type,
                    raw_before, raw_after, raw_delta,
                    cny_before, cny_after, cny_delta,
                    unit_name, fx_rate_used, source, tag, note, snapshot_id
                ) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15)",
                params![
                    provider_id,
                    &now,
                    entry_type,
                    raw_before,
                    raw_after,
                    raw_delta,
                    cny_before,
                    cny_after,
                    cny_delta,
                    unit_name,
                    fx_rate_used,
                    source,
                    tag,
                    note,
                    snapshot_id
                ],
            )?;
            Ok(conn.last_insert_rowid())
        })
    }

    pub fn update_ledger_entry(
        &self,
        id: i64,
        entry_type: Option<&str>,
        tag: &str,
        note: &str,
    ) -> Result<()> {
        self.with_conn(|conn| {
            if let Some(et) = entry_type {
                conn.execute(
                    "UPDATE ledger_entries SET entry_type = ?2, tag = ?3, note = ?4 WHERE id = ?1",
                    params![id, et, tag, note],
                )?;
            } else {
                conn.execute(
                    "UPDATE ledger_entries SET tag = ?2, note = ?3 WHERE id = ?1",
                    params![id, tag, note],
                )?;
            }
            Ok(())
        })
    }

    pub fn delete_ledger_entry(&self, id: i64) -> Result<()> {
        self.with_conn(|conn| {
            conn.execute("DELETE FROM ledger_entries WHERE id = ?1", params![id])?;
            Ok(())
        })
    }

    pub fn query_ledger(&self, q: &LedgerQuery) -> Result<Vec<LedgerEntry>> {
        self.with_conn(|conn| {
            let mut sql = String::from(
                "SELECT l.*, COALESCE(p.name, l.provider_id) AS provider_name
                 FROM ledger_entries l
                 LEFT JOIN providers p ON p.id = l.provider_id
                 WHERE 1=1",
            );
            let mut bind_vals: Vec<Box<dyn rusqlite::ToSql>> = Vec::new();

            if let Some(pid) = q.provider_id.as_deref().filter(|s| !s.is_empty() && *s != "all") {
                sql.push_str(" AND l.provider_id = ?");
                bind_vals.push(Box::new(pid.to_string()));
            }
            if let Some(et) = q.entry_type.as_deref().filter(|s| !s.is_empty() && *s != "all") {
                sql.push_str(" AND l.entry_type = ?");
                bind_vals.push(Box::new(et.to_string()));
            }
            if let Some(sd) = q.start_date.as_deref().filter(|s| !s.is_empty()) {
                sql.push_str(" AND substr(l.recorded_at, 1, 10) >= ?");
                bind_vals.push(Box::new(sd.to_string()));
            }
            if let Some(ed) = q.end_date.as_deref().filter(|s| !s.is_empty()) {
                sql.push_str(" AND substr(l.recorded_at, 1, 10) <= ?");
                bind_vals.push(Box::new(ed.to_string()));
            }
            if let Some(kw) = q.search.as_deref().filter(|s| !s.trim().is_empty()) {
                let pattern = format!("%{}%", kw.trim());
                sql.push_str(" AND (l.tag LIKE ? OR l.note LIKE ? OR p.name LIKE ?)");
                bind_vals.push(Box::new(pattern.clone()));
                bind_vals.push(Box::new(pattern.clone()));
                bind_vals.push(Box::new(pattern));
            }
            sql.push_str(" ORDER BY l.recorded_at DESC, l.id DESC LIMIT ?");
            bind_vals.push(Box::new(q.limit.unwrap_or(500).clamp(1, 5000)));

            let params_refs: Vec<&dyn rusqlite::ToSql> =
                bind_vals.iter().map(|b| b.as_ref()).collect();
            let mut stmt = conn.prepare(&sql)?;
            let rows = stmt
                .query_map(params_refs.as_slice(), |row| {
                    Ok(LedgerEntry {
                        id: row.get("id")?,
                        provider_id: row.get("provider_id")?,
                        provider_name: row.get("provider_name")?,
                        recorded_at: row.get("recorded_at")?,
                        entry_type: row.get("entry_type")?,
                        raw_before: row.get("raw_before")?,
                        raw_after: row.get("raw_after")?,
                        raw_delta: row.get("raw_delta")?,
                        cny_before: row.get("cny_before")?,
                        cny_after: row.get("cny_after")?,
                        cny_delta: row.get("cny_delta")?,
                        unit_name: row.get("unit_name")?,
                        fx_rate_used: row.get("fx_rate_used")?,
                        source: row.get("source")?,
                        tag: row.get("tag")?,
                        note: row.get("note")?,
                        snapshot_id: row.get("snapshot_id")?,
                    })
                })?
                .collect::<rusqlite::Result<Vec<_>>>()?;
            Ok(rows)
        })
    }

    pub fn get_analytics(
        &self,
        granularity: &str, // "day" | "week" | "month"
        days: i64,
        provider_id: Option<&str>,
    ) -> Result<AnalyticsResult> {
        let now = Local::now();
        let start = (now - Duration::days(days.max(1) - 1))
            .format("%Y-%m-%d")
            .to_string();
        let end = now.format("%Y-%m-%d").to_string();

        let entries = self.query_ledger(&LedgerQuery {
            provider_id: provider_id.map(str::to_string),
            entry_type: None,
            start_date: Some(start.clone()),
            end_date: Some(end.clone()),
            search: None,
            limit: Some(5000),
        })?;

        let mut buckets: BTreeMap<String, (f64, f64, Map<String, Value>)> = BTreeMap::new();
        // Pre-fill daily buckets so line chart is continuous
        if granularity == "day" && days <= 90 {
            for offset in 0..days {
                let d = (now - Duration::days(days - 1 - offset))
                    .format("%Y-%m-%d")
                    .to_string();
                buckets.insert(d, (0.0, 0.0, Map::new()));
            }
        }

        let mut share_map: BTreeMap<String, ProviderSpendShare> = BTreeMap::new();
        let mut total_spend = 0.0;
        let mut total_topup = 0.0;

        for e in entries {
            let date_part = e.recorded_at.get(0..10).unwrap_or("1970-01-01");
            let bucket = match granularity {
                "month" => date_part.get(0..7).unwrap_or(date_part).to_string(),
                "week" => {
                    if let Ok(nd) = chrono::NaiveDate::parse_from_str(date_part, "%Y-%m-%d") {
                        let iso = nd.iso_week();
                        format!("{}-W{:02}", iso.year(), iso.week())
                    } else {
                        date_part.to_string()
                    }
                }
                _ => date_part.to_string(),
            };

            let entry = buckets
                .entry(bucket)
                .or_insert_with(|| (0.0, 0.0, Map::new()));

            if e.entry_type == "consume" {
                let amt = e.cny_delta.abs();
                entry.0 += amt;
                total_spend += amt;
                let prev = entry
                    .2
                    .get(&e.provider_name)
                    .and_then(|v| v.as_f64())
                    .unwrap_or(0.0);
                entry.2.insert(
                    e.provider_name.clone(),
                    Value::from((prev + amt * 100.0).round() / 100.0),
                );
                let sh = share_map
                    .entry(e.provider_id.clone())
                    .or_insert_with(|| ProviderSpendShare {
                        provider_id: e.provider_id.clone(),
                        provider_name: e.provider_name.clone(),
                        spend_cny: 0.0,
                        count: 0,
                    });
                sh.spend_cny += amt;
                sh.count += 1;
            } else if e.entry_type == "topup" {
                let amt = e.cny_delta.abs();
                entry.1 += amt;
                total_topup += amt;
            }
        }

        let series = buckets
            .into_iter()
            .map(|(bucket, (spend, topup, by_provider))| TimeSeriesPoint {
                bucket,
                spend_cny: (spend * 100.0).round() / 100.0,
                topup_cny: (topup * 100.0).round() / 100.0,
                by_provider,
            })
            .collect();

        let mut shares: Vec<ProviderSpendShare> = share_map
            .into_values()
            .map(|mut s| {
                s.spend_cny = (s.spend_cny * 100.0).round() / 100.0;
                s
            })
            .collect();
        shares.sort_by(|a, b| {
            b.spend_cny
                .partial_cmp(&a.spend_cny)
                .unwrap_or(std::cmp::Ordering::Equal)
        });

        Ok(AnalyticsResult {
            series,
            shares,
            total_spend_cny: (total_spend * 100.0).round() / 100.0,
            total_topup_cny: (total_topup * 100.0).round() / 100.0,
        })
    }

    pub fn get_setting(&self, key: &str, default: &str) -> String {
        self.with_conn(|conn| {
            let val: Option<String> = conn
                .query_row(
                    "SELECT value FROM app_settings WHERE key = ?1",
                    params![key],
                    |r| r.get(0),
                )
                .optional()?;
            Ok(val.unwrap_or_else(|| default.to_string()))
        })
        .unwrap_or_else(|_| default.to_string())
    }

    pub fn set_setting(&self, key: &str, value: &str) -> Result<()> {
        self.with_conn(|conn| {
            conn.execute(
                "INSERT INTO app_settings (key, value) VALUES (?1, ?2)
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                params![key, value],
            )?;
            Ok(())
        })
    }

    pub fn get_fx_rate(&self, pair: &str) -> (f64, String) {
        self.with_conn(|conn| {
            let res: Option<(f64, String)> = conn
                .query_row(
                    "SELECT rate, updated_at FROM fx_rates WHERE pair = ?1",
                    params![pair],
                    |r| Ok((r.get(0)?, r.get(1)?)),
                )
                .optional()?;
            Ok(res.unwrap_or_else(|| (7.25, Local::now().to_rfc3339())))
        })
        .unwrap_or_else(|_| (7.25, Local::now().to_rfc3339()))
    }

    pub fn set_fx_rate(&self, pair: &str, rate: f64, source: &str) -> Result<()> {
        let now = Local::now().to_rfc3339();
        self.with_conn(|conn| {
            conn.execute(
                "INSERT INTO fx_rates (pair, rate, source, updated_at) VALUES (?1, ?2, ?3, ?4)
                 ON CONFLICT(pair) DO UPDATE SET rate = excluded.rate, source = excluded.source, updated_at = excluded.updated_at",
                params![pair, rate, source, &now],
            )?;
            Ok(())
        })
    }

    pub fn get_app_settings(&self) -> AppSettings {
        let (live_usd_cny, fx_updated_at) = self.get_fx_rate("USD_CNY");
        AppSettings {
            language: self.get_setting("language", "zh"),
            poll_interval_minutes: self
                .get_setting("poll_interval_minutes", "5")
                .parse()
                .unwrap_or(5),
            polling_paused: self.get_setting("polling_paused", "false") == "true",
            always_on_top: self.get_setting("always_on_top", "true") == "true",
            widget_opacity: self
                .get_setting("widget_opacity", "0.96")
                .parse()
                .unwrap_or(0.96),
            widget_compact: self.get_setting("widget_compact", "false") == "true",
            mini_provider_id: self.get_setting("mini_provider_id", "all"),
            widget_display_unit: self.get_setting("widget_display_unit", "cny"),
            widget_number_format: self.get_setting("widget_number_format", "wan"),
            edge_snap: self.get_setting("edge_snap", "true") == "true",
            edge_auto_hide: self.get_setting("edge_auto_hide", "true") == "true",
            autostart: self.get_setting("autostart", "false") == "true",
            default_proxy_url: self.get_setting("default_proxy_url", ""),
            fx_mode: self.get_setting("fx_mode", "auto"),
            manual_usd_cny: self
                .get_setting("manual_usd_cny", "7.25")
                .parse()
                .unwrap_or(7.25),
            live_usd_cny,
            fx_updated_at,
            notifications_enabled: self.get_setting("notifications_enabled", "true") == "true",
            db_path: self.path.to_string_lossy().to_string(),
        }
    }

    pub fn effective_usd_cny(&self) -> (f64, String) {
        let settings = self.get_app_settings();
        if settings.fx_mode == "manual" {
            (settings.manual_usd_cny.max(0.01), settings.fx_updated_at)
        } else {
            (settings.live_usd_cny.max(0.01), settings.fx_updated_at)
        }
    }

    pub fn spend_since(&self, start_date: &str, provider_id: Option<&str>) -> f64 {
        self.with_conn(|conn| {
            let val: f64 = if let Some(pid) = provider_id {
                conn.query_row(
                    "SELECT COALESCE(SUM(ABS(cny_delta)), 0.0)
                     FROM ledger_entries
                     WHERE entry_type = 'consume' AND provider_id = ?1 AND substr(recorded_at, 1, 10) >= ?2",
                    params![pid, start_date],
                    |r| r.get(0),
                )?
            } else {
                conn.query_row(
                    "SELECT COALESCE(SUM(ABS(cny_delta)), 0.0)
                     FROM ledger_entries
                     WHERE entry_type = 'consume' AND substr(recorded_at, 1, 10) >= ?1",
                    params![start_date],
                    |r| r.get(0),
                )?
            };
            Ok(val)
        })
        .unwrap_or(0.0)
    }

    pub fn build_provider_views(&self) -> Result<(SummaryStats, Vec<ProviderView>)> {
        let providers = self.list_providers()?;
        let now = Local::now();
        let today = now.format("%Y-%m-%d").to_string();
        let week_start = (now - Duration::days(now.weekday().num_days_from_monday() as i64))
            .format("%Y-%m-%d")
            .to_string();
        let month_start = format!("{}-01", now.format("%Y-%m"));

        let mut total_cny = 0.0;
        let mut active_count = 0usize;
        let mut healthy_count = 0usize;
        let mut warning_count = 0usize;
        let mut error_count = 0usize;
        let mut last_sync_at: Option<String> = None;

        let mut views = Vec::with_capacity(providers.len());

        for p in providers {
            let latest = self.get_latest_snapshot(&p.id)?;
            let last_valid = if latest.as_ref().and_then(|s| s.raw_balance).is_some() {
                latest.clone()
            } else {
                self.get_last_valid_snapshot(&p.id)?
            };

            // Combine status from latest snapshot while preserving last known balance on transient errors
            let display_snapshot = match (latest, last_valid) {
                (Some(mut l), Some(v)) if l.raw_balance.is_none() => {
                    l.raw_balance = v.raw_balance;
                    l.cny_balance = v.cny_balance;
                    l.fx_rate_used = v.fx_rate_used;
                    Some(l)
                }
                (l, _) => l,
            };

            if p.enabled {
                active_count += 1;
                if let Some(ref s) = display_snapshot {
                    if let Some(cny) = s.cny_balance {
                        total_cny += cny;
                    }
                    match s.status.as_str() {
                        "ok" | "manual" => healthy_count += 1,
                        "warning" => warning_count += 1,
                        "error" => error_count += 1,
                        _ => {}
                    }
                    if last_sync_at
                        .as_deref()
                        .map(|prev| s.verified_at.as_str() > prev)
                        .unwrap_or(true)
                    {
                        last_sync_at = Some(s.verified_at.clone());
                    }
                }
            }

            let env_var_detected = !p.auth_env_var.trim().is_empty()
                && std::env::var(p.auth_env_var.trim())
                    .map(|v| !v.trim().is_empty())
                    .unwrap_or(false);
            let today_spend_cny = self.spend_since(&today, Some(&p.id));
            let policy = PeriodicPolicy::from_provider(&p);
            let cycle_info = policy.build_cycle_info(
                display_snapshot.as_ref().and_then(|s| s.raw_balance),
            );

            views.push(ProviderView {
                id: p.id,
                name: p.name,
                adapter_type: p.adapter_type,
                enabled: p.enabled,
                sort_order: p.sort_order,
                base_url: p.base_url,
                fallback_urls: p.fallback_urls,
                auth_mode: p.auth_mode,
                auth_env_var: p.auth_env_var,
                has_saved_secret: p
                    .auth_secret_enc
                    .as_deref()
                    .map(|s| !s.is_empty())
                    .unwrap_or(false),
                has_extra_secrets: p
                    .extra_secrets_enc
                    .as_deref()
                    .map(|s| !s.is_empty())
                    .unwrap_or(false),
                env_var_detected,
                adapter_config: p.adapter_config,
                proxy_mode: p.proxy_mode,
                proxy_url: p.proxy_url,
                unit_name: p.unit_name,
                conversion_mode: p.conversion_mode,
                conversion_factor: p.conversion_factor,
                alert_threshold_cny: p.alert_threshold_cny,
                alert_threshold_raw: p.alert_threshold_raw,
                alert_cooldown_min: p.alert_cooldown_min,
                latest: display_snapshot,
                today_spend_cny: (today_spend_cny * 100.0).round() / 100.0,
                cycle_info,
            });
        }

        let (usd_cny_rate, fx_updated_at) = self.effective_usd_cny();
        let summary = SummaryStats {
            total_cny: (total_cny * 100.0).round() / 100.0,
            today_spend_cny: (self.spend_since(&today, None) * 100.0).round() / 100.0,
            week_spend_cny: (self.spend_since(&week_start, None) * 100.0).round() / 100.0,
            month_spend_cny: (self.spend_since(&month_start, None) * 100.0).round() / 100.0,
            active_count,
            healthy_count,
            warning_count,
            error_count,
            usd_cny_rate,
            fx_updated_at,
            last_sync_at,
        };

        Ok((summary, views))
    }
}
