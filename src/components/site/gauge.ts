import type { ProviderView } from "../../types";

export type GaugeTone = "amber" | "red" | "gray";

export interface GaugeInfo {
  /** 0–1；null 表示没有满格基准（未填满格金额且非周期额度） */
  ratio: number | null;
  tone: GaugeTone;
  /** 出错 / 未配置 */
  broken: boolean;
  /** 余额告急 */
  low: boolean;
}

export const GAUGE_CELLS = 5;

/** 站点配置里的「满格金额」，存放在 adapter_config.gauge_full */
export function getGaugeFull(p: Pick<ProviderView, "adapter_config">): number | null {
  const v = Number((p.adapter_config ?? {}).gauge_full);
  return Number.isFinite(v) && v > 0 ? v : null;
}

/** 满格金额使用的单位：仅计点站点用原始单位，其余用人民币 */
export function gaugeUsesRaw(p: Pick<ProviderView, "conversion_mode">): boolean {
  return p.conversion_mode === "points_only";
}

export function computeGauge(p: ProviderView): GaugeInfo {
  const st = p.latest?.status;
  const broken = !p.enabled || st === "error" || st === "unconfigured" || !p.latest;
  const low = st === "warning";

  let ratio: number | null = null;
  const full = getGaugeFull(p);
  const value = gaugeUsesRaw(p) ? p.latest?.raw_balance : p.latest?.cny_balance;
  if (full && value !== null && value !== undefined) {
    ratio = value / full;
  } else if (
    p.cycle_info?.percent_remaining !== null &&
    p.cycle_info?.percent_remaining !== undefined
  ) {
    ratio = p.cycle_info.percent_remaining / 100;
  }
  if (ratio !== null) ratio = Math.max(0, Math.min(1, ratio));

  return {
    ratio: broken ? (ratio === null ? null : 0) : ratio,
    tone: broken ? "gray" : low ? "red" : "amber",
    broken,
    low,
  };
}

export function cellsOn(ratio: number | null): number {
  if (ratio === null || ratio <= 0) return 0;
  return Math.max(1, Math.min(GAUGE_CELLS, Math.round(ratio * GAUGE_CELLS)));
}
