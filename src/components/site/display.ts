import { formatMoney, formatRaw } from "../../api";
import type { I18n, Lang } from "../../i18n";
import type { ProviderView } from "../../types";

export type NumberFormat = "wan" | "k" | "full";

export function normalizeNumberFormat(raw?: string | null): NumberFormat {
  if (raw === "k" || raw === "full") return raw;
  return "wan";
}

export interface AmountParts {
  /** 前置货币符号（单独缩小显示），可能为空 */
  symbol: string;
  /** 主数字部分 */
  value: string;
  /** 后置单位后缀（如 pts / credits，单独缩小显示，避免迷你浮窗截断） */
  unit?: string;
  /** 无数据 */
  empty: boolean;
}

/** 按 万 / K / 完整数字 三档格式化数值（不带前后缀符号） */
export function formatNumberByStyle(
  val: number,
  isIntegerUnit: boolean,
  fmt: NumberFormat
): string {
  const abs = Math.abs(val);
  if (fmt === "wan" && abs >= 10_000) {
    const wan = val / 10_000;
    const digits = Math.abs(wan) >= 1_000 ? 0 : 1;
    return `${wan.toLocaleString("zh-CN", { maximumFractionDigits: digits })}万`;
  }
  if (fmt === "k" && abs >= 1_000) {
    const k = val / 1_000;
    const digits = Math.abs(k) >= 100 ? 0 : 1;
    return `${k.toLocaleString("en-US", { maximumFractionDigits: digits })}K`;
  }
  if (isIntegerUnit) {
    return Math.round(val).toLocaleString("zh-CN");
  }
  return formatMoney(val);
}

/** 总资产金额格式化（同步支持 万 / K / 完整数字） */
export function formatTotalAmount(totalCny: number, fmt: NumberFormat = "wan"): AmountParts {
  return {
    symbol: "¥",
    value: formatNumberByStyle(totalCny, false, fmt),
    empty: false,
  };
}

/** 站点主金额：人民币优先；仅计点站点或切换到原始单位时显示原始余额 */
export function primaryAmount(
  p: ProviderView,
  showRaw: boolean,
  _lang: Lang,
  fmt: NumberFormat = "wan"
): AmountParts {
  const raw = p.latest?.raw_balance;
  const cny = p.latest?.cny_balance;
  const useRaw = showRaw || p.conversion_mode === "points_only";
  if (useRaw) {
    if (raw === null || raw === undefined) return { symbol: "", value: "—", empty: true };
    const u = p.unit_name;
    if (u === "USD" || u === "$") {
      return { symbol: "$", value: formatNumberByStyle(raw, false, fmt), empty: false };
    }
    if (u === "CNY" || u === "¥") {
      return { symbol: "¥", value: formatNumberByStyle(raw, false, fmt), empty: false };
    }
    const isInt = u === "pts" || u === "credits" || Math.abs(raw - Math.round(raw)) < 1e-4;
    return {
      symbol: "",
      value: formatNumberByStyle(raw, isInt, fmt),
      unit: u || undefined,
      empty: false,
    };
  }
  if (cny === null || cny === undefined) return { symbol: "", value: "—", empty: true };
  return { symbol: "¥", value: formatNumberByStyle(cny, false, fmt), empty: false };
}

/** 估算等宽字体的视觉字符宽度（中文“万”按 1.55 计，符号/小数点/逗号按常规等宽计） */
function visualChars(s: string): number {
  let w = 0;
  for (const ch of s) {
    w += ch.charCodeAt(0) > 127 ? 1.55 : 1.0;
  }
  return w;
}

export interface FittedSizes {
  valuePx: number;
  symbolPx: number;
  unitPx: number;
}

/**
 * 按当前可用像素宽度自适应计算字号，确保在精简迷你模式（184×70）或竖排边栏（248px）下
 * 即使切到「完整数字」+ 长单位（如 1,007,234 credits）也能单行完整显示、绝不截断。
 */
export function fitAmountSizes(
  amt: AmountParts,
  mode: "mini" | "dock" | "dockH"
): FittedSizes {
  const valW = visualChars(amt.value);
  const symW = amt.symbol ? 0.72 : 0;
  const unitW = amt.unit ? visualChars(amt.unit) * 0.62 + 0.45 : 0;
  const totalW = valW + symW + unitW;

  if (mode === "mini") {
    // 迷你窗内容右栏可用宽度约 116px
    if (totalW <= 6.8) return { valuePx: 20, symbolPx: 13, unitPx: 11 };
    if (totalW <= 8.6) return { valuePx: 18, symbolPx: 12, unitPx: 10.5 };
    if (totalW <= 10.6) return { valuePx: 15.5, symbolPx: 11, unitPx: 10 };
    if (totalW <= 13.0) return { valuePx: 13.5, symbolPx: 10, unitPx: 9.5 };
    if (totalW <= 15.8) return { valuePx: 12, symbolPx: 9.5, unitPx: 8.8 };
    return { valuePx: 11, symbolPx: 9, unitPx: 8.2 };
  }

  if (mode === "dock") {
    // 竖排停靠栏右侧数字最大约占 108px，保护左侧站名绝不被挤成单字省略
    if (totalW <= 7.5) return { valuePx: 15, symbolPx: 11.5, unitPx: 10 };
    if (totalW <= 10.0) return { valuePx: 13.5, symbolPx: 10.5, unitPx: 9.5 };
    if (totalW <= 12.8) return { valuePx: 12.2, symbolPx: 10, unitPx: 9 };
    return { valuePx: 11, symbolPx: 9.5, unitPx: 8.5 };
  }

  // 横排顶栏单格
  if (totalW <= 8.5) return { valuePx: 12.5, symbolPx: 10, unitPx: 9.5 };
  return { valuePx: 11, symbolPx: 9, unitPx: 8.5 };
}

/** 站点副信息一行：状态优先，其次周期、原始余额 */
export function subline(
  p: ProviderView,
  showRaw: boolean,
  t: I18n,
  lang: Lang,
  fmt: NumberFormat = "wan"
): { text: string; tone: "muted" | "red" } {
  const st = p.latest?.status;
  if (!p.enabled) return { text: t.disabledBadge, tone: "muted" };
  if (st === "unconfigured") return { text: t.unconfiguredKey, tone: "red" };
  if (st === "error") return { text: p.latest?.error_message || t.fetchFailed, tone: "red" };
  if (!p.latest) return { text: t.waitingRefresh, tone: "muted" };
  if (st === "warning") {
    const th =
      p.alert_threshold_cny !== null && p.alert_threshold_cny !== undefined
        ? `¥${p.alert_threshold_cny}`
        : p.alert_threshold_raw !== null && p.alert_threshold_raw !== undefined
          ? formatRaw(p.alert_threshold_raw, p.unit_name)
          : "";
    return { text: t.belowAlert(th), tone: "red" };
  }
  if (p.cycle_info) {
    const pct = p.cycle_info.percent_remaining;
    const d =
      p.cycle_info.days_remaining === 0 ? t.resetToday : t.daysLaterReset(p.cycle_info.days_remaining);
    return { text: pct !== null && pct !== undefined ? `${d} · ${t.remPct(Math.round(pct))}` : d, tone: "muted" };
  }
  const useRaw = showRaw || p.conversion_mode === "points_only";
  if (useRaw) {
    if (p.conversion_mode === "points_only") return { text: t.noCnyConv, tone: "muted" };
    return { text: `≈ ¥${formatNumberByStyle(p.latest?.cny_balance ?? 0, false, fmt)}`, tone: "muted" };
  }
  if (p.unit_name === "CNY" || p.unit_name === "¥") {
    return { text: p.adapter_type === "manual_external" ? t.manualShort : t.nativeCny, tone: "muted" };
  }
  const rawVal = p.latest?.raw_balance;
  if (rawVal === null || rawVal === undefined) return { text: "—", tone: "muted" };
  if (fmt === "full") return { text: formatRaw(rawVal, p.unit_name), tone: "muted" };
  const isInt = p.unit_name === "pts" || p.unit_name === "credits";
  if (p.unit_name === "USD" || p.unit_name === "$") {
    return { text: `$${formatNumberByStyle(rawVal, false, fmt)}`, tone: "muted" };
  }
  if (p.unit_name === "CNY" || p.unit_name === "¥") {
    return { text: `¥${formatNumberByStyle(rawVal, false, fmt)}`, tone: "muted" };
  }
  return {
    text: `${formatNumberByStyle(rawVal, isInt, fmt)}${p.unit_name ? ` ${p.unit_name}` : ""}`,
    tone: "muted",
  };
}

/** 计费方式标签 */
export function algoTag(p: ProviderView, t: I18n): string {
  if (p.cycle_info) return p.cycle_info.label;
  if (p.adapter_type === "manual_external") return t.tagManual;
  return t.tagBalance;
}
