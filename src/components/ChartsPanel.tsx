import React, { useEffect, useRef } from "react";
import * as echarts from "echarts";
import { getI18n, type Lang } from "../i18n";
import type { AnalyticsResult } from "../types";
import { Segmented } from "../ui/Form";

const AMBER = "#f5a524";
const GREEN_BAR = "rgba(74, 194, 107, 0.42)";
const PIE_COLORS = ["#f5a524", "#d9881c", "#9a7438", "#71717a", "#52525b", "#a1a1aa"];

const tooltipStyle = {
  backgroundColor: "#1d1d22",
  borderColor: "rgba(255, 255, 255, 0.12)",
  borderWidth: 1,
  textStyle: { color: "#ededef", fontSize: 12 },
  padding: [8, 12],
};

function attachResize(el: HTMLElement, chart: echarts.ECharts) {
  const ro = new ResizeObserver(() => chart.resize());
  ro.observe(el);
  return () => ro.disconnect();
}

/** 总览页单张极简消耗折线图 */
export const OverviewTrendChart: React.FC<{
  analytics: AnalyticsResult | null;
  lang: Lang;
  granularity: "day" | "week" | "month";
  onGranularityChange: (g: "day" | "week" | "month") => void;
}> = ({ analytics, lang, granularity, onGranularityChange }) => {
  const t = getI18n(lang);
  const elRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = elRef.current;
    if (!el) return;
    const chart = echarts.init(el);
    const series = analytics?.series ?? [];
    const labels = series.map((s) => s.bucket.replace(/^\d{4}-/, ""));
    const spendVals = series.map((s) => Number(s.spend_cny.toFixed(2)));

    chart.setOption({
      backgroundColor: "transparent",
      animationDuration: 360,
      tooltip: {
        ...tooltipStyle,
        trigger: "axis",
        axisPointer: { lineStyle: { color: "rgba(245, 165, 36, 0.35)", width: 1 } },
        valueFormatter: (v: unknown) => `¥${Number(v ?? 0).toFixed(2)}`,
      },
      grid: { left: 46, right: 14, top: 14, bottom: 24 },
      xAxis: {
        type: "category",
        boundaryGap: false,
        data: labels,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: "#6b6b74", fontSize: 11, margin: 10 },
      },
      yAxis: {
        type: "value",
        splitNumber: 3,
        splitLine: { lineStyle: { color: "rgba(255,255,255,0.05)" } },
        axisLabel: { color: "#6b6b74", fontSize: 11, formatter: "¥{value}" },
      },
      series: [
        {
          name: t.chartSpendSeries,
          type: "line",
          smooth: false,
          showSymbol: spendVals.length <= 12,
          symbolSize: 5,
          data: spendVals,
          itemStyle: { color: AMBER },
          lineStyle: { width: 2, color: AMBER },
          areaStyle: {
            color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
              { offset: 0, color: "rgba(245, 165, 36, 0.26)" },
              { offset: 1, color: "rgba(245, 165, 36, 0)" },
            ]),
          },
        },
      ],
    });

    const detach = attachResize(el, chart);
    return () => {
      detach();
      chart.dispose();
    };
  }, [analytics, t.chartSpendSeries]);

  return (
    <div className="rounded-xl bg-surface border border-line px-4 pt-3.5 pb-2.5 flex flex-col">
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-baseline gap-3">
          <h2 className="text-sm font-semibold text-fg">{t.chartTrendTitle}</h2>
          {analytics && (
            <span className="text-xs text-fg-3 num">
              {t.chartSummary(analytics.total_spend_cny, analytics.total_topup_cny)}
            </span>
          )}
        </div>
        <Segmented
          value={granularity}
          onChange={onGranularityChange}
          options={[
            { value: "day", label: t.segDay },
            { value: "week", label: t.segWeek },
            { value: "month", label: t.segMonth },
          ]}
        />
      </div>
      <div ref={elRef} className="h-[175px] w-full" />
    </div>
  );
};

interface Props {
  analytics: AnalyticsResult | null;
  lang: Lang;
}

/** 账单页图表：消耗/充值双系列 + 按站点占比环形图 */
export const ChartsPanel: React.FC<Props> = ({ analytics, lang }) => {
  const t = getI18n(lang);
  const lineRef = useRef<HTMLDivElement>(null);
  const pieRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = lineRef.current;
    if (!el) return;
    const chart = echarts.init(el);
    const seriesData = analytics?.series ?? [];
    const labels = seriesData.map((s) => s.bucket.replace(/^\d{4}-/, ""));
    const spendVals = seriesData.map((s) => Number(s.spend_cny.toFixed(2)));
    const topupVals = seriesData.map((s) => Number(s.topup_cny.toFixed(2)));

    chart.setOption({
      backgroundColor: "transparent",
      animationDuration: 360,
      tooltip: {
        ...tooltipStyle,
        trigger: "axis",
        valueFormatter: (v: unknown) => `¥${Number(v ?? 0).toFixed(2)}`,
      },
      legend: {
        data: [t.chartSpendSeries, t.chartTopupSeries],
        textStyle: { color: "#a1a1aa", fontSize: 11 },
        top: 0,
        right: 4,
        itemWidth: 10,
        itemHeight: 8,
      },
      grid: { left: 46, right: 14, top: 30, bottom: 24 },
      xAxis: {
        type: "category",
        data: labels,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: "#6b6b74", fontSize: 11 },
      },
      yAxis: {
        type: "value",
        splitNumber: 3,
        splitLine: { lineStyle: { color: "rgba(255,255,255,0.05)" } },
        axisLabel: { color: "#6b6b74", fontSize: 11, formatter: "¥{value}" },
      },
      series: [
        {
          name: t.chartSpendSeries,
          type: "line",
          smooth: false,
          symbolSize: 5,
          data: spendVals,
          itemStyle: { color: AMBER },
          lineStyle: { width: 2, color: AMBER },
          areaStyle: {
            color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
              { offset: 0, color: "rgba(245, 165, 36, 0.24)" },
              { offset: 1, color: "rgba(245, 165, 36, 0)" },
            ]),
          },
        },
        {
          name: t.chartTopupSeries,
          type: "bar",
          barMaxWidth: 14,
          data: topupVals,
          itemStyle: {
            color: GREEN_BAR,
            borderRadius: [3, 3, 0, 0],
          },
        },
      ],
    });

    const detach = attachResize(el, chart);
    return () => {
      detach();
      chart.dispose();
    };
  }, [analytics, t.chartSpendSeries, t.chartTopupSeries]);

  useEffect(() => {
    const el = pieRef.current;
    if (!el) return;
    const chart = echarts.init(el);
    const shares = (analytics?.shares ?? []).filter((s) => s.spend_cny > 0);
    const data =
      shares.length > 0
        ? shares.map((s) => ({ name: s.provider_name, value: Number(s.spend_cny.toFixed(2)) }))
        : [{ name: t.chartNoSpend, value: 0 }];

    chart.setOption({
      backgroundColor: "transparent",
      animationDuration: 360,
      tooltip: {
        ...tooltipStyle,
        trigger: "item",
        formatter: "{b}: ¥{c} ({d}%)",
      },
      color: PIE_COLORS,
      series: [
        {
          type: "pie",
          radius: ["56%", "80%"],
          center: ["50%", "50%"],
          itemStyle: {
            borderRadius: 4,
            borderColor: "#151518",
            borderWidth: 2,
          },
          label: { show: false },
          labelLine: { show: false },
          data,
        },
      ],
    });

    const detach = attachResize(el, chart);
    return () => {
      detach();
      chart.dispose();
    };
  }, [analytics, t.chartNoSpend]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-3.5">
      <div className="lg:col-span-2 rounded-xl bg-surface border border-line p-4">
        <div className="flex items-center justify-between mb-2">
          <h3 className="text-sm font-semibold text-fg">{t.chartLedgerTrendTitle}</h3>
          <span className="text-xs text-fg-3 num">
            {t.chartSummary(analytics?.total_spend_cny ?? 0, analytics?.total_topup_cny ?? 0)}
          </span>
        </div>
        <div ref={lineRef} className="h-52 w-full" />
      </div>

      <div className="rounded-xl bg-surface border border-line p-4 flex flex-col">
        <h3 className="text-sm font-semibold text-fg mb-2">{t.chartPieTitle}</h3>
        <div className="flex-1 flex items-center gap-3 min-h-[192px]">
          <div ref={pieRef} className="w-36 h-36 shrink-0" />
          <div className="flex-1 min-w-0 space-y-2 text-xs">
            {(analytics?.shares ?? []).filter((s) => s.spend_cny > 0).length === 0 ? (
              <div className="text-fg-3">{t.chartNoSpend}</div>
            ) : (
              (() => {
                const list = (analytics?.shares ?? []).filter((s) => s.spend_cny > 0);
                const sum = list.reduce((acc, s) => acc + s.spend_cny, 0) || 1;
                return list.slice(0, 6).map((s, idx) => (
                  <div key={s.provider_id} className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <i
                        className="w-2 h-2 rounded-[2px] shrink-0"
                        style={{ background: PIE_COLORS[idx % PIE_COLORS.length] }}
                      />
                      <span className="text-fg-2 truncate">{s.provider_name}</span>
                    </div>
                    <span className="num text-fg-3 shrink-0">
                      {Math.round((s.spend_cny / sum) * 100)}%
                    </span>
                  </div>
                ));
              })()
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
