import React from "react";
import { Plus } from "lucide-react";
import { formatMoney } from "../api";
import { getI18n, type Lang } from "../i18n";
import type { AnalyticsResult, ProviderView, SummaryStats } from "../types";
import { Button } from "../ui/Button";
import { cn } from "../ui/cn";
import { OverviewTrendChart } from "./ChartsPanel";
import { algoTag, primaryAmount, subline } from "./site/display";
import { FuelCells } from "./site/FuelCells";
import { computeGauge } from "./site/gauge";
import { SiteBadge } from "./site/SiteBadge";

interface Props {
  summary: SummaryStats;
  providers: ProviderView[];
  analytics: AnalyticsResult | null;
  granularity: "day" | "week" | "month";
  onGranularityChange: (g: "day" | "week" | "month") => void;
  lang: Lang;
  onSelectProvider: (p: ProviderView) => void;
  onAddProvider: () => void;
}

export const OverviewTab: React.FC<Props> = ({
  summary,
  providers,
  analytics,
  granularity,
  onGranularityChange,
  lang,
  onSelectProvider,
  onAddProvider,
}) => {
  const t = getI18n(lang);

  // 基于真实已过天数计算的均值与预计天数（无消耗时不编造）
  const now = new Date();
  const weekday = now.getDay() === 0 ? 7 : now.getDay();
  const weekDaily = summary.week_spend_cny > 0 ? summary.week_spend_cny / weekday : null;
  const dayOfMonth = Math.max(1, now.getDate());
  const monthDaily = summary.month_spend_cny > 0 ? summary.month_spend_cny / dayOfMonth : null;
  const estDays =
    monthDaily && monthDaily > 0.01 && summary.total_cny > 0
      ? Math.round(summary.total_cny / monthDaily)
      : null;

  return (
    <div className="space-y-5">
      {/* 顶部四格一体 KPI 栏 */}
      <div className="grid grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1fr] rounded-xl border border-line bg-surface divide-y lg:divide-y-0 lg:divide-x divide-line overflow-hidden">
        <div className="px-4 py-3.5">
          <div className="text-xs text-fg-3">{t.totalAssetsCny}</div>
          <div className="num text-[28px] font-semibold leading-tight text-fg mt-1">
            <span className="text-base text-fg-2 mr-0.5">¥</span>
            {formatMoney(summary.total_cny)}
          </div>
          <div className="text-xs text-fg-3 mt-1">
            {t.summaryMeta(summary.active_count, summary.warning_count, summary.error_count)}
          </div>
        </div>

        <div className="px-4 py-3.5">
          <div className="text-xs text-fg-3">{t.todaySpend}</div>
          <div className="num text-[21px] font-semibold leading-tight text-fg mt-1.5">
            <span className="text-sm text-fg-2 mr-0.5">¥</span>
            {formatMoney(summary.today_spend_cny)}
          </div>
          <div className="text-xs text-fg-3 mt-1">{t.autoDiffHint}</div>
        </div>

        <div className="px-4 py-3.5">
          <div className="text-xs text-fg-3">{t.weekSpend}</div>
          <div className="num text-[21px] font-semibold leading-tight text-fg mt-1.5">
            <span className="text-sm text-fg-2 mr-0.5">¥</span>
            {formatMoney(summary.week_spend_cny)}
          </div>
          <div className="text-xs text-fg-3 mt-1 num">
            {weekDaily !== null ? t.dailyAvgHint(formatMoney(weekDaily)) : t.weekHint}
          </div>
        </div>

        <div className="px-4 py-3.5">
          <div className="text-xs text-fg-3">{t.monthSpend}</div>
          <div className="num text-[21px] font-semibold leading-tight text-fg mt-1.5">
            <span className="text-sm text-fg-2 mr-0.5">¥</span>
            {formatMoney(summary.month_spend_cny)}
          </div>
          <div className="text-xs text-fg-3 mt-1">
            {estDays !== null ? t.estDaysHint(estDays) : t.monthHint}
          </div>
        </div>
      </div>

      {/* 站点停靠墙 */}
      <section>
        <div className="flex items-baseline justify-between mb-2.5">
          <h2 className="text-sm font-semibold text-fg">{t.navProviders}</h2>
          {providers.length > 0 && <span className="text-xs text-fg-3">{t.clickTileHint}</span>}
        </div>

        {providers.length === 0 ? (
          <div className="rounded-xl border border-dashed border-line-2 bg-surface/60 py-12 px-6 text-center space-y-3">
            <div className="text-sm font-medium text-fg">{t.emptySitesTitle}</div>
            <p className="text-xs text-fg-3 max-w-md mx-auto leading-relaxed">{t.emptySitesDesc}</p>
            <div className="pt-1">
              <Button variant="primary" icon={<Plus />} onClick={onAddProvider}>
                {t.addNewProvider}
              </Button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-6 gap-2.5">
            {providers.map((p) => {
              const g = computeGauge(p);
              const amt = primaryAmount(p, false, lang);
              const sub = subline(p, false, t, lang);
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onSelectProvider(p)}
                  className={cn(
                    "text-left rounded-xl bg-surface border p-3.5 flex flex-col justify-between gap-3 transition-colors",
                    "hover:bg-surface-2 hover:border-line-2",
                    !p.enabled
                      ? "opacity-55 border-line"
                      : g.low
                        ? "border-danger/35 hover:border-danger/55"
                        : "border-line"
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <SiteBadge providerId={p.id} name={p.name} size={40} dim={g.broken} alert={g.broken} />
                    <span className="text-2xs text-fg-3 border border-line-2 rounded-[5px] px-1.5 py-0.5 leading-tight shrink-0">
                      {algoTag(p, t)}
                    </span>
                  </div>

                  <div className="min-w-0">
                    <div className="text-sm font-medium text-fg truncate">{p.name}</div>
                    {amt.empty ? (
                      <div className="text-[15px] font-medium text-fg-3 mt-1 py-0.5 leading-tight">
                        {t.noData}
                      </div>
                    ) : (
                      <div
                        className={cn(
                          "num text-[20px] font-semibold leading-tight mt-0.5 truncate",
                          g.low ? "text-danger" : "text-fg"
                        )}
                      >
                        {amt.symbol && (
                          <span
                            className={cn(
                              "text-sm mr-0.5",
                              g.low ? "text-danger/70" : "text-fg-2"
                            )}
                          >
                            {amt.symbol}
                          </span>
                        )}
                        {amt.value}
                        {amt.unit && (
                          <span className="text-xs font-normal text-fg-2 ml-1">{amt.unit}</span>
                        )}
                      </div>
                    )}
                    <div
                      title={sub.text}
                      className={cn(
                        "text-xs mt-1",
                        sub.tone === "red" ? "text-danger line-clamp-2 break-words leading-snug" : "text-fg-3 truncate"
                      )}
                    >
                      {sub.text}
                    </div>
                  </div>

                  <FuelCells gauge={g} width="full" height={5} gap={3} />
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* 单张干净的消耗趋势图 */}
      <OverviewTrendChart
        analytics={analytics}
        lang={lang}
        granularity={granularity}
        onGranularityChange={onGranularityChange}
      />
    </div>
  );
};
