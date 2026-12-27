import { invoke } from "./tauriEnv";
import type {
  AdapterSchema,
  AnalyticsResult,
  AppSettings,
  DashboardBundle,
  FormulaPreviewResult,
  LedgerEntry,
  LedgerQuery,
  ManualAdjustInput,
  ProviderInput,
  TestConnectionResult,
} from "./types";

export const api = {
  getBundle: () => invoke<DashboardBundle>("get_dashboard_bundle"),
  getAdapterSchemas: () => invoke<AdapterSchema[]>("get_adapter_schemas"),
  saveProvider: (input: ProviderInput) =>
    invoke<DashboardBundle>("save_provider", { input }),
  deleteProvider: (id: string) =>
    invoke<DashboardBundle>("delete_provider", { id }),
  testProvider: (input: ProviderInput) =>
    invoke<TestConnectionResult>("test_provider", { input }),
  refreshAll: () => invoke<DashboardBundle>("refresh_all"),
  refreshProvider: (id: string) =>
    invoke<DashboardBundle>("refresh_provider", { id }),
  submitManualBalance: (input: ManualAdjustInput) =>
    invoke<DashboardBundle>("submit_manual_balance", { input }),
  queryLedger: (query: LedgerQuery) =>
    invoke<LedgerEntry[]>("query_ledger", { query }),
  updateLedgerEntry: (
    id: number,
    entryType: string | null,
    tag: string,
    note: string
  ) =>
    invoke<void>("update_ledger_entry", {
      id,
      entryType,
      tag,
      note,
    }),
  deleteLedgerEntry: (id: number) => invoke<void>("delete_ledger_entry", { id }),
  getAnalytics: (
    granularity: "day" | "week" | "month",
    days: number,
    providerId?: string | null
  ) =>
    invoke<AnalyticsResult>("get_analytics", {
      granularity,
      days,
      providerId: providerId && providerId !== "all" ? providerId : null,
    }),
  updateSettings: (patch: Partial<AppSettings>) =>
    invoke<AppSettings>("update_settings", { patch }),
  refreshFxRate: () => invoke<AppSettings>("refresh_fx_rate"),
  exportLedger: (path: string, format: "csv" | "xlsx", query: LedgerQuery) =>
    invoke<number>("export_ledger", { path, format, query }),
  openDashboard: (tab?: string) =>
    invoke<void>("open_dashboard", { tab: tab ?? null }),
  toggleWidgetVisibility: () => invoke<boolean>("toggle_widget_visibility"),
  setWidgetPeekState: (hidden: boolean) =>
    invoke<void>("set_widget_peek_state", { hidden }),
  setWidgetEdgeState: (dockEdge: string | null, suspended: boolean) =>
    invoke<void>("set_widget_edge_state", { dockEdge, suspended }),
  showWidgetContextMenu: (dockEdge: string | null) =>
    invoke<void>("show_widget_context_menu", { dockEdge }),
  animateWidgetPosition: (targetX: number, targetY: number, durationMs = 220) =>
    invoke<void>("animate_widget_position", { targetX, targetY, durationMs }),
  cancelWidgetAnimation: () => invoke<void>("cancel_widget_animation"),
  readAgentGuide: (lang?: string) =>
    invoke<string>("read_agent_guide", { lang: lang ?? "zh" }),
  exportProvidersTemplate: () => invoke<string>("export_providers_template"),
  getProviderFavicon: (providerId: string, forceRefresh = false) =>
    invoke<string | null>("get_provider_favicon", { providerId, forceRefresh }),
  setProviderCustomIcon: (providerId: string, dataUri: string | null) =>
    invoke<void>("set_provider_custom_icon", { providerId, dataUri }),
  setProviderIconFromUrl: (providerId: string, url: string) =>
    invoke<string>("set_provider_icon_from_url", { providerId, url }),
  previewFormula: (expression: string, sampleRaw: number, factor = 1.0) =>
    invoke<FormulaPreviewResult>("preview_formula", { expression, sampleRaw, factor }),
  getExecutablePath: () => invoke<string>("get_executable_path"),
  sendTestNotification: () => invoke<void>("send_test_notification"),
};

export function formatCny(val: number | null | undefined): string {
  if (val === null || val === undefined || Number.isNaN(val)) return "—";
  return `¥${val.toLocaleString("zh-CN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatRaw(
  val: number | null | undefined,
  unit: string
): string {
  if (val === null || val === undefined || Number.isNaN(val)) return "—";
  if (unit === "pts" || unit === "credits") {
    return `${Math.round(val).toLocaleString("zh-CN")} ${unit}`;
  }
  if (unit === "USD" || unit === "$") {
    return `$${val.toFixed(2)}`;
  }
  if (unit === "CNY" || unit === "¥") {
    return `¥${val.toFixed(2)}`;
  }
  return `${val.toFixed(2)} ${unit}`;
}

export function formatShortTime(iso: string | null | undefined, empty = "—"): string {
  if (!iso) return empty;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(11, 16);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

/** 金额数字部分（不带 ¥），用于把货币符号单独缩小显示 */
export function formatMoney(val: number | null | undefined, digits = 2): string {
  if (val === null || val === undefined || Number.isNaN(val)) return "—";
  return val.toLocaleString("zh-CN", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

/** 紧凑的原始余额显示：大数字用 万 / k 缩写 */
export function formatRawCompact(
  val: number | null | undefined,
  unit: string,
  lang: "zh" | "en" = "zh"
): string {
  if (val === null || val === undefined || Number.isNaN(val)) return "—";
  const abs = Math.abs(val);
  if ((unit === "pts" || unit === "credits" || !/^(USD|\$|CNY|¥)$/.test(unit)) && abs >= 100_000) {
    const s =
      lang === "zh"
        ? `${(val / 10_000).toLocaleString("zh-CN", { maximumFractionDigits: 1 })}万`
        : `${(val / 1_000).toLocaleString("en-US", { maximumFractionDigits: 1 })}k`;
    return `${s} ${unit}`;
  }
  return formatRaw(val, unit);
}

export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const mo = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${mo}-${dd} ${hh}:${mm}`;
}
