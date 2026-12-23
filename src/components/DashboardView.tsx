import React, { useCallback, useEffect, useState } from "react";
import { save } from "@tauri-apps/plugin-dialog";
import {
  Bot,
  Languages,
  LayoutGrid,
  List,
  Monitor,
  Server,
  Settings,
} from "lucide-react";
import { api, formatShortTime } from "../api";
import { getI18n, normalizeLang } from "../i18n";
import { isTauri, listen } from "../tauriEnv";
import type {
  AdapterSchema,
  AnalyticsResult,
  DashboardBundle,
  LedgerEntry,
  ProviderView,
} from "../types";
import { IconButton } from "../ui/Button";
import { cn } from "../ui/cn";
import { ConfirmProvider, useConfirm } from "../ui/Dialog";
import { ToastProvider, useToast } from "../ui/Toast";
import { AgentGuideView } from "./AgentGuideView";
import { LedgerTab } from "./LedgerTab";
import { ManualEntryModal } from "./ManualEntryModal";
import { OverviewTab } from "./OverviewTab";
import { ProviderDetailDrawer } from "./ProviderDetailDrawer";
import { ProviderModal } from "./ProviderModal";
import { ProvidersTab } from "./ProvidersTab";
import { SettingsTab } from "./SettingsTab";
import { TitleBar } from "./TitleBar";

type TabKey = "overview" | "ledger" | "providers" | "settings" | "guide";

function initialTabFromUrl(): TabKey {
  const p = new URLSearchParams(window.location.search).get("tab");
  if (p && ["overview", "ledger", "providers", "settings", "guide"].includes(p)) {
    return p as TabKey;
  }
  return "overview";
}

const DashboardInner: React.FC = () => {
  const toast = useToast();
  const confirm = useConfirm();

  const [tab, setTab] = useState<TabKey>(initialTabFromUrl);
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
  const [refreshingId, setRefreshingId] = useState<string | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingProvider, setEditingProvider] = useState<ProviderView | null>(null);
  const [manualProvider, setManualProvider] = useState<ProviderView | null>(null);
  const [exePath, setExePath] = useState<string>("ai-balance-monitor.exe");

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
      const next = ev.payload as TabKey;
      if (["overview", "ledger", "providers", "settings", "guide"].includes(next)) {
        setTab(next);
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

  // 开发态 URL 快捷参数（用于逐页截图验收抽屉与配置表单）
  useEffect(() => {
    if (!bundle || isTauri) return;
    const qs = new URLSearchParams(window.location.search);
    const openDetail = qs.get("detail");
    if (openDetail) setDetailId(openDetail);
    const openEdit = qs.get("edit");
    if (openEdit === "new") {
      setEditingProvider(null);
      setModalOpen(true);
    } else if (openEdit) {
      const found = bundle.providers.find((p) => p.id === openEdit) ?? null;
      if (found) {
        setEditingProvider(found);
        setModalOpen(true);
      }
    }
  }, [bundle !== null]);

  if (!bundle) {
    return (
      <div className="h-full w-full bg-bg flex items-center justify-center text-xs text-fg-3">
        …
      </div>
    );
  }

  const { summary, providers, settings } = bundle;
  const lang = normalizeLang(settings.language);
  const t = getI18n(lang);
  const detailProvider = detailId ? providers.find((p) => p.id === detailId) ?? null : null;

  const navItems: { key: TabKey; label: string; icon: React.ReactNode; badge?: number }[] = [
    { key: "overview", label: t.navOverview, icon: <LayoutGrid className="w-4 h-4" /> },
    { key: "ledger", label: t.navLedger, icon: <List className="w-4 h-4" /> },
    {
      key: "providers",
      label: t.navProviders,
      icon: <Server className="w-4 h-4" />,
      badge: providers.length,
    },
    { key: "settings", label: t.navSettings, icon: <Settings className="w-4 h-4" /> },
    { key: "guide", label: t.navGuide, icon: <Bot className="w-4 h-4" /> },
  ];

  const activeNav = navItems.find((n) => n.key === tab) ?? navItems[0];

  const handleRefreshAll = async () => {
    setRefreshing(true);
    try {
      const updated = await api.refreshAll();
      setBundle(updated);
      await loadAnalyticsAndLedger();
      toast(t.syncedAll);
    } catch (e) {
      toast(`${t.fetchFailed}: ${e}`, "error");
    } finally {
      setRefreshing(false);
    }
  };

  const handleRefreshOne = async (p: ProviderView) => {
    setRefreshingId(p.id);
    try {
      const updated = await api.refreshProvider(p.id);
      setBundle(updated);
      await loadAnalyticsAndLedger();
      toast(t.refreshedOne(p.name));
    } catch (e) {
      toast(`${p.name}: ${e}`, "error");
    } finally {
      setRefreshingId(null);
    }
  };

  const handleDeleteProvider = async (p: ProviderView) => {
    const ok = await confirm({
      title: t.confirmDeleteSiteTitle(p.name),
      message: t.confirmDeleteSiteDesc,
      confirmText: t.deleteBtn,
      cancelText: t.cancel,
      danger: true,
    });
    if (!ok) return;
    try {
      const updated = await api.deleteProvider(p.id);
      setBundle(updated);
      if (detailId === p.id) setDetailId(null);
      await loadAnalyticsAndLedger();
      toast(t.deleted(p.name));
    } catch (e) {
      toast(String(e), "error");
    }
  };

  const handleExport = async (format: "csv" | "xlsx") => {
    if (!isTauri) {
      toast(lang === "zh" ? "预览模式不执行本地导出" : "Export requires desktop app");
      return;
    }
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
      toast(
        lang === "en" ? `Exported ${count} rows to ${path}` : `已导出 ${count} 条账单到 ${path}`
      );
    } catch (e) {
      toast(String(e), "error");
    }
  };

  const openAddModal = () => {
    setEditingProvider(null);
    setModalOpen(true);
  };

  const openEditModal = (p: ProviderView) => {
    setDetailId(null);
    setEditingProvider(p);
    setModalOpen(true);
  };

  const toggleLanguage = async () => {
    await api.updateSettings({ language: lang === "zh" ? "en" : "zh" });
    await loadAll();
  };

  const initialModalSection = (() => {
    const s = new URLSearchParams(window.location.search).get("section");
    if (s && ["basic", "auth", "billing", "network", "icon"].includes(s)) {
      return s as "basic" | "auth" | "billing" | "network" | "icon";
    }
    return "basic";
  })();

  return (
    <div className="h-full w-full bg-bg text-fg flex flex-col select-text border border-white/[0.08] overflow-hidden">
      <TitleBar
        title={activeNav.label}
        lang={lang}
        refreshing={refreshing}
        onAddProvider={openAddModal}
        onRefreshAll={handleRefreshAll}
      />

      <div className="flex-1 min-h-0 flex">
        {/* 左侧导航栏 */}
        <aside className="w-[208px] shrink-0 border-r border-line bg-bg px-2 py-2.5 flex flex-col select-none">
          <nav className="space-y-0.5">
            {navItems.map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key)}
                className={cn(
                  "w-full flex items-center gap-2.5 px-2.5 py-[7px] rounded-md text-sm transition-colors",
                  tab === item.key
                    ? "bg-surface-3 text-fg [&_svg]:text-amber"
                    : "text-fg-2 hover:bg-white/[0.04] hover:text-fg"
                )}
              >
                {item.icon}
                <span className="truncate">{item.label}</span>
                {item.badge !== undefined && (
                  <span className="ml-auto text-2xs text-fg-3 num">{item.badge}</span>
                )}
              </button>
            ))}
          </nav>

          {/* 底部汇率、同步时间与极简快捷按钮 */}
          <div className="mt-auto px-2.5 pt-3 border-t border-line space-y-2 text-xs text-fg-3">
            <div className="flex items-center justify-between">
              <span>{t.fxLabel}</span>
              <span className="num text-fg-2">{summary.usd_cny_rate.toFixed(3)}</span>
            </div>
            <div className="flex items-center justify-between">
              <span>{t.lastSync}</span>
              <span className="num text-fg-2">
                {formatShortTime(summary.last_sync_at, t.notSyncedYet)}
              </span>
            </div>
            <div className="pt-1 flex items-center justify-between">
              <IconButton
                size="sm"
                label={t.toggleWidget}
                onClick={() => api.toggleWidgetVisibility()}
              >
                <Monitor />
              </IconButton>
              <IconButton
                size="sm"
                label={lang === "zh" ? "Switch to English" : "切换为简体中文"}
                onClick={toggleLanguage}
              >
                <Languages />
              </IconButton>
            </div>
          </div>
        </aside>

        {/* 主内容区 */}
        <main className="flex-1 min-w-0 overflow-y-auto px-7 py-6">
          {tab === "overview" && (
            <OverviewTab
              summary={summary}
              providers={providers}
              analytics={analytics}
              granularity={granularity}
              onGranularityChange={setGranularity}
              lang={lang}
              onSelectProvider={(p) => setDetailId(p.id)}
              onAddProvider={openAddModal}
            />
          )}

          {tab === "ledger" && (
            <LedgerTab
              analytics={analytics}
              ledger={ledger}
              providers={providers}
              granularity={granularity}
              days={days}
              filterProvider={filterProvider}
              filterType={filterType}
              searchKw={searchKw}
              lang={lang}
              onGranularityChange={setGranularity}
              onDaysChange={setDays}
              onFilterProviderChange={setFilterProvider}
              onFilterTypeChange={setFilterType}
              onSearchChange={setSearchKw}
              onExport={handleExport}
              onChanged={loadAnalyticsAndLedger}
            />
          )}

          {tab === "providers" && (
            <ProvidersTab
              providers={providers}
              lang={lang}
              refreshingId={refreshingId}
              onSelect={(p) => setDetailId(p.id)}
              onAdd={openAddModal}
              onEdit={openEditModal}
              onManual={setManualProvider}
              onRefreshOne={handleRefreshOne}
              onDelete={handleDeleteProvider}
            />
          )}

          {tab === "settings" && (
            <SettingsTab
              settings={settings}
              providers={providers}
              exePath={exePath}
              lang={lang}
              onReload={loadAll}
            />
          )}

          {tab === "guide" && <AgentGuideView lang={lang} />}
        </main>
      </div>

      {/* 站点详情抽屉 */}
      <ProviderDetailDrawer
        provider={detailProvider}
        lang={lang}
        refreshing={refreshingId === detailProvider?.id}
        onClose={() => setDetailId(null)}
        onRefresh={handleRefreshOne}
        onManual={(p) => {
          setDetailId(null);
          setManualProvider(p);
        }}
        onEdit={openEditModal}
        onDelete={handleDeleteProvider}
      />

      {/* 新增 / 编辑站点抽屉 */}
      {modalOpen && (
        <ProviderModal
          schemas={schemas}
          editing={editingProvider}
          existingIds={providers.map((p) => p.id)}
          defaultProxyUrl={settings.default_proxy_url}
          lang={lang}
          initialSection={initialModalSection}
          onClose={() => setModalOpen(false)}
          onSaved={(updated) => {
            setBundle(updated);
            setModalOpen(false);
            loadAnalyticsAndLedger();
            toast(t.updated);
          }}
        />
      )}

      {/* 手动记账弹窗 */}
      {manualProvider && (
        <ManualEntryModal
          provider={manualProvider}
          lang={lang}
          onClose={() => setManualProvider(null)}
          onSaved={(updated) => {
            setBundle(updated);
            setManualProvider(null);
            loadAnalyticsAndLedger();
            toast(t.updated);
          }}
        />
      )}
    </div>
  );
};

export const DashboardView: React.FC = () => (
  <ToastProvider>
    <ConfirmProvider>
      <DashboardInner />
    </ConfirmProvider>
  </ToastProvider>
);
