export interface BalanceSnapshot {
  id: number;
  provider_id: string;
  fetched_at: string;
  verified_at: string;
  status: "ok" | "warning" | "error" | "manual" | "unconfigured" | string;
  raw_balance: number | null;
  cny_balance: number | null;
  fx_rate_used: number | null;
  breakdown: Record<string, unknown>;
  latency_ms: number | null;
  error_message: string | null;
}

export interface ProviderNode {
  label: string;
  url: string;
  proxy_mode: "inherit" | "direct" | "system" | "custom" | string;
  proxy_url: string;
  enabled: boolean;
}

export interface CycleInfo {
  algo: "balance" | "periodic" | string;
  cycle_type: string;
  label: string;
  cycle_start_date: string;
  next_reset_date: string;
  days_remaining: number;
  quota_raw: number | null;
  rollover: "reset" | "accumulate" | string;
  percent_remaining: number | null;
}

export interface ProviderView {
  id: string;
  name: string;
  adapter_type: string;
  enabled: boolean;
  sort_order: number;
  base_url: string;
  fallback_urls: string[];
  auth_mode: "env" | "dpapi" | "none" | string;
  auth_env_var: string;
  has_saved_secret: boolean;
  has_extra_secrets: boolean;
  env_var_detected: boolean;
  adapter_config: Record<string, unknown>;
  proxy_mode: "direct" | "system" | "custom" | string;
  proxy_url: string;
  unit_name: string;
  conversion_mode: "native_cny" | "divide_by" | "multiply_fixed" | "usd_live_discount" | string;
  conversion_factor: number;
  alert_threshold_cny: number | null;
  alert_threshold_raw: number | null;
  alert_cooldown_min: number;
  latest: BalanceSnapshot | null;
  today_spend_cny: number;
  cycle_info: CycleInfo | null;
}

export interface ProviderInput {
  id?: string | null;
  name: string;
  adapter_type: string;
  enabled: boolean;
  sort_order?: number | null;
  base_url: string;
  fallback_urls: string[];
  auth_mode: string;
  auth_env_var: string;
  auth_secret_plain?: string | null;
  extra_secrets_plain?: Record<string, string> | null;
  adapter_config: Record<string, unknown>;
  proxy_mode: string;
  proxy_url: string;
  unit_name: string;
  conversion_mode: string;
  conversion_factor: number;
  alert_threshold_cny: number | null;
  alert_threshold_raw: number | null;
  alert_cooldown_min?: number | null;
}

export interface SummaryStats {
  total_cny: number;
  today_spend_cny: number;
  week_spend_cny: number;
  month_spend_cny: number;
  active_count: number;
  healthy_count: number;
  warning_count: number;
  error_count: number;
  usd_cny_rate: number;
  fx_updated_at: string;
  last_sync_at: string | null;
}

export interface AppSettings {
  language: "zh" | "en" | string;
  poll_interval_minutes: number;
  polling_paused: boolean;
  always_on_top: boolean;
  widget_opacity: number;
  widget_compact: boolean;
  mini_provider_id: string;
  widget_display_unit: "cny" | "raw" | string;
  widget_number_format?: "wan" | "k" | "full" | string;
  edge_snap: boolean;
  edge_auto_hide: boolean;
  autostart: boolean;
  default_proxy_url: string;
  fx_mode: "auto" | "manual" | string;
  manual_usd_cny: number;
  live_usd_cny: number;
  fx_updated_at: string;
  notifications_enabled: boolean;
  db_path: string;
}

export interface DashboardBundle {
  summary: SummaryStats;
  providers: ProviderView[];
  settings: AppSettings;
}

export interface LedgerEntry {
  id: number;
  provider_id: string;
  provider_name: string;
  recorded_at: string;
  entry_type: "consume" | "topup" | "adjust" | string;
  raw_before: number;
  raw_after: number;
  raw_delta: number;
  cny_before: number;
  cny_after: number;
  cny_delta: number;
  unit_name: string;
  fx_rate_used: number;
  source: string;
  tag: string;
  note: string;
  snapshot_id: number | null;
}

export interface LedgerQuery {
  provider_id?: string | null;
  entry_type?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  search?: string | null;
  limit?: number | null;
}

export interface TimeSeriesPoint {
  bucket: string;
  spend_cny: number;
  topup_cny: number;
  by_provider: Record<string, number>;
}

export interface ProviderSpendShare {
  provider_id: string;
  provider_name: string;
  spend_cny: number;
  count: number;
}

export interface AnalyticsResult {
  series: TimeSeriesPoint[];
  shares: ProviderSpendShare[];
  total_spend_cny: number;
  total_topup_cny: number;
}

export interface SelectOption {
  value: string;
  label: string;
}

export interface ConfigFieldSchema {
  key: string;
  label: string;
  field_type: "text" | "number" | "select" | "secret" | "textarea" | "boolean" | string;
  placeholder: string;
  help: string;
  default_value: unknown;
  options: SelectOption[];
  is_secret: boolean;
}

export interface AdapterSchema {
  adapter_type: string;
  display_name: string;
  description: string;
  default_base_url: string;
  default_fallback_urls: string[];
  default_auth_mode: string;
  default_env_var: string;
  default_unit_name: string;
  default_conversion_mode: string;
  default_conversion_factor: number;
  default_proxy_mode: string;
  supports_auto_poll: boolean;
  fields: ConfigFieldSchema[];
}

export interface TestConnectionResult {
  ok: boolean;
  raw_balance: number | null;
  cny_balance: number | null;
  unit_name: string;
  fx_rate_used: number;
  latency_ms: number;
  breakdown: Record<string, unknown>;
  message: string;
}

export interface FormulaPreviewResult {
  ok: boolean;
  cny: number | null;
  usd_cny: number;
  error: string | null;
}

export interface ManualAdjustInput {
  provider_id: string;
  new_raw_balance: number;
  entry_type?: string | null;
  tag: string;
  note: string;
  source?: string | null;
}
