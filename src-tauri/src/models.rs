use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Provider {
    pub id: String,
    pub name: String,
    pub adapter_type: String,
    pub enabled: bool,
    pub sort_order: i32,
    pub base_url: String,
    pub fallback_urls: Vec<String>,
    /// "env" | "dpapi" | "none"
    pub auth_mode: String,
    pub auth_env_var: String,
    /// Never sent to frontend in plaintext; only stored encrypted in DB.
    #[serde(skip_serializing)]
    pub auth_secret_enc: Option<String>,
    #[serde(skip_serializing)]
    pub extra_secrets_enc: Option<String>,
    pub adapter_config: Value,
    /// "direct" | "system" | "custom"
    pub proxy_mode: String,
    pub proxy_url: String,
    pub unit_name: String,
    /// "native_cny" | "divide_by" | "multiply_fixed" | "usd_live_discount"
    pub conversion_mode: String,
    pub conversion_factor: f64,
    pub alert_threshold_cny: Option<f64>,
    pub alert_threshold_raw: Option<f64>,
    pub alert_cooldown_min: i64,
    pub last_alert_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProviderInput {
    pub id: Option<String>,
    pub name: String,
    pub adapter_type: String,
    pub enabled: bool,
    pub sort_order: Option<i32>,
    pub base_url: String,
    pub fallback_urls: Vec<String>,
    pub auth_mode: String,
    pub auth_env_var: String,
    /// Optional new plaintext primary secret; if None or empty when editing, keeps existing encrypted secret.
    pub auth_secret_plain: Option<String>,
    /// Optional map of extra secret keys (e.g. access_token, user_id for New-API Plan B).
    pub extra_secrets_plain: Option<serde_json::Map<String, Value>>,
    pub adapter_config: Value,
    pub proxy_mode: String,
    pub proxy_url: String,
    pub unit_name: String,
    pub conversion_mode: String,
    pub conversion_factor: f64,
    pub alert_threshold_cny: Option<f64>,
    pub alert_threshold_raw: Option<f64>,
    pub alert_cooldown_min: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BalanceSnapshot {
    pub id: i64,
    pub provider_id: String,
    pub fetched_at: String,
    pub verified_at: String,
    /// "ok" | "warning" | "error" | "manual" | "unconfigured"
    pub status: String,
    pub raw_balance: Option<f64>,
    pub cny_balance: Option<f64>,
    pub fx_rate_used: Option<f64>,
    pub breakdown: Value,
    pub latency_ms: Option<i64>,
    pub error_message: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CycleInfo {
    pub algo: String,
    pub cycle_type: String,
    pub label: String,
    pub cycle_start_date: String,
    pub next_reset_date: String,
    pub days_remaining: i64,
    pub quota_raw: Option<f64>,
    pub rollover: String,
    pub percent_remaining: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProviderView {
    pub id: String,
    pub name: String,
    pub adapter_type: String,
    pub enabled: bool,
    pub sort_order: i32,
    pub base_url: String,
    pub fallback_urls: Vec<String>,
    pub auth_mode: String,
    pub auth_env_var: String,
    pub has_saved_secret: bool,
    pub has_extra_secrets: bool,
    pub env_var_detected: bool,
    pub adapter_config: Value,
    pub proxy_mode: String,
    pub proxy_url: String,
    pub unit_name: String,
    pub conversion_mode: String,
    pub conversion_factor: f64,
    pub alert_threshold_cny: Option<f64>,
    pub alert_threshold_raw: Option<f64>,
    pub alert_cooldown_min: i64,
    pub latest: Option<BalanceSnapshot>,
    pub today_spend_cny: f64,
    pub cycle_info: Option<CycleInfo>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LedgerEntry {
    pub id: i64,
    pub provider_id: String,
    pub provider_name: String,
    pub recorded_at: String,
    /// "consume" | "topup" | "adjust"
    pub entry_type: String,
    pub raw_before: f64,
    pub raw_after: f64,
    pub raw_delta: f64,
    pub cny_before: f64,
    pub cny_after: f64,
    pub cny_delta: f64,
    pub unit_name: String,
    pub fx_rate_used: f64,
    /// "auto_poll" | "manual" | "external_script"
    pub source: String,
    pub tag: String,
    pub note: String,
    pub snapshot_id: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SummaryStats {
    pub total_cny: f64,
    pub today_spend_cny: f64,
    pub week_spend_cny: f64,
    pub month_spend_cny: f64,
    pub active_count: usize,
    pub healthy_count: usize,
    pub warning_count: usize,
    pub error_count: usize,
    pub usd_cny_rate: f64,
    pub fx_updated_at: String,
    pub last_sync_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DashboardBundle {
    pub summary: SummaryStats,
    pub providers: Vec<ProviderView>,
    pub settings: AppSettings,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TimeSeriesPoint {
    pub bucket: String,
    pub spend_cny: f64,
    pub topup_cny: f64,
    pub by_provider: serde_json::Map<String, Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProviderSpendShare {
    pub provider_id: String,
    pub provider_name: String,
    pub spend_cny: f64,
    pub count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AnalyticsResult {
    pub series: Vec<TimeSeriesPoint>,
    pub shares: Vec<ProviderSpendShare>,
    pub total_spend_cny: f64,
    pub total_topup_cny: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppSettings {
    pub language: String, // "zh" | "en"
    pub poll_interval_minutes: u64,
    pub polling_paused: bool,
    pub always_on_top: bool,
    pub widget_opacity: f64,
    pub widget_compact: bool,
    pub mini_provider_id: String, // "all" or specific provider id
    pub widget_display_unit: String, // "cny" | "raw"
    pub widget_number_format: String, // "wan" | "k" | "full"
    pub edge_snap: bool,
    pub edge_auto_hide: bool,
    pub autostart: bool,
    pub default_proxy_url: String,
    pub fx_mode: String, // "auto" | "manual"
    pub manual_usd_cny: f64,
    pub live_usd_cny: f64,
    pub fx_updated_at: String,
    pub notifications_enabled: bool,
    pub db_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConfigFieldSchema {
    pub key: String,
    pub label: String,
    /// "text" | "number" | "select" | "secret" | "textarea" | "boolean"
    pub field_type: String,
    pub placeholder: String,
    pub help: String,
    pub default_value: Value,
    pub options: Vec<SelectOption>,
    /// If true, stored in extra_secrets_enc (DPAPI encrypted) instead of adapter_config.
    pub is_secret: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SelectOption {
    pub value: String,
    pub label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AdapterSchema {
    pub adapter_type: String,
    pub display_name: String,
    pub description: String,
    pub default_base_url: String,
    pub default_fallback_urls: Vec<String>,
    pub default_auth_mode: String,
    pub default_env_var: String,
    pub default_unit_name: String,
    pub default_conversion_mode: String,
    pub default_conversion_factor: f64,
    pub default_proxy_mode: String,
    pub supports_auto_poll: bool,
    pub fields: Vec<ConfigFieldSchema>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TestConnectionResult {
    pub ok: bool,
    pub raw_balance: Option<f64>,
    pub cny_balance: Option<f64>,
    pub unit_name: String,
    pub fx_rate_used: f64,
    pub latency_ms: i64,
    pub breakdown: Value,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ManualAdjustInput {
    pub provider_id: String,
    pub new_raw_balance: f64,
    pub entry_type: Option<String>, // auto | consume | topup | adjust
    pub tag: String,
    pub note: String,
    pub source: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LedgerQuery {
    pub provider_id: Option<String>,
    pub entry_type: Option<String>,
    pub start_date: Option<String>,
    pub end_date: Option<String>,
    pub search: Option<String>,
    pub limit: Option<i64>,
}
