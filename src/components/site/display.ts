import { formatMoney, formatRaw, formatRawCompact } from "../../api";
import type { I18n, Lang } from "../../i18n";
import type { ProviderView } from "../../types";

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

/** 仅数字部分的紧凑格式（不含单位） */
function formatCompactNumber(val: number, unit: string, lang: Lang): string {
  const abs = Math.abs(val);
  if (abs >= 100_000) {
    return lang === "zh"
      ? `${(val / 10_000).toLocaleString("zh-CN", { maximumFractionDigits: 1 })}万`
      : `${(val / 1_000).toLocaleString("en-US", { maximumFractionDigits: 1 })}k`;
  }
  if (unit === "pts" || unit === "credits") {
    return Math.round(val).toLocaleString("zh-CN");
  }
  return val.toLocaleString("zh-CN", { maximumFractionDigits: 2 });
}

/** 站点主金额：人民币优先；仅计点站点或切换到原始单位时显示原始余额 */
export function primaryAmount(p: ProviderView, showRaw: boolean, lang: Lang): AmountParts {
  const raw = p.latest?.raw_balance;
  const cny = p.latest?.cny_balance;
  const useRaw = showRaw || p.conversion_mode === "points_only";
  if (useRaw) {
    if (raw === null || raw === undefined) return { symbol: "", value: "—", empty: true };
    const u = p.unit_name;
    if (u === "USD" || u === "$") return { symbol: "$", value: formatMoney(raw), empty: false };
    if (u === "CNY" || u === "¥") return { symbol: "¥", value: formatMoney(raw), empty: false };
    return {
      symbol: "",
      value: formatCompactNumber(raw, u, lang),
      unit: u || undefined,
      empty: false,
    };
  }
  if (cny === null || cny === undefined) return { symbol: "", value: "—", empty: true };
  return { symbol: "¥", value: formatMoney(cny), empty: false };
}

/** 站点副信息一行：状态优先，其次周期、原始余额 */
export function subline(
  p: ProviderView,
  showRaw: boolean,
  t: I18n,
  lang: Lang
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
    return { text: `≈ ¥${formatMoney(p.latest?.cny_balance)}`, tone: "muted" };
  }
  if (p.unit_name === "CNY" || p.unit_name === "¥") {
    return { text: p.adapter_type === "manual_external" ? t.manualShort : t.nativeCny, tone: "muted" };
  }
  return { text: formatRawCompact(p.latest?.raw_balance, p.unit_name, lang), tone: "muted" };
}

/** 计费方式标签 */
export function algoTag(p: ProviderView, t: I18n): string {
  if (p.cycle_info) return p.cycle_info.label;
  if (p.adapter_type === "manual_external") return t.tagManual;
  return t.tagBalance;
}
