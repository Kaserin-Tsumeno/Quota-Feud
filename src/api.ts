import { invoke } from "@tauri-apps/api/core";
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
  readAgentGuide: (lang?: string) =>
    invoke<string>("read_agent_guide", { lang: lang ?? "zh" }),
  exportProvidersTemplate: () => invoke<string>("export_providers_template"),
  getProviderFavicon: (providerId: string, forceRefresh = false) =>
    invoke<string | null>("get_provider_favicon", { providerId, forceRefresh }),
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

export function formatShortTime(iso: string | null | undefined): string {
  if (!iso) return "尚未同步";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(11, 16);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const ss = String(d.getSeconds()).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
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
