import React from "react";
import { Edit3, Plus, RefreshCw, SlidersHorizontal, Trash2 } from "lucide-react";
import { getI18n, type Lang } from "../i18n";
import type { ProviderView } from "../types";
import { Button, IconButton } from "../ui/Button";
import { cn } from "../ui/cn";
import { algoTag, primaryAmount, subline } from "./site/display";
import { FuelCells } from "./site/FuelCells";
import { computeGauge } from "./site/gauge";
import { SiteBadge } from "./site/SiteBadge";

interface Props {
  providers: ProviderView[];
  lang: Lang;
  refreshingId: string | null;
  onSelect: (p: ProviderView) => void;
  onAdd: () => void;
  onEdit: (p: ProviderView) => void;
  onManual: (p: ProviderView) => void;
  onRefreshOne: (p: ProviderView) => void;
  onDelete: (p: ProviderView) => void;
}

export const ProvidersTab: React.FC<Props> = ({
  providers,
  lang,
  refreshingId,
  onSelect,
  onAdd,
  onEdit,
  onManual,
  onRefreshOne,
  onDelete,
}) => {
  const t = getI18n(lang);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-4">
        <p className="text-xs text-fg-3">{t.providersHint}</p>
        <Button variant="primary" size="sm" icon={<Plus />} onClick={onAdd}>
          {t.addNewProvider}
        </Button>
      </div>

      {providers.length === 0 ? (
        <div className="rounded-xl border border-dashed border-line-2 bg-surface/60 py-14 px-6 text-center space-y-3">
          <div className="text-sm font-medium text-fg">{t.emptySitesTitle}</div>
          <p className="text-xs text-fg-3 max-w-md mx-auto leading-relaxed">{t.emptySitesDesc}</p>
        </div>
      ) : (
        <div className="rounded-xl bg-surface border border-line overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-line text-xs text-fg-3 bg-surface-2/60">
                  <th className="py-2.5 px-4 font-medium">{t.colSite}</th>
                  <th className="py-2.5 px-3 font-medium">{t.colBalance}</th>
                  <th className="py-2.5 px-3 font-medium">{t.colTemplate}</th>
                  <th className="py-2.5 px-3 font-medium">{t.colProxy}</th>
                  <th className="py-2.5 px-3 font-medium">{t.colStatus}</th>
                  <th className="py-2.5 px-4 font-medium text-right">{t.colAction}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line text-sm">
                {providers.map((p) => {
                  const g = computeGauge(p);
                  const a = primaryAmount(p, false, lang);
                  const sub = subline(p, false, t, lang);
                  const st = p.latest?.status;
                  const statusLabel = !p.enabled
                    ? t.disabledBadge
                    : st === "warning"
                      ? t.statusWarn
                      : st === "error"
                        ? t.statusErr
                        : st === "unconfigured"
                          ? t.statusUnconf
                          : st === "manual"
                            ? t.statusManual
                            : t.statusOk;
                  const proxyLabel =
                    p.proxy_mode === "direct"
                      ? t.direct
                      : p.proxy_mode === "system"
                        ? t.systemProxy
                        : p.proxy_url || t.customProxy;

                  return (
                    <tr
                      key={p.id}
                      onClick={() => onSelect(p)}
                      className={cn(
                        "hover:bg-white/[0.03] transition-colors cursor-pointer",
                        !p.enabled && "opacity-55"
                      )}
                    >
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3 min-w-[160px]">
                          <SiteBadge providerId={p.id} name={p.name} size={32} dim={g.broken} alert={g.broken} />
                          <div className="min-w-0">
                            <div className="font-medium text-fg truncate flex items-center gap-1.5">
                              <span>{p.name}</span>
                              <span className="text-2xs text-fg-3 border border-line-2 rounded px-1 py-px font-normal">
                                {algoTag(p, t)}
                              </span>
                            </div>
                            <div
                              className={cn(
                                "text-xs truncate max-w-[200px]",
                                sub.tone === "red" ? "text-danger" : "text-fg-3"
                              )}
                            >
                              {sub.text}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="w-[108px] space-y-1.5">
                          <div
                            className={cn(
                              "num font-semibold leading-none",
                              g.low ? "text-danger" : a.empty ? "text-fg-3 font-normal" : "text-fg"
                            )}
                          >
                            {a.symbol}
                            {a.value}
                            {a.unit && <span className="text-2xs font-normal text-fg-2 ml-0.5">{a.unit}</span>}
                          </div>
                          <FuelCells gauge={g} width="full" height={4} gap={2} />
                        </div>
                      </td>

                      <td className="py-3 px-3 max-w-[240px]">
                        <div className="num text-xs text-fg-2 truncate">{p.adapter_type}</div>
                        <div className="num text-2xs text-fg-3 truncate">{p.base_url || "—"}</div>
                      </td>

                      <td className="py-3 px-3 text-xs text-fg-2 whitespace-nowrap max-w-[140px] truncate">
                        {proxyLabel}
                      </td>

                      <td className="py-3 px-3 whitespace-nowrap">
                        <span
                          className={cn(
                            "inline-flex items-center gap-1.5 text-xs",
                            g.low || st === "error" || st === "unconfigured"
                              ? "text-danger"
                              : !p.enabled
                                ? "text-fg-3"
                                : "text-fg-2"
                          )}
                        >
                          <i
                            className={cn(
                              "w-1.5 h-1.5 rounded-full",
                              g.low || st === "error" || st === "unconfigured"
                                ? "bg-danger"
                                : !p.enabled
                                  ? "bg-fg-3"
                                  : "bg-amber"
                            )}
                          />
                          {statusLabel}
                        </span>
                      </td>

                      <td
                        className="py-3 px-4 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1">
                          <IconButton
                            size="sm"
                            label={t.refresh}
                            disabled={refreshingId === p.id}
                            onClick={() => onRefreshOne(p)}
                          >
                            <RefreshCw className={cn(refreshingId === p.id && "animate-spin text-amber")} />
                          </IconButton>
                          <IconButton size="sm" label={t.logEntry} onClick={() => onManual(p)}>
                            <Edit3 />
                          </IconButton>
                          <IconButton size="sm" label={t.editConfig} onClick={() => onEdit(p)}>
                            <SlidersHorizontal />
                          </IconButton>
                          <IconButton
                            size="sm"
                            label={t.deleteBtn}
                            className="hover:!text-danger hover:!bg-danger-dim"
                            onClick={() => onDelete(p)}
                          >
                            <Trash2 />
                          </IconButton>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
