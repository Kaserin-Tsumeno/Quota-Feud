import React, { useEffect, useRef } from "react";
import * as echarts from "echarts";
import { getI18n, type Lang } from "../i18n";
import type { AnalyticsResult } from "../types";

interface Props {
  analytics: AnalyticsResult | null;
  lang: Lang;
}

export const ChartsPanel: React.FC<Props> = ({ analytics, lang }) => {
  const t = getI18n(lang);
  const lineRef = useRef<HTMLDivElement>(null);
  const pieRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!lineRef.current) return;
    const chart = echarts.init(lineRef.current);
    const seriesData = analytics?.series ?? [];
    const labels = seriesData.map((s) => s.bucket.replace(/^\d{4}-/, ""));
    const spendVals = seriesData.map((s) => s.spend_cny);
    const topupVals = seriesData.map((s) => s.topup_cny);

    chart.setOption({
      backgroundColor: "transparent",
      tooltip: {
        trigger: "axis",
        backgroundColor: "rgba(15, 23, 42, 0.94)",
        borderColor: "rgba(148, 163, 184, 0.25)",
        textStyle: { color: "#e2e8f0", fontSize: 12 },
      },
      legend: {
        data: [t.chartSpendSeries, t.chartTopupSeries],
        textStyle: { color: "#94a3b8", fontSize: 11 },
        top: 0,
        right: 8,
      },
      grid: { left: 44, right: 16, top: 32, bottom: 26 },
      xAxis: {
        type: "category",
        data: labels,
        axisLine: { lineStyle: { color: "rgba(148,163,184,0.2)" } },
        axisLabel: { color: "#94a3b8", fontSize: 11 },
      },
      yAxis: {
        type: "value",
        splitLine: { lineStyle: { color: "rgba(148,163,184,0.08)" } },
        axisLabel: { color: "#94a3b8", fontSize: 11, formatter: "¥{value}" },
      },
      series: [
        {
          name: t.chartSpendSeries,
          type: "line",
          smooth: true,
          symbolSize: 6,
          data: spendVals,
          itemStyle: { color: "#38bdf8" },
          lineStyle: { width: 2.5, color: "#38bdf8" },
          areaStyle: {
            color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
              { offset: 0, color: "rgba(56, 189, 248, 0.35)" },
              { offset: 1, color: "rgba(56, 189, 248, 0.01)" },
            ]),
          },
        },
        {
          name: t.chartTopupSeries,
          type: "bar",
          barMaxWidth: 16,
          data: topupVals,
          itemStyle: {
            color: "rgba(52, 211, 153, 0.45)",
            borderRadius: [4, 4, 0, 0],
          },
        },
      ],
    });

    const onResize = () => chart.resize();
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      chart.dispose();
    };
  }, [analytics, t.chartSpendSeries, t.chartTopupSeries]);

  useEffect(() => {
    if (!pieRef.current) return;
    const chart = echarts.init(pieRef.current);
    const shares = analytics?.shares ?? [];
    const data =
      shares.length > 0
        ? shares.map((s) => ({ name: s.provider_name, value: s.spend_cny }))
        : [{ name: t.chartNoSpend, value: 0 }];

    chart.setOption({
      backgroundColor: "transparent",
      tooltip: {
        trigger: "item",
        backgroundColor: "rgba(15, 23, 42, 0.94)",
        borderColor: "rgba(148, 163, 184, 0.25)",
        textStyle: { color: "#e2e8f0", fontSize: 12 },
        formatter: "{b}: ¥{c} ({d}%)",
      },
      color: ["#38bdf8", "#a78bfa", "#34d399", "#fbbf24", "#fb7185", "#60a5fa"],
      series: [
        {
          type: "pie",
          radius: ["52%", "78%"],
          center: ["50%", "52%"],
          itemStyle: {
            borderRadius: 6,
            borderColor: "#0f172a",
            borderWidth: 2,
          },
          label: {
            color: "#cbd5e1",
            fontSize: 11,
            formatter: "{b}\n{d}%",
          },
          data,
        },
      ],
    });

    const onResize = () => chart.resize();
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      chart.dispose();
    };
  }, [analytics, t.chartNoSpend]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <div className="lg:col-span-2 rounded-2xl bg-slate-900/70 border border-white/[0.07] p-4">
        <div className="flex items-center justify-between mb-2">
          <h3 className="text-xs font-semibold text-slate-300">{t.chartTrendTitle}</h3>
          <span className="text-[11px] text-slate-400 tabular-nums">
            {t.chartSummary(
              analytics?.total_spend_cny ?? 0,
              analytics?.total_topup_cny ?? 0
            )}
          </span>
        </div>
        <div ref={lineRef} className="h-56 w-full" />
      </div>

      <div className="rounded-2xl bg-slate-900/70 border border-white/[0.07] p-4">
        <h3 className="text-xs font-semibold text-slate-300 mb-2">{t.chartPieTitle}</h3>
        <div ref={pieRef} className="h-56 w-full" />
      </div>
    </div>
  );
};
