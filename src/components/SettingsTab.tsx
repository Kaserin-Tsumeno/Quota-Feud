import React, { useState } from "react";
import {
  Bell,
  Copy,
  Database,
  Globe,
  Monitor,
  RefreshCw,
  Sliders,
  Terminal,
} from "lucide-react";
import { api } from "../api";
import { getI18n, type Lang } from "../i18n";
import type { AppSettings, ProviderView } from "../types";
import { Button } from "../ui/Button";
import { cn } from "../ui/cn";
import { Input, Select, SettingRow, Slider, Switch } from "../ui/Form";
import { useToast } from "../ui/Toast";

type GroupKey = "general" | "widget" | "network" | "notify" | "data" | "agent";

interface Props {
  settings: AppSettings;
  providers: ProviderView[];
  exePath: string;
  lang: Lang;
  onReload: () => Promise<void>;
}

export const SettingsTab: React.FC<Props> = ({
  settings,
  providers,
  exePath,
  lang,
  onReload,
}) => {
  const t = getI18n(lang);
  const toast = useToast();
  const [group, setGroup] = useState<GroupKey>("general");
  const [opacityDraft, setOpacityDraft] = useState(settings.widget_opacity);
  const [fxBusy, setFxBusy] = useState(false);

  const patch = async (p: Partial<AppSettings>, silent = false) => {
    try {
      await api.updateSettings(p);
      await onReload();
      if (!silent) toast(t.updated);
    } catch (e) {
      toast(String(e), "error");
    }
  };

  const groups: { key: GroupKey; label: string; icon: React.ReactNode }[] = [
    { key: "general", label: t.setGroupGeneral, icon: <Sliders className="w-4 h-4" /> },
    { key: "widget", label: t.setGroupWidget, icon: <Monitor className="w-4 h-4" /> },
    { key: "network", label: t.setGroupNetwork, icon: <Globe className="w-4 h-4" /> },
    { key: "notify", label: t.setGroupNotify, icon: <Bell className="w-4 h-4" /> },
    { key: "data", label: t.setGroupData, icon: <Database className="w-4 h-4" /> },
    { key: "agent", label: t.setGroupAgent, icon: <Terminal className="w-4 h-4" /> },
  ];

  const mcpSnippet = JSON.stringify(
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

  return (
    <div className="grid grid-cols-1 md:grid-cols-[188px_1fr] gap-6 items-start">
      {/* 左侧分组导航 */}
      <nav className="space-y-0.5">
        {groups.map((g) => (
          <button
            key={g.key}
            type="button"
            onClick={() => setGroup(g.key)}
            className={cn(
              "w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-sm transition-colors",
              group === g.key
                ? "bg-surface-3 text-fg [&_svg]:text-amber"
                : "text-fg-2 hover:bg-white/[0.04] hover:text-fg"
            )}
          >
            {g.icon}
            <span className="truncate">{g.label}</span>
          </button>
        ))}
      </nav>

      {/* 右侧内容卡 */}
      <div className="rounded-xl bg-surface border border-line px-5 py-2 max-w-3xl">
        {group === "general" && (
          <>
            <SettingRow title={t.languageLabel} desc={t.languageDesc}>
              <Select
                className="w-48"
                value={lang}
                onChange={(v) => patch({ language: v })}
                options={[
                  { value: "zh", label: "简体中文（额坞充图）" },
                  { value: "en", label: "English (Quota Feud)" },
                ]}
              />
            </SettingRow>
            <SettingRow title={t.pollInterval} desc={t.pollIntervalDesc}>
              <Select
                className="w-36"
                value={String(settings.poll_interval_minutes)}
                onChange={(v) => patch({ poll_interval_minutes: Number(v) })}
                options={[1, 5, 15, 30, 60].map((m) => ({ value: String(m), label: t.everyMin(m) }))}
              />
            </SettingRow>
            <SettingRow title={t.pausePolling} desc={t.pausePollingDesc}>
              <Switch
                checked={settings.polling_paused}
                onChange={(v) => patch({ polling_paused: v }, true)}
              />
            </SettingRow>
            <SettingRow title={t.autostart} desc={t.autostartDesc}>
              <Switch checked={settings.autostart} onChange={(v) => patch({ autostart: v })} />
            </SettingRow>
          </>
        )}

        {group === "widget" && (
          <>
            <SettingRow title={t.toggleWidget}>
              <Button size="sm" variant="secondary" onClick={() => api.toggleWidgetVisibility()}>
                {t.toggleWidget}
              </Button>
            </SettingRow>
            <SettingRow title={t.alwaysOnTop} desc={t.alwaysOnTopDesc}>
              <Switch
                checked={settings.always_on_top}
                onChange={(v) => patch({ always_on_top: v }, true)}
              />
            </SettingRow>
            <SettingRow title={t.edgeSnap} desc={t.edgeSnapDesc}>
              <Switch checked={settings.edge_snap} onChange={(v) => patch({ edge_snap: v }, true)} />
            </SettingRow>
            <SettingRow title={t.edgeAutoHide} desc={t.edgeAutoHideDesc}>
              <Switch
                checked={settings.edge_auto_hide}
                onChange={(v) => patch({ edge_auto_hide: v }, true)}
              />
            </SettingRow>
            <SettingRow title={t.miniTarget} desc={t.miniTargetDesc}>
              <Select
                className="w-48"
                value={settings.mini_provider_id || "all"}
                onChange={(v) => patch({ mini_provider_id: v }, true)}
                options={[
                  { value: "all", label: t.allAssets },
                  ...providers
                    .filter((p) => p.enabled)
                    .map((p) => ({ value: p.id, label: `${t.onlyShowPrefix}${p.name}` })),
                ]}
              />
            </SettingRow>
            <SettingRow title={t.defaultUnit}>
              <Select
                className="w-48"
                value={settings.widget_display_unit || "cny"}
                onChange={(v) => patch({ widget_display_unit: v }, true)}
                options={[
                  { value: "cny", label: t.unitOptCny },
                  { value: "raw", label: t.unitOptRaw },
                ]}
              />
            </SettingRow>
            <SettingRow title={t.numberFormatLabel} desc={t.numberFormatDesc}>
              <Select
                className="w-48"
                value={settings.widget_number_format || "wan"}
                onChange={(v) => patch({ widget_number_format: v }, true)}
                options={[
                  { value: "wan", label: t.numFmtWan },
                  { value: "k", label: t.numFmtK },
                  { value: "full", label: t.numFmtFull },
                ]}
              />
            </SettingRow>
            <SettingRow
              title={t.opacityLabel}
              desc={<span className="num">{Math.round(opacityDraft * 100)}%</span>}
            >
              <Slider
                className="w-44"
                min={0.6}
                max={1}
                step={0.01}
                value={opacityDraft}
                onChange={setOpacityDraft}
                onCommit={(v) => patch({ widget_opacity: v }, true)}
              />
            </SettingRow>
          </>
        )}

        {group === "network" && (
          <>
            <SettingRow title={t.fxModeLabel}>
              <Select
                className="w-56"
                value={settings.fx_mode}
                onChange={(v) => patch({ fx_mode: v })}
                options={[
                  { value: "auto", label: t.fxAuto(settings.live_usd_cny) },
                  { value: "manual", label: t.fxManual },
                ]}
              />
            </SettingRow>
            <SettingRow title={t.manualFxVal}>
              <Input
                type="number"
                step="0.01"
                mono
                className="w-24 text-right"
                defaultValue={settings.manual_usd_cny}
                onBlur={(e) => patch({ manual_usd_cny: Number(e.target.value) || 7.25 })}
              />
              <Button
                size="md"
                variant="secondary"
                icon={<RefreshCw />}
                loading={fxBusy}
                onClick={async () => {
                  setFxBusy(true);
                  try {
                    await api.refreshFxRate();
                    await onReload();
                    toast("USD/CNY ✓");
                  } catch (e) {
                    toast(String(e), "error");
                  } finally {
                    setFxBusy(false);
                  }
                }}
              >
                {t.fetchLiveFx}
              </Button>
            </SettingRow>
            <SettingRow title={t.defaultProxy} desc={t.defaultProxyDesc}>
              <Input
                mono
                className="w-56"
                placeholder="http://127.0.0.1:7890"
                defaultValue={settings.default_proxy_url}
                onBlur={(e) => patch({ default_proxy_url: e.target.value })}
              />
            </SettingRow>
          </>
        )}

        {group === "notify" && (
          <>
            <SettingRow title={t.enableNotify} desc={t.enableNotifyDesc}>
              <Switch
                checked={settings.notifications_enabled}
                onChange={(v) => patch({ notifications_enabled: v }, true)}
              />
            </SettingRow>
            <SettingRow title={t.testNotify}>
              <Button
                size="sm"
                variant="secondary"
                icon={<Bell />}
                onClick={() =>
                  api
                    .sendTestNotification()
                    .then(() => toast("✓"))
                    .catch((e) => toast(String(e), "error"))
                }
              >
                {t.testNotify}
              </Button>
            </SettingRow>
          </>
        )}

        {group === "data" && (
          <>
            <SettingRow
              title={t.dbPathLabel}
              desc={<span className="num break-all">{settings.db_path}</span>}
            >
              <Button
                size="sm"
                variant="secondary"
                icon={<Copy />}
                onClick={async () => {
                  await navigator.clipboard.writeText(settings.db_path);
                  toast(t.copiedGuide);
                }}
              >
                {lang === "zh" ? "复制路径" : "Copy Path"}
              </Button>
            </SettingRow>
            <SettingRow title={t.privacyTitle} desc={t.securityBanner}>
              <Button
                size="sm"
                variant="secondary"
                icon={<Copy />}
                onClick={async () => {
                  const json = await api.exportProvidersTemplate();
                  await navigator.clipboard.writeText(json);
                  toast(t.copiedJson);
                }}
              >
                {t.copyTemplate}
              </Button>
            </SettingRow>
          </>
        )}

        {group === "agent" && (
          <div className="py-3.5 space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="text-sm font-medium text-fg">{t.mcpTitle}</div>
                <p className="text-xs text-fg-3 mt-1 leading-relaxed">{t.mcpDesc}</p>
              </div>
              <Button
                size="sm"
                variant="primary"
                icon={<Copy />}
                onClick={async () => {
                  await navigator.clipboard.writeText(mcpSnippet);
                  toast(t.copiedJson);
                }}
              >
                {t.copyMcpBtn}
              </Button>
            </div>

            <pre className="rounded-lg bg-bg border border-line p-3.5 text-xs num text-fg-2 overflow-x-auto select-text">
              {mcpSnippet}
            </pre>

            <div className="rounded-lg bg-bg border border-line p-3.5 space-y-1.5 text-xs num text-fg-3 select-text">
              <div className="font-sans text-xs font-medium text-fg-2 mb-1.5">{t.cliQuickTitle}</div>
              <div>.\ai-balance-monitor.exe query --summary</div>
              <div>.\ai-balance-monitor.exe query --providers</div>
              <div>.\ai-balance-monitor.exe query --ledger --days 7</div>
              <div>.\ai-balance-monitor.exe query --analytics --granularity day --days 30</div>
              <div>.\ai-balance-monitor.exe refresh</div>
              <div>.\ai-balance-monitor.exe sync --provider &lt;id&gt; --balance 1200</div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
