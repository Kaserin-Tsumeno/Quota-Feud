import type {
  AdapterSchema,
  AnalyticsResult,
  AppSettings,
  DashboardBundle,
  LedgerEntry,
  LedgerQuery,
  ManualAdjustInput,
  ProviderInput,
  ProviderView,
} from "../types";

function svgData(svg: string): string {
  return `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}`;
}

// 虚构站点模拟图标（非真实品牌）
const mockIcons: Record<string, string | null> = {
  "p-star": svgData(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="#2563eb"/><path d="M7 13.5c2.5-4 7.5-4 10 0" stroke="#fff" stroke-width="2" fill="none" stroke-linecap="round"/><circle cx="12" cy="9" r="1.8" fill="#fff"/></svg>`
  ),
  "p-nova": svgData(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M12 2.5 21.5 20h-19z" fill="#7c3aed"/><path d="M12 9l4 7H8z" fill="#f4f4f5"/></svg>`
  ),
  "p-team": null,
  "p-ink": svgData(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect x="2.5" y="2.5" width="19" height="19" rx="5" fill="#111"/><path d="M7 8h10M7 12h7M7 16h10" stroke="#10b981" stroke-width="2.2" stroke-linecap="round"/></svg>`
  ),
  "p-backup": null,
  "p-lumen": null,
};

let settings: AppSettings = {
  language: "zh",
  poll_interval_minutes: 5,
  polling_paused: false,
  always_on_top: true,
  widget_opacity: 0.94,
  widget_compact: false,
  mini_provider_id: "p-star",
  widget_display_unit: "cny",
  widget_number_format: "wan",
  edge_snap: true,
  edge_auto_hide: true,
  autostart: true,
  default_proxy_url: "http://127.0.0.1:7890",
  fx_mode: "auto",
  manual_usd_cny: 7.25,
  live_usd_cny: 7.184,
  fx_updated_at: "2026-12-23T09:10:00+08:00",
  notifications_enabled: true,
  db_path: "C:\\Users\\User\\AppData\\Local\\AIBalanceMonitor\\monitor.db",
};

let providers: ProviderView[] = [
  {
    id: "p-star",
    name: "星河中转",
    adapter_type: "oneapi_newapi",
    enabled: true,
    sort_order: 1,
    base_url: "https://relay.star-demo.invalid",
    fallback_urls: [],
    auth_mode: "dpapi",
    auth_env_var: "",
    has_saved_secret: true,
    has_extra_secrets: false,
    env_var_detected: false,
    adapter_config: { billing_algo: "balance", gauge_full: 600 },
    proxy_mode: "direct",
    proxy_url: "",
    unit_name: "pts",
    conversion_mode: "divide_by",
    conversion_factor: 20000,
    alert_threshold_cny: 50,
    alert_threshold_raw: null,
    alert_cooldown_min: 360,
    latest: {
      id: 101,
      provider_id: "p-star",
      fetched_at: "2026-12-23T09:12:00+08:00",
      verified_at: "2026-12-23T09:12:00+08:00",
      status: "ok",
      raw_balance: 9724000,
      cny_balance: 486.2,
      fx_rate_used: 7.184,
      breakdown: { node: "主节点-华东" },
      latency_ms: 142,
      error_message: null,
    },
    today_spend_cny: 12.6,
    cycle_info: null,
  },
  {
    id: "p-nova",
    name: "Nova API",
    adapter_type: "custom_jsonpath",
    enabled: true,
    sort_order: 2,
    base_url: "https://api.nova-demo.invalid/v1/balance",
    fallback_urls: ["https://api2.nova-demo.invalid/v1/balance"],
    auth_mode: "env",
    auth_env_var: "NOVA_API_KEY",
    has_saved_secret: false,
    has_extra_secrets: false,
    env_var_detected: true,
    adapter_config: { billing_algo: "balance", gauge_full: 500, json_path: "$.data.balance" },
    proxy_mode: "system",
    proxy_url: "",
    unit_name: "USD",
    conversion_mode: "usd_live_discount",
    conversion_factor: 1.0,
    alert_threshold_cny: 30,
    alert_threshold_raw: null,
    alert_cooldown_min: 360,
    latest: {
      id: 102,
      provider_id: "p-nova",
      fetched_at: "2026-12-23T09:12:00+08:00",
      verified_at: "2026-12-23T09:12:00+08:00",
      status: "ok",
      raw_balance: 43.44,
      cny_balance: 312.08,
      fx_rate_used: 7.184,
      breakdown: { granted_balance: "10.00", topped_up_balance: "33.44" },
      latency_ms: 288,
      error_message: null,
    },
    today_spend_cny: 8.45,
    cycle_info: null,
  },
  {
    id: "p-team",
    name: "月度团队包",
    adapter_type: "manual_external",
    enabled: true,
    sort_order: 3,
    base_url: "",
    fallback_urls: [],
    auth_mode: "none",
    auth_env_var: "",
    has_saved_secret: false,
    has_extra_secrets: false,
    env_var_detected: false,
    adapter_config: {
      billing_algo: "periodic",
      cycle_type: "calendar_month",
      cycle_day: 1,
      cycle_quota_raw: 387,
      cycle_rollover: "reset",
    },
    proxy_mode: "direct",
    proxy_url: "",
    unit_name: "CNY",
    conversion_mode: "native_cny",
    conversion_factor: 1.0,
    alert_threshold_cny: 40,
    alert_threshold_raw: null,
    alert_cooldown_min: 360,
    latest: {
      id: 103,
      provider_id: "p-team",
      fetched_at: "2026-12-23T09:12:00+08:00",
      verified_at: "2026-12-23T09:12:00+08:00",
      status: "manual",
      raw_balance: 240,
      cny_balance: 240,
      fx_rate_used: 7.184,
      breakdown: {},
      latency_ms: null,
      error_message: null,
    },
    today_spend_cny: 2.36,
    cycle_info: {
      algo: "periodic",
      cycle_type: "calendar_month",
      label: "每月 1 日",
      cycle_start_date: "2026-12-01",
      next_reset_date: "2027-01-01",
      days_remaining: 9,
      quota_raw: 387,
      rollover: "reset",
      percent_remaining: 62,
    },
  },
  {
    id: "p-ink",
    name: "墨码编程",
    adapter_type: "custom_jsonpath",
    enabled: true,
    sort_order: 4,
    base_url: "https://inkcode-demo.invalid/api/credits",
    fallback_urls: [],
    auth_mode: "dpapi",
    auth_env_var: "",
    has_saved_secret: true,
    has_extra_secrets: false,
    env_var_detected: false,
    adapter_config: { billing_algo: "balance" }, // 故意未设满格：展示细灰线
    proxy_mode: "custom",
    proxy_url: "http://127.0.0.1:7890",
    unit_name: "credits",
    conversion_mode: "multiply_fixed",
    conversion_factor: 0.125,
    alert_threshold_cny: 20,
    alert_threshold_raw: null,
    alert_cooldown_min: 360,
    latest: {
      id: 104,
      provider_id: "p-ink",
      fetched_at: "2026-12-23T09:12:00+08:00",
      verified_at: "2026-12-23T09:12:00+08:00",
      status: "ok",
      raw_balance: 1824,
      cny_balance: 228.0,
      fx_rate_used: 7.184,
      breakdown: {},
      latency_ms: 194,
      error_message: null,
    },
    today_spend_cny: 0,
    cycle_info: null,
  },
  {
    id: "p-backup",
    name: "备用节点",
    adapter_type: "oneapi_newapi",
    enabled: true,
    sort_order: 5,
    base_url: "https://backup-relay.invalid",
    fallback_urls: [],
    auth_mode: "dpapi",
    auth_env_var: "",
    has_saved_secret: true,
    has_extra_secrets: false,
    env_var_detected: false,
    adapter_config: { billing_algo: "balance", gauge_full: 100 },
    proxy_mode: "direct",
    proxy_url: "",
    unit_name: "CNY",
    conversion_mode: "native_cny",
    conversion_factor: 1.0,
    alert_threshold_cny: 30,
    alert_threshold_raw: null,
    alert_cooldown_min: 360,
    latest: {
      id: 105,
      provider_id: "p-backup",
      fetched_at: "2026-12-23T09:12:00+08:00",
      verified_at: "2026-12-23T09:12:00+08:00",
      status: "warning",
      raw_balance: 18.32,
      cny_balance: 18.32,
      fx_rate_used: 7.184,
      breakdown: {},
      latency_ms: 165,
      error_message: null,
    },
    today_spend_cny: 0,
    cycle_info: null,
  },
  {
    id: "p-lumen",
    name: "Lumen",
    adapter_type: "custom_jsonpath",
    enabled: true,
    sort_order: 6,
    base_url: "https://api.lumen-demo.invalid/me",
    fallback_urls: [],
    auth_mode: "env",
    auth_env_var: "LUMEN_TOKEN",
    has_saved_secret: false,
    has_extra_secrets: false,
    env_var_detected: false,
    adapter_config: { billing_algo: "balance", gauge_full: 200 },
    proxy_mode: "system",
    proxy_url: "",
    unit_name: "USD",
    conversion_mode: "usd_live_discount",
    conversion_factor: 1.0,
    alert_threshold_cny: 20,
    alert_threshold_raw: null,
    alert_cooldown_min: 360,
    latest: {
      id: 106,
      provider_id: "p-lumen",
      fetched_at: "2026-12-23T09:12:00+08:00",
      verified_at: "2026-12-23T09:12:00+08:00",
      status: "error",
      raw_balance: null,
      cny_balance: null,
      fx_rate_used: null,
      breakdown: {},
      latency_ms: 410,
      error_message: "鉴权失败 401：密钥无效或已过期",
    },
    today_spend_cny: 0,
    cycle_info: null,
  },
];

let ledger: LedgerEntry[] = [
  {
    id: 1,
    provider_id: "p-star",
    provider_name: "星河中转",
    recorded_at: "2026-12-23T09:05:00+08:00",
    entry_type: "consume",
    raw_before: 9976000,
    raw_after: 9724000,
    raw_delta: -252000,
    cny_before: 498.8,
    cny_after: 486.2,
    cny_delta: -12.6,
    unit_name: "pts",
    fx_rate_used: 7.184,
    source: "auto_poll",
    tag: "代码补全",
    note: "早间重构批处理",
    snapshot_id: 101,
  },
  {
    id: 2,
    provider_id: "p-nova",
    provider_name: "Nova API",
    recorded_at: "2026-12-23T08:40:00+08:00",
    entry_type: "consume",
    raw_before: 44.62,
    raw_after: 43.44,
    raw_delta: -1.18,
    cny_before: 320.53,
    cny_after: 312.08,
    cny_delta: -8.45,
    unit_name: "USD",
    fx_rate_used: 7.184,
    source: "auto_poll",
    tag: "图像生成",
    note: "",
    snapshot_id: 102,
  },
  {
    id: 3,
    provider_id: "p-team",
    provider_name: "月度团队包",
    recorded_at: "2026-12-22T21:15:00+08:00",
    entry_type: "consume",
    raw_before: 256,
    raw_after: 240,
    raw_delta: -16,
    cny_before: 256,
    cny_after: 240,
    cny_delta: -16,
    unit_name: "CNY",
    fx_rate_used: 7.184,
    source: "manual",
    tag: "手动记账",
    note: "周二设计稿生成",
    snapshot_id: 103,
  },
  {
    id: 4,
    provider_id: "p-star",
    provider_name: "星河中转",
    recorded_at: "2026-12-20T14:20:00+08:00",
    entry_type: "topup",
    raw_before: 1976000,
    raw_after: 11976000,
    raw_delta: 10000000,
    cny_before: 98.8,
    cny_after: 598.8,
    cny_delta: 500,
    unit_name: "pts",
    fx_rate_used: 7.184,
    source: "auto_poll",
    tag: "充值",
    note: "12 月额度补充",
    snapshot_id: null,
  },
  {
    id: 5,
    provider_id: "p-backup",
    provider_name: "备用节点",
    recorded_at: "2026-12-19T19:02:00+08:00",
    entry_type: "consume",
    raw_before: 42.1,
    raw_after: 18.32,
    raw_delta: -23.78,
    cny_before: 42.1,
    cny_after: 18.32,
    cny_delta: -23.78,
    unit_name: "CNY",
    fx_rate_used: 7.184,
    source: "auto_poll",
    tag: "备线切换",
    note: "主站维护临时切换",
    snapshot_id: 105,
  },
];

const schemas: AdapterSchema[] = [
  {
    adapter_type: "oneapi_newapi",
    display_name: "通用 One-API / New-API 协议",
    description: "自动探测 /v1/dashboard/billing，失败时回退 /api/user/self + New-Api-User。",
    default_base_url: "https://relay.example.com",
    default_fallback_urls: [],
    default_auth_mode: "dpapi",
    default_env_var: "",
    default_unit_name: "USD",
    default_conversion_mode: "usd_live_discount",
    default_conversion_factor: 1.0,
    default_proxy_mode: "direct",
    supports_auto_poll: true,
    fields: [
      {
        key: "user_id",
        label: "New-Api-User (可选)",
        field_type: "text",
        placeholder: "例如 1234",
        help: "仅在需要回退方案 B (/api/user/self) 时填写",
        default_value: "",
        options: [],
        is_secret: false,
      },
      {
        key: "access_token",
        label: "系统访问令牌 (可选)",
        field_type: "secret",
        placeholder: "后台个人设置生成的 Access Token",
        help: "加密保存，仅用于方案 B 回退",
        default_value: "",
        options: [],
        is_secret: true,
      },
    ],
  },
  {
    adapter_type: "custom_jsonpath",
    display_name: "通用 HTTP + JSONPath",
    description: "配置任意 REST API 地址、请求头与 JSONPath 提取规则即可监控余额。",
    default_base_url: "https://api.example.com/v1/balance",
    default_fallback_urls: [],
    default_auth_mode: "env",
    default_env_var: "MY_API_KEY",
    default_unit_name: "USD",
    default_conversion_mode: "usd_live_discount",
    default_conversion_factor: 1.0,
    default_proxy_mode: "system",
    supports_auto_poll: true,
    fields: [
      {
        key: "method",
        label: "HTTP 方法",
        field_type: "select",
        placeholder: "",
        help: "",
        default_value: "GET",
        options: [
          { value: "GET", label: "GET" },
          { value: "POST", label: "POST" },
        ],
        is_secret: false,
      },
      {
        key: "json_path",
        label: "余额 JSONPath",
        field_type: "text",
        placeholder: "$.data.balance",
        help: "RFC 9535 语法，如 $.total_available",
        default_value: "$.data.balance",
        options: [],
        is_secret: false,
      },
    ],
  },
  {
    adapter_type: "manual_external",
    display_name: "手动记账 / CLI / 外部脚本",
    description: "无需公开接口，通过界面记一笔、CLI sync 或 MCP 推送余额。",
    default_base_url: "",
    default_fallback_urls: [],
    default_auth_mode: "none",
    default_env_var: "",
    default_unit_name: "CNY",
    default_conversion_mode: "native_cny",
    default_conversion_factor: 1.0,
    default_proxy_mode: "direct",
    supports_auto_poll: false,
    fields: [],
  },
];

function buildBundle(): DashboardBundle {
  const active = providers.filter((p) => p.enabled);
  const total_cny = active.reduce(
    (s, p) => s + (p.conversion_mode === "points_only" ? 0 : p.latest?.cny_balance ?? 0),
    0
  );
  return {
    summary: {
      total_cny,
      today_spend_cny: 23.41,
      week_spend_cny: 168.2,
      month_spend_cny: 612.75,
      active_count: active.length,
      healthy_count: active.filter((p) => p.latest?.status === "ok" || p.latest?.status === "manual").length,
      warning_count: active.filter((p) => p.latest?.status === "warning").length,
      error_count: active.filter((p) => p.latest?.status === "error" || p.latest?.status === "unconfigured").length,
      usd_cny_rate: settings.fx_mode === "manual" ? settings.manual_usd_cny : settings.live_usd_cny,
      fx_updated_at: settings.fx_updated_at,
      last_sync_at: "2026-12-23T09:12:00+08:00",
    },
    providers: providers.map((p) => ({ ...p })),
    settings: { ...settings },
  };
}

function buildAnalytics(granularity: string): AnalyticsResult {
  const base = [
    12.4, 15.2, 11.8, 19.6, 17.5, 22.1, 20.4, 28.9, 23.0, 25.6,
    19.8, 31.2, 27.4, 33.8, 25.1, 29.0, 22.7, 36.4, 31.5, 41.2,
    30.8, 35.9, 28.4, 39.2, 33.1, 44.0, 35.6, 40.8, 32.5, 23.4,
  ];
  const series =
    granularity === "month"
      ? [
          { bucket: "2026-10", spend_cny: 428.5, topup_cny: 500, by_provider: {} },
          { bucket: "2026-11", spend_cny: 542.1, topup_cny: 600, by_provider: {} },
          { bucket: "2026-12", spend_cny: 612.75, topup_cny: 500, by_provider: {} },
        ]
      : granularity === "week"
        ? [
            { bucket: "2026-W48", spend_cny: 132.4, topup_cny: 0, by_provider: {} },
            { bucket: "2026-W49", spend_cny: 158.9, topup_cny: 200, by_provider: {} },
            { bucket: "2026-W50", spend_cny: 184.2, topup_cny: 500, by_provider: {} },
            { bucket: "2026-W51", spend_cny: 168.2, topup_cny: 0, by_provider: {} },
          ]
        : base.map((v, i) => {
            const d = new Date(2026, 10, 24 + i);
            const bucket = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
            return {
              bucket,
              spend_cny: v,
              topup_cny: i === 26 ? 500 : i === 12 ? 200 : 0,
              by_provider: {},
            };
          });
  const total_spend_cny = series.reduce((a, b) => a + b.spend_cny, 0);
  const total_topup_cny = series.reduce((a, b) => a + b.topup_cny, 0);
  return {
    series,
    shares: [
      { provider_id: "p-star", provider_name: "星河中转", spend_cny: 284.6, count: 42 },
      { provider_id: "p-nova", provider_name: "Nova API", spend_cny: 196.4, count: 28 },
      { provider_id: "p-team", provider_name: "月度团队包", spend_cny: 82.0, count: 11 },
      { provider_id: "p-backup", provider_name: "备用节点", spend_cny: 49.75, count: 5 },
    ],
    total_spend_cny,
    total_topup_cny,
  };
}

export async function mockInvoke(cmd: string, args: Record<string, unknown> = {}): Promise<unknown> {
  switch (cmd) {
    case "get_dashboard_bundle":
    case "refresh_all":
    case "refresh_provider":
      return buildBundle();
    case "get_adapter_schemas":
      return schemas;
    case "get_executable_path":
      return "C:\\Apps\\QuotaFeud\\ai-balance-monitor.exe";
    case "get_provider_favicon": {
      const id = String(args.providerId ?? "");
      return mockIcons[id] ?? null;
    }
    case "set_provider_custom_icon": {
      const id = String(args.providerId ?? "");
      const uri = (args.dataUri as string | null) ?? null;
      mockIcons[id] = uri && uri.trim() ? uri : null;
      return null;
    }
    case "set_provider_icon_from_url": {
      const id = String(args.providerId ?? "");
      const uri = mockIcons["p-star"]!;
      mockIcons[id] = uri;
      return uri;
    }
    case "update_settings": {
      settings = { ...settings, ...(args.patch as Partial<AppSettings>) };
      return { ...settings };
    }
    case "refresh_fx_rate":
      return { ...settings };
    case "query_ledger": {
      const q = (args.query ?? {}) as LedgerQuery;
      return ledger.filter((e) => {
        if (q.provider_id && e.provider_id !== q.provider_id) return false;
        if (q.entry_type && e.entry_type !== q.entry_type) return false;
        if (q.search) {
          const kw = q.search.toLowerCase();
          if (
            !e.tag.toLowerCase().includes(kw) &&
            !e.note.toLowerCase().includes(kw) &&
            !e.provider_name.toLowerCase().includes(kw)
          ) {
            return false;
          }
        }
        return true;
      });
    }
    case "update_ledger_entry": {
      const id = Number(args.id);
      ledger = ledger.map((e) =>
        e.id === id ? { ...e, tag: String(args.tag ?? ""), note: String(args.note ?? "") } : e
      );
      return null;
    }
    case "delete_ledger_entry": {
      const id = Number(args.id);
      ledger = ledger.filter((e) => e.id !== id);
      return null;
    }
    case "get_analytics":
      return buildAnalytics(String(args.granularity ?? "day"));
    case "save_provider": {
      const input = args.input as ProviderInput;
      if (input.id) {
        providers = providers.map((p) =>
          p.id === input.id
            ? {
                ...p,
                name: input.name,
                enabled: input.enabled,
                base_url: input.base_url,
                fallback_urls: input.fallback_urls,
                auth_mode: input.auth_mode,
                auth_env_var: input.auth_env_var,
                adapter_config: input.adapter_config,
                proxy_mode: input.proxy_mode,
                proxy_url: input.proxy_url,
                unit_name: input.unit_name,
                conversion_mode: input.conversion_mode,
                conversion_factor: input.conversion_factor,
                alert_threshold_cny: input.alert_threshold_cny,
                alert_threshold_raw: input.alert_threshold_raw,
              }
            : p
        );
      } else {
        const id = `p-${Date.now()}`;
        providers = [
          ...providers,
          {
            id,
            name: input.name,
            adapter_type: input.adapter_type,
            enabled: input.enabled,
            sort_order: providers.length + 1,
            base_url: input.base_url,
            fallback_urls: input.fallback_urls,
            auth_mode: input.auth_mode,
            auth_env_var: input.auth_env_var,
            has_saved_secret: Boolean(input.auth_secret_plain),
            has_extra_secrets: Boolean(input.extra_secrets_plain),
            env_var_detected: false,
            adapter_config: input.adapter_config,
            proxy_mode: input.proxy_mode,
            proxy_url: input.proxy_url,
            unit_name: input.unit_name,
            conversion_mode: input.conversion_mode,
            conversion_factor: input.conversion_factor,
            alert_threshold_cny: input.alert_threshold_cny,
            alert_threshold_raw: input.alert_threshold_raw,
            alert_cooldown_min: 360,
            latest: null,
            today_spend_cny: 0,
            cycle_info: null,
          },
        ];
      }
      return buildBundle();
    }
    case "delete_provider": {
      const id = String(args.id ?? "");
      providers = providers.filter((p) => p.id !== id);
      ledger = ledger.filter((l) => l.provider_id !== id);
      return buildBundle();
    }
    case "test_provider":
      return {
        ok: true,
        raw_balance: 120.5,
        cny_balance: 865.67,
        unit_name: (args.input as ProviderInput)?.unit_name || "USD",
        fx_rate_used: 7.184,
        latency_ms: 138,
        breakdown: {},
        message: "连接成功（预览模拟数据）",
      };
    case "submit_manual_balance": {
      const input = args.input as ManualAdjustInput;
      providers = providers.map((p) =>
        p.id === input.provider_id && p.latest
          ? {
              ...p,
              latest: {
                ...p.latest,
                raw_balance: input.new_raw_balance,
                cny_balance: input.new_raw_balance,
              },
            }
          : p
      );
      return buildBundle();
    }
    case "preview_formula":
      return {
        ok: true,
        cny: Number(args.sampleRaw ?? 0) * 7.184 * Number(args.factor ?? 1),
        usd_cny: 7.184,
        error: null,
      };
    case "export_providers_template":
      return JSON.stringify(providers.map((p) => ({ name: p.name, adapter_type: p.adapter_type })), null, 2);
    case "read_agent_guide":
      return "# 额坞充图 · 开发者与 AI Agent 维护说明书（预览模式）\n\n完整内容存储在仓库 docs/agent/AGENT_GUIDE.zh-CN.md。";
    case "send_test_notification":
    case "open_dashboard":
    case "set_widget_peek_state":
    case "toggle_widget_visibility":
      return true;
    default:
      return null;
  }
}
