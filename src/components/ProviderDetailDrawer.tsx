import React from "react";
import { Edit3, RefreshCw, SlidersHorizontal, Trash2 } from "lucide-react";
import { formatCny, formatMoney, formatRaw } from "../api";
import { getI18n, type Lang } from "../i18n";
import type { ProviderNode, ProviderView } from "../types";
import { Button } from "../ui/Button";
import { cn } from "../ui/cn";
import { Drawer } from "../ui/Dialog";
import { algoTag, primaryAmount } from "./site/display";
import { FuelCells } from "./site/FuelCells";
import { computeGauge, gaugeUsesRaw, getGaugeFull } from "./site/gauge";
import { IconManager } from "./site/IconManager";
import { SiteBadge } from "./site/SiteBadge";

interface Props {
  provider: ProviderView | null;
  lang: Lang;
  refreshing: boolean;
  onClose: () => void;
  onRefresh: (p: ProviderView) => void;
  onManual: (p: ProviderView) => void;
  onEdit: (p: ProviderView) => void;
  onDelete: (p: ProviderView) => void;
}

export const ProviderDetailDrawer: React.FC<Props> = ({
  provider,
  lang,
  refreshing,
  onClose,
  onRefresh,
  onManual,
  onEdit,
  onDelete,
}) => {
  const t = getI18n(lang);
  if (!provider) return null;

  const p = provider;
  const g = computeGauge(p);
  const a = primaryAmount(p, false, lang);
  const full = getGaugeFull(p);
  const bd = p.latest?.breakdown || {};
  const configuredNodes: ProviderNode[] = Array.isArray(p.adapter_config?.nodes)
    ? (p.adapter_config.nodes as ProviderNode[]).filter((n) => n && n.url)
    : [];
  const totalNodeCount =
    configuredNodes.length > 0
      ? configuredNodes.length
      : (p.base_url ? 1 : 0) + (p.fallback_urls?.length ?? 0);

  const authSummary =
    p.adapter_type === "manual_external"
      ? t.manualModeHint
      : p.auth_mode === "env"
        ? !p.auth_env_var.trim()
          ? t.envEmptyHint
          : p.env_var_detected
            ? t.envReady(p.auth_env_var)
            : t.envMissing(p.auth_env_var)
        : p.auth_mode === "dpapi"
          ? p.has_saved_secret || p.has_extra_secrets
            ? t.dpapiReady
            : t.dpapiMissing
          : t.authNoneOpt;

  const proxySummary =
    p.proxy_mode === "direct"
      ? t.direct
      : p.proxy_mode === "system"
        ? t.systemProxy
        : p.proxy_url || t.customProxy;

  return (
    <Drawer
      open
      onOpenChange={(o) => !o && onClose()}
      width={460}
      title={
        <div className="flex items-center gap-2.5">
          <SiteBadge providerId={p.id} name={p.name} size={28} dim={g.broken} alert={g.broken} />
          <span className="truncate">{p.name}</span>
          <span className="text-2xs font-normal text-fg-3 border border-line-2 rounded px-1.5 py-0.5">
            {algoTag(p, t)}
          </span>
        </div>
      }
      description={p.base_url || p.adapter_type}
      footer={
        <>
          <Button
            variant="danger"
            size="sm"
            icon={<Trash2 />}
            onClick={() => onDelete(p)}
          >
            {t.deleteBtn}
          </Button>
          <div className="flex-1" />
          <Button
            variant="secondary"
            size="sm"
            icon={<RefreshCw />}
            loading={refreshing}
            onClick={() => onRefresh(p)}
          >
            {t.refresh}
          </Button>
          <Button variant="secondary" size="sm" icon={<Edit3 />} onClick={() => onManual(p)}>
            {t.logEntry}
          </Button>
          <Button variant="primary" size="sm" icon={<SlidersHorizontal />} onClick={() => onEdit(p)}>
            {t.editConfig}
          </Button>
        </>
      }
    >
      <div className="flex-1 overflow-y-auto p-5 space-y-5">
        {/* 余额与电量卡 */}
        <div className="rounded-xl bg-bg border border-line p-4 space-y-3">
          <div className="flex items-baseline justify-between gap-4">
            <div>
              <div className="text-xs text-fg-3">{t.detailBalance}</div>
              <div
                className={cn(
                  "num text-[28px] font-semibold leading-tight mt-1",
                  g.low ? "text-danger" : a.empty ? "text-fg-3" : "text-fg"
                )}
              >
                {a.symbol && <span className="text-base text-fg-2 mr-0.5">{a.symbol}</span>}
                {a.empty ? t.noData : a.value}
                {a.unit && <span className="text-sm font-normal text-fg-2 ml-1">{a.unit}</span>}
              </div>
            </div>
            <div className="text-right">
              <div className="text-xs text-fg-3">{t.detailTodaySpend}</div>
              <div className="num text-base font-medium text-fg mt-1">
                -¥{formatMoney(p.today_spend_cny)}
              </div>
            </div>
          </div>

          <FuelCells gauge={g} width="full" height={6} gap={3} />

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-fg-3 num">
            <span>{formatRaw(p.latest?.raw_balance, p.unit_name)}</span>
            {full !== null ? (
              <span>
                {lang === "zh" ? "满格" : "Full"}{" "}
                {gaugeUsesRaw(p) ? formatRaw(full, p.unit_name) : `¥${formatMoney(full)}`}
              </span>
            ) : p.cycle_info ? (
              <span>
                {p.cycle_info.days_remaining === 0
                  ? t.resetToday
                  : t.daysLaterReset(p.cycle_info.days_remaining)}
                {p.cycle_info.percent_remaining !== null &&
                  p.cycle_info.percent_remaining !== undefined &&
                  ` · ${t.remPct(Math.round(p.cycle_info.percent_remaining))}`}
              </span>
            ) : null}
          </div>
        </div>

        {/* 报错信息 */}
        {p.latest?.error_message && (
          <div className="rounded-xl bg-danger-dim border border-danger/30 px-3.5 py-2.5 text-xs text-danger leading-relaxed break-all">
            <div className="font-medium mb-0.5">{t.detailError}</div>
            {p.latest.error_message}
          </div>
        )}

        {/* 配置摘要 */}
        <div className="rounded-xl bg-bg border border-line divide-y divide-line text-xs">
          <InfoRow label={t.detailAuth} value={authSummary} />
          <InfoRow label={t.detailUrl} value={p.base_url || "—"} mono />
          {totalNodeCount > 1 && (
            <InfoRow
              label={t.detailNodes}
              value={
                configuredNodes.length > 0
                  ? configuredNodes
                      .filter((n) => n.enabled !== false)
                      .map((n) => {
                        const mode =
                          n.proxy_mode === "direct"
                            ? t.direct
                            : n.proxy_mode === "system"
                              ? t.systemProxy
                              : n.proxy_mode === "custom"
                                ? t.customProxy
                                : t.proxyInheritOpt;
                        return `${n.label ? `${n.label} · ` : ""}${n.url} [${mode}]`;
                      })
                      .join("\n")
                  : [p.base_url, ...p.fallback_urls].filter(Boolean).join("\n")
              }
              mono
            />
          )}
          <InfoRow label={t.detailProxy} value={proxySummary} mono={p.proxy_mode === "custom"} />
          <InfoRow
            label={t.detailConv}
            value={`${p.conversion_mode} (${p.conversion_factor}) · ${p.unit_name}`}
            mono
          />
          {bd.granted_balance !== undefined && (
            <InfoRow
              label={`${t.granted} / ${t.toppedUp}`}
              value={`${String(bd.granted_balance)} / ${String(bd.topped_up_balance)}`}
              mono
            />
          )}
          {bd.node !== undefined && <InfoRow label={t.hitNodeLabel} value={String(bd.node)} mono />}
          {p.alert_threshold_cny !== null && p.alert_threshold_cny !== undefined && (
            <InfoRow label={t.alertCnyLabel} value={formatCny(p.alert_threshold_cny)} mono />
          )}
        </div>

        {/* 图标管理 */}
        <div className="rounded-xl bg-bg border border-line p-4 space-y-3">
          <div className="text-xs font-medium text-fg-2">{t.iconTitle}</div>
          <IconManager providerId={p.id} name={p.name} lang={lang} compact />
        </div>
      </div>
    </Drawer>
  );
};

const InfoRow: React.FC<{ label: string; value: string; mono?: boolean }> = ({
  label,
  value,
  mono,
}) => (
  <div className="flex items-start justify-between gap-4 px-3.5 py-2.5">
    <span className="text-fg-3 shrink-0">{label}</span>
    <span className={cn("text-fg text-right break-all whitespace-pre-line", mono && "num")}>{value}</span>
  </div>
);
