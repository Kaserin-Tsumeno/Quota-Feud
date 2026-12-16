import React, { useCallback, useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { save } from "@tauri-apps/plugin-dialog";
import {
  Activity,
  Bell,
  BookOpen,
  Download,
  Edit3,
  Globe,
  Languages,
  LayoutDashboard,
  Plus,
  Receipt,
  RefreshCw,
  Server,
  Settings,
  Shield,
  Trash2,
} from "lucide-react";
import { api, formatCny, formatDateTime, formatRaw, formatShortTime } from "../api";
import { getI18n, normalizeLang } from "../i18n";
import type {
  AdapterSchema,
  AnalyticsResult,
  DashboardBundle,
  LedgerEntry,
  ProviderView,
} from "../types";
import { AgentGuideView } from "./AgentGuideView";
import { ChartsPanel } from "./ChartsPanel";
import { ManualEntryModal } from "./ManualEntryModal";
import { ProviderModal } from "./ProviderModal";
import { SiteAvatar } from "./SiteAvatar";

type TabKey = "overview" | "ledger" | "providers" | "settings" | "guide";

export const DashboardView: React.FC = () => {
  const [tab, setTab] = useState<TabKey>("overview");
  const [bundle, setBundle] = useState<DashboardBundle | null>(null);
  const [schemas, setSchemas] = useState<AdapterSchema[]>([]);
  const [analytics, setAnalytics] = useState<AnalyticsResult | null>(null);
  const [ledger, setLedger] = useState<LedgerEntry[]>([]);

  const [granularity, setGranularity] = useState<"day" | "week" | "month">("day");
  const [days, setDays] = useState<number>(30);
  const [filterProvider, setFilterProvider] = useState<string>("all");
  const [filterType, setFilterType] = useState<string>("all");
  const [searchKw, setSearchKw] = useState<string>("");

  const [refreshing, setRefreshing] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingProvider, setEditingProvider] = useState<ProviderView | null>(null);
  const [manualProvider, setManualProvider] = useState<ProviderView | null>(null);
  const [exePath, setExePath] = useState<string>("ai-balance-monitor.exe");
  const [toast, setToast] = useState<string>("");

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(""), 2800);
  };

  const loadAll = useCallback(async () => {
    try {
      const [b, sc, ep] = await Promise.all([
        api.getBundle(),
        api.getAdapterSchemas(),
        api.getExecutablePath().catch(() => "ai-balance-monitor.exe"),
      ]);
      setBundle(b);
      setSchemas(sc);
      setExePath(ep);
    } catch (e) {
      console.error(e);
    }
  }, []);

  const loadAnalyticsAndLedger = useCallback(async () => {
    try {
      const [an, lg] = await Promise.all([
        api.getAnalytics(granularity, days, filterProvider),
        api.queryLedger({
          provider_id: filterProvider === "all" ? null : filterProvider,
          entry_type: filterType === "all" ? null : filterType,
          search: searchKw.trim() || null,
          limit: 500,
        }),
      ]);
      setAnalytics(an);
      setLedger(lg);
    } catch (e) {
      console.error(e);
    }
  }, [granularity, days, filterProvider, filterType, searchKw]);

  useEffect(() => {
    loadAll();
    const u1 = listen("balances-updated", () => {
      loadAll();
      loadAnalyticsAndLedger();
    });
    const u2 = listen<string>("switch-tab", (ev) => {
      const t = ev.payload as TabKey;
      if (["overview", "ledger", "providers", "settings", "guide"].includes(t)) {
        setTab(t);
      }
    });
    return () => {
      u1.then((f) => f());
      u2.then((f) => f());
    };
  }, [loadAll, loadAnalyticsAndLedger]);

  useEffect(() => {
    loadAnalyticsAndLedger();
  }, [loadAnalyticsAndLedger]);

  if (!bundle) {
    return (
      <div className="h-full w-full panel-surface flex items-center justify-center text-slate-400 text-sm">
        正在初始化面板 / Initializing…
      </div>
    );
  }

  const { summary, providers, settings } = bundle;
  const lang = normalizeLang(settings.language);
  const t = getI18n(lang);

  const toggleLanguage = async () => {
    const next = lang === "zh" ? "en" : "zh";
    await api.updateSettings({ language: next });
    await loadAll();
  };

  const handleRefreshAll = async () => {
    setRefreshing(true);
    try {
      const updated = await api.refreshAll();
      setBundle(updated);
      await loadAnalyticsAndLedger();
      showToast(t.syncedAll);
    } catch (e) {
      showToast(`${t.fetchFailed}: ${e}`);
    } finally {
      setRefreshing(false);
    }
  };

  const handleExport = async (format: "csv" | "xlsx") => {
    try {
      const path = await save({
        defaultPath: `quota-feud-ledger.${format}`,
        filters: [
          {
            name: format === "xlsx" ? "Excel Workbook" : "CSV Table",
            extensions: [format],
          },
        ],
      });
      if (!path) return;
      const count = await api.exportLedger(path, format, {
        provider_id: filterProvider === "all" ? null : filterProvider,
        entry_type: filterType === "all" ? null : filterType,
        search: searchKw.trim() || null,
        limit: 5000,
      });
      showToast(
        lang === "en" ? `Exported ${count} rows to ${path}` : `已导出 ${count} 条账单记录到 ${path}`
      );
    } catch (e) {
      showToast(String(e));
    }
  };

  const handleDeleteProvider = async (p: ProviderView) => {
    const msg =
      lang === "en"
        ? `Delete provider "${p.name}" and its historical ledger entries?`
        : `确定删除站点「${p.name}」？关联的历史流水也会一并删除。`;
    if (!window.confirm(msg)) return;
    const updated = await api.deleteProvider(p.id);
    setBundle(updated);
    await loadAnalyticsAndLedger();
    showToast(lang === "en" ? `Deleted ${p.name}` : `已删除站点 ${p.name}`);
  };

  const handleEditLedgerTag = async (entry: LedgerEntry) => {
    const nextTag = window.prompt(lang === "en" ? "Edit tag:" : "修改备注标签：", entry.tag);
    if (nextTag === null) return;
    const nextNote = window.prompt(lang === "en" ? "Edit note:" : "修改详细备注：", entry.note);
    if (nextNote === null) return;
    await api.updateLedgerEntry(entry.id, null, nextTag.trim(), nextNote.trim());
    await loadAnalyticsAndLedger();
    showToast(lang === "en" ? "Entry updated" : "流水备注已更新");
  };

  const navItems: { key: TabKey; label: string; icon: React.ReactNode }[] = [
    { key: "overview", label: t.navOverview, icon: <LayoutDashboard className="w-4 h-4" /> },
    { key: "ledger", label: t.navLedger, icon: <Receipt className="w-4 h-4" /> },
    { key: "providers", label: t.navProviders, icon: <Server className="w-4 h-4" /> },
    { key: "settings", label: t.navSettings, icon: <Settings className="w-4 h-4" /> },
    { key: "guide", label: t.navGuide, icon: <BookOpen className="w-4 h-4" /> },
  ];

  return (
    <div className="h-full w-full panel-surface flex text-slate-100 select-text">
      {/* Left Sidebar */}
      <aside className="w-52 shrink-0 border-r border-white/[0.07] bg-slate-950/60 flex flex-col">
        <div className="px-4 py-4 border-b border-white/[0.07]">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-xl bg-gradient-to-br from-cyan-400 to-indigo-500 flex items-center justify-center text-slate-950 font-bold text-xs shadow-lg shadow-cyan-500/20">
              {lang === "zh" ? "额" : "QF"}
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold tracking-wide text-white truncate">
                {t.brand}
              </div>
              <div className="text-[10px] text-slate-400 truncate">{t.brandSub}</div>
            </div>
          </div>
        </div>

        <nav className="flex-1 p-2.5 space-y-1">
          {navItems.map((item) => (
            <button
              key={item.key}
              onClick={() => setTab(item.key)}
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium transition ${
                tab === item.key
                  ? "bg-cyan-500/15 text-cyan-300 border border-cyan-400/25"
                  : "text-slate-400 hover:bg-white/[0.05] hover:text-slate-200 border border-transparent"
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </nav>

        <div className="p-3 border-t border-white/[0.07] space-y-2 text-[11px] text-slate-400">
          <div className="flex items-center justify-between">
            <span>{t.fxLabel}</span>
            <span className="font-mono text-slate-200">{summary.usd_cny_rate.toFixed(3)}</span>
          </div>
          <div className="flex items-center justify-between">
            <span>{t.lastSync}</span>
            <span className="font-mono text-slate-300">{formatShortTime(summary.last_sync_at)}</span>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            <button
              onClick={() => api.toggleWidgetVisibility()}
              className="col-span-2 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/10 text-slate-200 transition text-[11px]"
            >
              {t.toggleWidget}
            </button>
            <button
              onClick={toggleLanguage}
              title="Switch 中文 / English"
              className="py-1.5 rounded-lg bg-white/[0.06] hover:bg-cyan-500/20 text-cyan-300 transition text-[11px] font-mono flex items-center justify-center gap-1"
            >
              <Languages className="w-3 h-3" />
              {lang === "zh" ? "EN" : "中"}
            </button>
          </div>
        </div>
      </aside>

      {/* Main Workspace */}
      <main className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <header className="px-6 py-3.5 border-b border-white/[0.07] flex items-center justify-between shrink-0">
          <div>
            <h1 className="text-base font-semibold text-white">
              {navItems.find((n) => n.key === tab)?.label}
            </h1>
            <p className="text-[11px] text-slate-400">{t.headerSub}</p>
          </div>
          <div className="flex items-center gap-2">
            {toast && (
              <span className="px-3 py-1 rounded-lg bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 text-xs">
                {toast}
              </span>
            )}
            <button
              onClick={() => {
                setEditingProvider(null);
                setModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-slate-100 text-xs font-medium transition"
            >
              <Plus className="w-3.5 h-3.5" />
              {t.addProvider}
            </button>
            <button
              onClick={handleRefreshAll}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold transition disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`} />
              {refreshing ? t.syncing : t.refreshAll}
            </button>
          </div>
        </header>

        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* TAB 1: OVERVIEW */}
          {tab === "overview" && (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div className="rounded-2xl bg-gradient-to-br from-cyan-500/15 to-slate-900/90 border border-cyan-400/20 p-4">
                  <div className="text-xs text-slate-400">{t.totalAssetsCny}</div>
                  <div className="text-2xl font-bold font-mono text-white tabular-nums mt-1">
                    {formatCny(summary.total_cny)}
                  </div>
                  <div className="text-[11px] text-cyan-300/80 mt-1">
                    {t.enabledSites(summary.active_count)}
                  </div>
                </div>
                <div className="rounded-2xl bg-slate-900/75 border border-white/[0.07] p-4">
                  <div className="text-xs text-slate-400">{t.todaySpend}</div>
                  <div className="text-2xl font-bold font-mono text-rose-300 tabular-nums mt-1">
                    -{formatCny(summary.today_spend_cny)}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1">{t.autoDiffHint}</div>
                </div>
                <div className="rounded-2xl bg-slate-900/75 border border-white/[0.07] p-4">
                  <div className="text-xs text-slate-400">{t.weekSpend}</div>
                  <div className="text-2xl font-bold font-mono text-amber-300 tabular-nums mt-1">
                    -{formatCny(summary.week_spend_cny)}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1">{t.weekHint}</div>
                </div>
                <div className="rounded-2xl bg-slate-900/75 border border-white/[0.07] p-4">
                  <div className="text-xs text-slate-400">{t.monthSpend}</div>
                  <div className="text-2xl font-bold font-mono text-indigo-300 tabular-nums mt-1">
                    -{formatCny(summary.month_spend_cny)}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1">
                    {t.alertErrHint(summary.warning_count, summary.error_count)}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {providers.length === 0 && (
                  <div className="md:col-span-2 rounded-2xl border border-dashed border-white/15 bg-slate-900/40 p-10 text-center space-y-3">
                    <div className="text-sm font-medium text-slate-200">
                      {lang === "en"
                        ? "No providers configured yet"
                        : "尚未添加任何监测站点"}
                    </div>
                    <p className="text-xs text-slate-400">
                      {lang === "en"
                        ? "Add any REST API, One-API / New-API relay, or manual periodic account freely."
                        : "本软件不内置任何第三方网站，请点击下方按钮自由添加你的 API、中转站或手动周期账户。"}
                    </p>
                    <button
                      onClick={() => {
                        setEditingProvider(null);
                        setModalOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold transition"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      {t.addNewProvider}
                    </button>
                  </div>
                )}
                {providers.map((p) => {
                  const st = p.latest?.status;
                  const bd = p.latest?.breakdown || {};
                  return (
                    <div
                      key={p.id}
                      className={`rounded-2xl p-4 border transition ${
                        !p.enabled
                          ? "bg-slate-900/35 border-white/[0.04] opacity-60"
                          : st === "warning"
                            ? "bg-amber-950/20 border-amber-400/30"
                            : st === "error"
                              ? "bg-rose-950/20 border-rose-400/25"
                              : "bg-slate-900/75 border-white/[0.08]"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <SiteAvatar providerId={p.id} name={p.name} status={st} size="md" />
                            <h3 className="text-sm font-semibold text-white truncate">{p.name}</h3>
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/[0.06] text-slate-300">
                              {p.proxy_mode === "direct"
                                ? t.direct
                                : p.proxy_mode === "system"
                                  ? t.systemProxy
                                  : t.customProxy}
                            </span>
                            {p.cycle_info && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-500/20 border border-indigo-400/25 text-indigo-200">
                                {p.cycle_info.label} ·{" "}
                                {p.cycle_info.days_remaining === 0
                                  ? t.resetToday
                                  : `${t.daysLater(p.cycle_info.days_remaining)} (${p.cycle_info.next_reset_date.slice(5)})`}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-400 font-mono truncate mt-1">
                            {p.base_url || p.adapter_type}
                          </div>
                          {p.cycle_info?.percent_remaining !== null &&
                            p.cycle_info?.percent_remaining !== undefined && (
                              <div className="mt-2 flex items-center gap-2">
                                <div className="flex-1 h-1.5 rounded-full bg-white/10 overflow-hidden">
                                  <div
                                    className="h-full rounded-full bg-gradient-to-r from-indigo-400 to-cyan-400"
                                    style={{
                                      width: `${Math.max(2, Math.min(100, p.cycle_info.percent_remaining))}%`,
                                    }}
                                  />
                                </div>
                                <span className="text-[10px] font-mono text-indigo-200/90 tabular-nums">
                                  {t.remPct(Math.round(p.cycle_info.percent_remaining))}
                                </span>
                              </div>
                            )}
                        </div>

                        <div className="text-right shrink-0">
                          <div className="text-xl font-bold font-mono text-white tabular-nums">
                            {p.conversion_mode === "points_only"
                              ? t.pointsOnly
                              : formatCny(p.latest?.cny_balance)}
                          </div>
                          <div className="text-xs font-mono text-slate-400 tabular-nums">
                            {formatRaw(p.latest?.raw_balance, p.unit_name)}
                          </div>
                        </div>
                      </div>

                      <div className="mt-3 pt-2.5 border-t border-white/[0.06] space-y-2 text-[11px]">
                        {p.latest?.error_message && (
                          <div className="rounded-lg bg-rose-500/10 border border-rose-400/20 px-2.5 py-1.5 text-rose-200/95 leading-relaxed">
                            {p.latest.error_message}
                          </div>
                        )}
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="text-slate-400 flex flex-wrap items-center gap-x-2.5 gap-y-1">
                            {p.adapter_type === "manual_external" ? (
                              <span className="text-sky-300/90">{t.manualModeHint}</span>
                            ) : p.auth_mode === "env" ? (
                              !p.auth_env_var.trim() ? (
                                <span className="text-amber-300">{t.envEmptyHint}</span>
                              ) : p.env_var_detected ? (
                                <span className="text-emerald-300/90">
                                  {t.envReady(p.auth_env_var)}
                                </span>
                              ) : (
                                <span className="text-amber-300">
                                  {t.envMissing(p.auth_env_var)}
                                </span>
                              )
                            ) : p.auth_mode === "dpapi" ? (
                              <span className="text-emerald-300/80">
                                {p.has_saved_secret || p.has_extra_secrets
                                  ? t.dpapiReady
                                  : t.dpapiMissing}
                              </span>
                            ) : null}
                            {bd.granted_balance !== undefined && (
                              <span>
                                {t.granted} {String(bd.granted_balance)} / {t.toppedUp}{" "}
                                {String(bd.topped_up_balance)}
                              </span>
                            )}
                            {bd.node !== undefined && (
                              <span>
                                {t.node} {String(bd.node)}
                              </span>
                            )}
                            {bd.plan !== undefined && <span>{String(bd.plan)}</span>}
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              onClick={() => setManualProvider(p)}
                              className="px-2 py-1 rounded-lg bg-white/[0.06] hover:bg-white/12 text-slate-200 transition"
                            >
                              {t.logEntry}
                            </button>
                            <button
                              onClick={async () => {
                                const b = await api.refreshProvider(p.id);
                                setBundle(b);
                                showToast(`${p.name} ✓`);
                              }}
                              className="px-2 py-1 rounded-lg bg-white/[0.06] hover:bg-white/12 text-cyan-300 transition"
                            >
                              {t.refresh}
                            </button>
                            <button
                              onClick={() => {
                                setEditingProvider(p);
                                setModalOpen(true);
                              }}
                              className="px-2 py-1 rounded-lg bg-white/[0.06] hover:bg-white/12 text-slate-300 transition"
                            >
                              {t.configure}
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <ChartsPanel analytics={analytics} lang={lang} />
            </>
          )}

          {/* TAB 2: LEDGER & ANALYTICS */}
          {tab === "ledger" && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <select
                    value={granularity}
                    onChange={(e) => setGranularity(e.target.value as "day" | "week" | "month")}
                    className="rounded-lg bg-slate-900 border border-white/10 px-2.5 py-1.5 text-slate-200"
                  >
                    <option value="day">{t.byDay}</option>
                    <option value="week">{t.byWeek}</option>
                    <option value="month">{t.byMonth}</option>
                  </select>
                  <select
                    value={days}
                    onChange={(e) => setDays(Number(e.target.value))}
                    className="rounded-lg bg-slate-900 border border-white/10 px-2.5 py-1.5 text-slate-200"
                  >
                    <option value={7}>{t.last7d}</option>
                    <option value={30}>{t.last30d}</option>
                    <option value={90}>{t.last90d}</option>
                    <option value={365}>{t.last1y}</option>
                  </select>
                  <select
                    value={filterProvider}
                    onChange={(e) => setFilterProvider(e.target.value)}
                    className="rounded-lg bg-slate-900 border border-white/10 px-2.5 py-1.5 text-slate-200"
                  >
                    <option value="all">{t.allProviders}</option>
                    {providers.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={filterType}
                    onChange={(e) => setFilterType(e.target.value)}
                    className="rounded-lg bg-slate-900 border border-white/10 px-2.5 py-1.5 text-slate-200"
                  >
                    <option value="all">{t.allTypes}</option>
                    <option value="consume">{t.onlyConsume}</option>
                    <option value="topup">{t.onlyTopup}</option>
                    <option value="adjust">{t.onlyAdjust}</option>
                  </select>
                  <input
                    type="text"
                    value={searchKw}
                    onChange={(e) => setSearchKw(e.target.value)}
                    placeholder={t.searchPlaceholder}
                    className="rounded-lg bg-slate-900 border border-white/10 px-3 py-1.5 text-slate-200 w-44"
                  />
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => handleExport("csv")}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs text-slate-200"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {t.exportCsv}
                  </button>
                  <button
                    onClick={() => handleExport("xlsx")}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/30 text-xs text-emerald-200"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {t.exportXlsx}
                  </button>
                </div>
              </div>

              <ChartsPanel analytics={analytics} lang={lang} />

              <div className="rounded-2xl bg-slate-900/70 border border-white/[0.07] overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-white/[0.03] text-slate-400 border-b border-white/[0.06]">
                      <tr>
                        <th className="py-2.5 px-3.5">{t.colTime}</th>
                        <th className="py-2.5 px-3">{t.colProvider}</th>
                        <th className="py-2.5 px-3">{t.colType}</th>
                        <th className="py-2.5 px-3">{t.colBeforeAfter}</th>
                        <th className="py-2.5 px-3 text-right">{t.colRawDelta}</th>
                        <th className="py-2.5 px-3 text-right">{t.colCnyDelta}</th>
                        <th className="py-2.5 px-3">{t.colTagNote}</th>
                        <th className="py-2.5 px-3 text-right">{t.colAction}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.05]">
                      {ledger.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="py-10 text-center text-slate-500">
                            {t.emptyLedger}
                          </td>
                        </tr>
                      ) : (
                        ledger.map((e) => (
                          <tr key={e.id} className="hover:bg-white/[0.03]">
                            <td className="py-2.5 px-3.5 font-mono text-slate-400 tabular-nums whitespace-nowrap">
                              {formatDateTime(e.recorded_at)}
                            </td>
                            <td className="py-2.5 px-3 font-medium text-slate-200">
                              {e.provider_name}
                            </td>
                            <td className="py-2.5 px-3">
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] ${
                                  e.entry_type === "consume"
                                    ? "bg-rose-500/15 text-rose-300"
                                    : e.entry_type === "topup"
                                      ? "bg-emerald-500/15 text-emerald-300"
                                      : "bg-sky-500/15 text-sky-300"
                                }`}
                              >
                                {e.entry_type === "consume"
                                  ? t.typeConsume
                                  : e.entry_type === "topup"
                                    ? t.typeTopup
                                    : t.typeAdjust}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 font-mono text-slate-400 tabular-nums">
                              {formatRaw(e.raw_before, e.unit_name)} →{" "}
                              {formatRaw(e.raw_after, e.unit_name)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-300">
                              {e.raw_delta >= 0 ? "+" : ""}
                              {e.raw_delta.toFixed(2)} {e.unit_name}
                            </td>
                            <td
                              className={`py-2.5 px-3 text-right font-mono font-semibold tabular-nums ${
                                e.cny_delta < 0 ? "text-rose-300" : "text-emerald-300"
                              }`}
                            >
                              {e.cny_delta >= 0 ? "+" : ""}¥{e.cny_delta.toFixed(2)}
                            </td>
                            <td className="py-2.5 px-3 text-slate-300 max-w-[200px] truncate">
                              {e.tag && (
                                <span className="mr-1.5 px-1.5 py-0.5 rounded bg-white/10 text-[10px]">
                                  {e.tag}
                                </span>
                              )}
                              <span className="text-slate-400">{e.note}</span>
                            </td>
                            <td className="py-2.5 px-3 text-right whitespace-nowrap">
                              <button
                                onClick={() => handleEditLedgerTag(e)}
                                className="p-1 rounded hover:bg-white/10 text-slate-400 hover:text-slate-200 mr-1"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={async () => {
                                  await api.deleteLedgerEntry(e.id);
                                  await loadAnalyticsAndLedger();
                                }}
                                className="p-1 rounded hover:bg-rose-500/20 text-slate-400 hover:text-rose-300"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}

          {/* TAB 3: PROVIDERS */}
          {tab === "providers" && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-xs text-slate-400">{t.providersHint}</p>
                <button
                  onClick={() => {
                    setEditingProvider(null);
                    setModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-xs"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {t.addNewProvider}
                </button>
              </div>

              <div className="space-y-2.5">
                {providers.map((p) => (
                  <div
                    key={p.id}
                    className="rounded-2xl bg-slate-900/75 border border-white/[0.08] p-4 flex flex-wrap items-center justify-between gap-4"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <SiteAvatar
                          providerId={p.id}
                          name={p.name}
                          status={p.latest?.status}
                          size="sm"
                        />
                        <span className="text-sm font-semibold text-white">{p.name}</span>
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-cyan-500/15 text-cyan-300 font-mono">
                          {p.adapter_type}
                        </span>
                        {!p.enabled && (
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-700 text-slate-300">
                            {t.disabledBadge}
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-400 font-mono flex flex-wrap gap-x-4 gap-y-1">
                        <span>URL: {p.base_url || "—"}</span>
                        <span>
                          Proxy:{" "}
                          {p.proxy_mode === "direct"
                            ? t.direct
                            : p.proxy_mode === "system"
                              ? t.systemProxy
                              : p.proxy_url}
                        </span>
                        <span>
                          Conv: {p.conversion_mode} ({p.conversion_factor})
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        onClick={() => setManualProvider(p)}
                        className="px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/12 text-xs text-slate-200"
                      >
                        {t.manualLog}
                      </button>
                      <button
                        onClick={() => {
                          setEditingProvider(p);
                          setModalOpen(true);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 text-xs text-cyan-200"
                      >
                        {t.editConfig}
                      </button>
                      <button
                        onClick={() => handleDeleteProvider(p)}
                        className="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-300"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 4: SETTINGS */}
          {tab === "settings" && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
              <div className="rounded-2xl bg-slate-900/75 border border-white/[0.08] p-5 space-y-4">
                <div className="flex items-center gap-2 text-sm font-semibold text-white">
                  <Activity className="w-4 h-4 text-cyan-400" />
                  {t.settingsPollingTitle}
                </div>

                <div className="flex items-center justify-between">
                  <span>{t.languageLabel}</span>
                  <select
                    value={lang}
                    onChange={async (e) => {
                      await api.updateSettings({ language: e.target.value });
                      await loadAll();
                    }}
                    className="rounded-lg bg-slate-950 border border-white/10 px-3 py-1.5"
                  >
                    <option value="zh">简体中文（额坞充图）</option>
                    <option value="en">English (Quota Feud)</option>
                  </select>
                </div>

                <div className="flex items-center justify-between">
                  <span>{t.pollInterval}</span>
                  <select
                    value={settings.poll_interval_minutes}
                    onChange={async (e) => {
                      await api.updateSettings({
                        poll_interval_minutes: Number(e.target.value),
                      });
                      await loadAll();
                      showToast("✓");
                    }}
                    className="rounded-lg bg-slate-950 border border-white/10 px-3 py-1.5"
                  >
                    {[1, 5, 15, 30, 60].map((m) => (
                      <option key={m} value={m}>
                        {t.everyMin(m)}
                      </option>
                    ))}
                  </select>
                </div>

                <label className="flex items-center justify-between cursor-pointer">
                  <span>{t.pausePolling}</span>
                  <input
                    type="checkbox"
                    checked={settings.polling_paused}
                    onChange={async (e) => {
                      await api.updateSettings({ polling_paused: e.target.checked });
                      await loadAll();
                    }}
                  />
                </label>

                <label className="flex items-center justify-between cursor-pointer">
                  <span>{t.autostart}</span>
                  <input
                    type="checkbox"
                    checked={settings.autostart}
                    onChange={async (e) => {
                      try {
                        await api.updateSettings({ autostart: e.target.checked });
                        await loadAll();
                        showToast("✓");
                      } catch (err) {
                        showToast(String(err));
                      }
                    }}
                  />
                </label>

                <label className="flex items-center justify-between cursor-pointer">
                  <span>{t.alwaysOnTop}</span>
                  <input
                    type="checkbox"
                    checked={settings.always_on_top}
                    onChange={async (e) => {
                      await api.updateSettings({ always_on_top: e.target.checked });
                      await loadAll();
                    }}
                  />
                </label>

                <label className="flex items-center justify-between cursor-pointer">
                  <span>{t.edgeSnap}</span>
                  <input
                    type="checkbox"
                    checked={settings.edge_snap}
                    onChange={async (e) => {
                      await api.updateSettings({ edge_snap: e.target.checked });
                      await loadAll();
                    }}
                  />
                </label>

                <label className="flex items-center justify-between cursor-pointer">
                  <span>{t.edgeAutoHide}</span>
                  <input
                    type="checkbox"
                    checked={settings.edge_auto_hide}
                    onChange={async (e) => {
                      await api.updateSettings({ edge_auto_hide: e.target.checked });
                      await loadAll();
                    }}
                  />
                </label>

                <div className="flex items-center justify-between">
                  <span>{t.miniTarget}</span>
                  <select
                    value={settings.mini_provider_id || "all"}
                    onChange={async (e) => {
                      await api.updateSettings({ mini_provider_id: e.target.value });
                      await loadAll();
                    }}
                    className="rounded-lg bg-slate-950 border border-white/10 px-3 py-1.5"
                  >
                    <option value="all">{t.totalAssetsCny}</option>
                    {providers
                      .filter((p) => p.enabled)
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {t.onlyShowPrefix}
                          {p.name}
                        </option>
                      ))}
                  </select>
                </div>

                <div className="flex items-center justify-between">
                  <span>{t.defaultUnit}</span>
                  <select
                    value={settings.widget_display_unit || "cny"}
                    onChange={async (e) => {
                      await api.updateSettings({ widget_display_unit: e.target.value });
                      await loadAll();
                    }}
                    className="rounded-lg bg-slate-950 border border-white/10 px-3 py-1.5"
                  >
                    <option value="cny">{t.unitOptCny}</option>
                    <option value="raw">{t.unitOptRaw}</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <span>{t.opacityLabel}</span>
                    <span className="font-mono">{Math.round(settings.widget_opacity * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.48}
                    max={0.96}
                    step={0.02}
                    value={settings.widget_opacity}
                    onChange={async (e) => {
                      await api.updateSettings({
                        widget_opacity: Number(e.target.value),
                      });
                      await loadAll();
                    }}
                    className="w-full accent-cyan-400"
                  />
                </div>
              </div>

              <div className="rounded-2xl bg-slate-900/75 border border-white/[0.08] p-5 space-y-4">
                <div className="flex items-center gap-2 text-sm font-semibold text-white">
                  <Globe className="w-4 h-4 text-emerald-400" />
                  {t.settingsFxTitle}
                </div>

                <div className="flex items-center justify-between">
                  <span>{t.fxModeLabel}</span>
                  <select
                    value={settings.fx_mode}
                    onChange={async (e) => {
                      await api.updateSettings({ fx_mode: e.target.value });
                      await loadAll();
                    }}
                    className="rounded-lg bg-slate-950 border border-white/10 px-3 py-1.5"
                  >
                    <option value="auto">{t.fxAuto(settings.live_usd_cny)}</option>
                    <option value="manual">{t.fxManual}</option>
                  </select>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span>{t.manualFxVal}</span>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      step="0.01"
                      defaultValue={settings.manual_usd_cny}
                      onBlur={async (e) => {
                        await api.updateSettings({
                          manual_usd_cny: Number(e.target.value) || 7.25,
                        });
                        await loadAll();
                      }}
                      className="w-24 rounded-lg bg-slate-950 border border-white/10 px-2.5 py-1.5 font-mono text-right"
                    />
                    <button
                      onClick={async () => {
                        try {
                          await api.refreshFxRate();
                          await loadAll();
                          showToast("USD/CNY ✓");
                        } catch (e) {
                          showToast(String(e));
                        }
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-cyan-300"
                    >
                      {t.fetchLiveFx}
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <span>{t.defaultProxy}</span>
                  <input
                    type="text"
                    defaultValue={settings.default_proxy_url}
                    onBlur={async (e) => {
                      await api.updateSettings({ default_proxy_url: e.target.value });
                      await loadAll();
                      showToast("✓");
                    }}
                    className="w-52 rounded-lg bg-slate-950 border border-white/10 px-2.5 py-1.5 font-mono"
                  />
                </div>

                <div className="flex items-center justify-between">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settings.notifications_enabled}
                      onChange={async (e) => {
                        await api.updateSettings({
                          notifications_enabled: e.target.checked,
                        });
                        await loadAll();
                      }}
                    />
                    <span>{t.enableNotify}</span>
                  </label>
                  <button
                    onClick={() =>
                      api
                        .sendTestNotification()
                        .then(() => showToast("✓"))
                        .catch((e) => showToast(String(e)))
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-slate-200"
                  >
                    <Bell className="w-3.5 h-3.5" />
                    {t.testNotify}
                  </button>
                </div>

                <div className="pt-3 border-t border-white/[0.06] space-y-2">
                  <div className="flex items-center gap-1.5 text-emerald-300 font-medium">
                    <Shield className="w-3.5 h-3.5" />
                    {t.privacyTitle}
                  </div>
                  <div className="text-[11px] text-slate-400 font-mono break-all">
                    {t.dbPathLabel} {settings.db_path}
                  </div>
                  <button
                    onClick={async () => {
                      const json = await api.exportProvidersTemplate();
                      await navigator.clipboard.writeText(json);
                      showToast("JSON ✓");
                    }}
                    className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-slate-200"
                  >
                    {t.copyTemplate}
                  </button>
                </div>
              </div>

              {/* MCP & CLI Agent Integration Card */}
              <div className="lg:col-span-2 rounded-2xl bg-slate-900/75 border border-cyan-400/20 p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-cyan-200">{t.mcpTitle}</div>
                    <p className="text-[11px] text-slate-400 mt-0.5">{t.mcpDesc}</p>
                  </div>
                  <button
                    onClick={async () => {
                      const snippet = JSON.stringify(
                        {
                          mcpServers: {
                            "quota-feud": {
                              command: exePath,
                              args: ["mcp"],
                            },
                          },
                        },
                        null,
                        2
                      );
                      await navigator.clipboard.writeText(snippet);
                      showToast("MCP JSON ✓");
                    }}
                    className="px-3.5 py-1.5 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/30 text-cyan-200 font-medium transition"
                  >
                    {t.copyMcpBtn}
                  </button>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                  <pre className="rounded-xl bg-slate-950/90 border border-white/[0.07] p-3 text-[11px] font-mono text-slate-300 overflow-x-auto select-text">
{JSON.stringify(
  {
    mcpServers: {
      "quota-feud": {
        command: exePath,
        args: ["mcp"],
      },
    },
  },
  null,
  2
)}
                  </pre>
                  <div className="rounded-xl bg-slate-950/90 border border-white/[0.07] p-3 text-[11px] font-mono text-slate-400 space-y-1.5 select-text">
                    <div className="text-slate-200 font-sans font-medium text-xs mb-1">
                      {lang === "en" ? "CLI Quick Commands" : "常用 CLI 双向读写命令"}
                    </div>
                    <div>.\ai-balance-monitor.exe query --summary</div>
                    <div>.\ai-balance-monitor.exe query --providers</div>
                    <div>.\ai-balance-monitor.exe query --ledger --days 7</div>
                    <div>.\ai-balance-monitor.exe query --analytics --granularity day --days 30</div>
                    <div>.\ai-balance-monitor.exe refresh</div>
                    <div>.\ai-balance-monitor.exe sync --provider &lt;id&gt; --balance 1200</div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 5: AGENT GUIDE */}
          {tab === "guide" && <AgentGuideView lang={lang} />}
        </div>
      </main>

      {modalOpen && (
        <ProviderModal
          schemas={schemas}
          editing={editingProvider}
          defaultProxyUrl={settings.default_proxy_url}
          lang={lang}
          onClose={() => setModalOpen(false)}
          onSaved={(updated) => {
            setBundle(updated);
            setModalOpen(false);
            loadAnalyticsAndLedger();
            showToast("✓");
          }}
        />
      )}

      {manualProvider && (
        <ManualEntryModal
          provider={manualProvider}
          lang={lang}
          onClose={() => setManualProvider(null)}
          onSaved={(updated) => {
            setBundle(updated);
            setManualProvider(null);
            loadAnalyticsAndLedger();
            showToast("✓");
          }}
        />
      )}
    </div>
  );
};
