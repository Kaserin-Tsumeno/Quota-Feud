import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  currentMonitor,
  getCurrentWindow,
  LogicalSize,
  PhysicalPosition,
} from "@tauri-apps/api/window";
import {
  ArrowLeftRight,
  BarChart3,
  ChevronDown,
  ChevronUp,
  Crosshair,
  Edit3,
  GripHorizontal,
  Minus,
  PanelRight,
  Pin,
  PinOff,
  RefreshCw,
} from "lucide-react";
import { api, formatCny, formatRaw, formatShortTime } from "../api";
import { getI18n, normalizeLang } from "../i18n";
import type { DashboardBundle, ProviderView } from "../types";
import { ManualEntryModal } from "./ManualEntryModal";
import { SiteAvatar } from "./SiteAvatar";

type DockEdge = "left" | "right" | "top" | null;

// Multi-row compact tile for mini mode (no horizontal cramping, generous drag header!)
const MINI_SIZE = { width: 204, height: 116 };
const STD_SIZE = { width: 268, height: 306 };

function buildTooltip(p: ProviderView): string {
  const lines: string[] = [
    `${p.name} (${p.proxy_mode === "direct" ? "直连" : p.proxy_mode === "system" ? "系统代理" : `代理 ${p.proxy_url}`})`,
  ];
  if (p.latest?.raw_balance !== null && p.latest?.raw_balance !== undefined) {
    lines.push(`原始余额: ${formatRaw(p.latest.raw_balance, p.unit_name)}`);
  }
  if (p.today_spend_cny > 0) {
    lines.push(`今日消耗: -¥${p.today_spend_cny.toFixed(2)}`);
  }
  if (p.cycle_info) {
    lines.push(
      `周期: ${p.cycle_info.label}（${p.cycle_info.days_remaining}天后 ${p.cycle_info.next_reset_date}）`
    );
  }
  if (p.latest?.error_message) {
    lines.push(`状态: ${p.latest.error_message}`);
  }
  const bd = p.latest?.breakdown || {};
  if (bd.node) lines.push(`节点: ${String(bd.node)}`);
  if (bd.granted_balance !== undefined) {
    lines.push(`赠金: ${bd.granted_balance} | 充值: ${bd.topped_up_balance}`);
  }
  if (bd.plan) {
    lines.push(`接口: ${String(bd.plan)}`);
  }
  return lines.join("\n");
}

export const WidgetView: React.FC = () => {
  const [bundle, setBundle] = useState<DashboardBundle | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [manualProvider, setManualProvider] = useState<ProviderView | null>(null);
  const [dockEdge, setDockEdge] = useState<DockEdge>(null);
  const [isPeekHidden, setIsPeekHidden] = useState(false);

  const programmaticMoveRef = useRef(false);
  const moveDebounceRef = useRef<number | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const isPointerInsideRef = useRef(false);
  const initializedSizeRef = useRef(false);
  const dockEdgeRef = useRef<DockEdge>(null);
  const isPeekHiddenRef = useRef(false);
  const settingsRef = useRef({ edge_snap: true, edge_auto_hide: true, always_on_top: true });

  useEffect(() => {
    dockEdgeRef.current = dockEdge;
  }, [dockEdge]);

  useEffect(() => {
    isPeekHiddenRef.current = isPeekHidden;
    api.setWidgetPeekState(isPeekHidden).catch(() => {});
  }, [isPeekHidden]);

  const load = useCallback(async () => {
    try {
      const data = await api.getBundle();
      setBundle(data);
      settingsRef.current = {
        edge_snap: data.settings.edge_snap,
        edge_auto_hide: data.settings.edge_auto_hide,
        always_on_top: data.settings.always_on_top,
      };
      if (!initializedSizeRef.current) {
        initializedSizeRef.current = true;
        const win = getCurrentWindow();
        const target = data.settings.widget_compact ? MINI_SIZE : STD_SIZE;
        await win.setSize(new LogicalSize(target.width, target.height));
        await win.setAlwaysOnTop(data.settings.always_on_top);
      }
    } catch (e) {
      console.error("Failed to load bundle:", e);
    }
  }, []);

  useEffect(() => {
    load();
    const unlistenPromise = listen("balances-updated", () => {
      load();
    });
    return () => {
      unlistenPromise.then((fn) => fn());
    };
  }, [load]);

  const moveWindowProgrammatically = useCallback(async (x: number, y: number) => {
    programmaticMoveRef.current = true;
    try {
      await getCurrentWindow().setPosition(new PhysicalPosition(Math.round(x), Math.round(y)));
    } catch {
      // ignore
    } finally {
      window.setTimeout(() => {
        programmaticMoveRef.current = false;
      }, 260);
    }
  }, []);

  const snapToEdge = useCallback(
    async (forceEdge?: DockEdge) => {
      if (!forceEdge && !settingsRef.current.edge_snap) {
        setDockEdge(null);
        return;
      }
      try {
        const win = getCurrentWindow();
        const mon = await currentMonitor();
        if (!mon) return;
        const pos = await win.outerPosition();
        const size = await win.outerSize();
        const scale = mon.scaleFactor || 1;
        const monLeft = mon.position.x;
        const monRight = mon.position.x + mon.size.width;
        const monTop = mon.position.y;
        const monBottom = mon.position.y + mon.size.height;
        const margin = Math.round(6 * scale);
        const threshold = Math.round(52 * scale);

        let edge: DockEdge = forceEdge ?? null;
        if (!edge) {
          // Signed boundary checks! Even if user drags cursor all the way to screen border
          // pushing part or most of the widget off-screen, it ALWAYS detects the edge cleanly.
          const nearOrPastRight = pos.x + size.width >= monRight - threshold;
          const nearOrPastLeft = pos.x <= monLeft + threshold;
          const nearOrPastTop = pos.y <= monTop + threshold;

          if (nearOrPastRight) {
            edge = "right";
          } else if (nearOrPastLeft) {
            edge = "left";
          } else if (nearOrPastTop) {
            edge = "top";
          }
        }

        let targetX = Math.min(Math.max(pos.x, monLeft), monRight - size.width);
        let targetY = Math.min(
          Math.max(pos.y, monTop),
          monBottom - size.height - Math.round(48 * scale)
        );

        // Snap flush (0px gap!) to the screen edge so slamming cursor to border always hits the handle
        if (edge === "right") {
          targetX = monRight - size.width;
        } else if (edge === "left") {
          targetX = monLeft;
        } else if (edge === "top") {
          targetY = monTop;
        }

        dockEdgeRef.current = edge;
        setDockEdge(edge);
        isPeekHiddenRef.current = false;
        setIsPeekHidden(false);
        // Edge-docked widget MUST stay TopMost so the 14px handle is never covered by maximized windows!
        try {
          await win.setAlwaysOnTop(edge !== null ? true : settingsRef.current.always_on_top);
        } catch {
          // ignore
        }
        if (Math.abs(targetX - pos.x) > 1 || Math.abs(targetY - pos.y) > 1) {
          await moveWindowProgrammatically(targetX, targetY);
        }

        // If docked & auto-hide enabled and cursor is NOT currently inside widget, auto-tuck into peek handle
        if (edge && settingsRef.current.edge_auto_hide && !isPointerInsideRef.current) {
          if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
          hideTimerRef.current = window.setTimeout(() => {
            if (!isPointerInsideRef.current && dockEdgeRef.current) {
              slideToHiddenEdge();
            }
          }, 800);
        }
      } catch {
        // ignore
      }
    },
    [moveWindowProgrammatically]
  );

  useEffect(() => {
    const win = getCurrentWindow();
    const unlistenMove = win.onMoved(() => {
      // Never re-evaluate snap while programmatic move OR while tucked at screen edge!
      if (programmaticMoveRef.current || isPeekHiddenRef.current) return;
      if (moveDebounceRef.current) window.clearTimeout(moveDebounceRef.current);
      moveDebounceRef.current = window.setTimeout(() => {
        if (!isPeekHiddenRef.current) {
          snapToEdge();
        }
      }, 180);
    });
    const unlistenReveal = listen("reveal-widget", () => {
      if (hideTimerRef.current) {
        window.clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
      if (dockEdgeRef.current) {
        snapToEdge(dockEdgeRef.current);
      } else {
        setIsPeekHidden(false);
      }
    });
    return () => {
      if (moveDebounceRef.current) window.clearTimeout(moveDebounceRef.current);
      unlistenMove.then((fn) => fn());
      unlistenReveal.then((fn) => fn());
    };
  }, [snapToEdge]);

  const slideToHiddenEdge = useCallback(async () => {
    const edge = dockEdgeRef.current;
    if (!edge || !settingsRef.current.edge_auto_hide || isPeekHiddenRef.current) return;
    try {
      const win = getCurrentWindow();
      const mon = await currentMonitor();
      if (!mon) return;
      const pos = await win.outerPosition();
      const size = await win.outerSize();
      const scale = mon.scaleFactor || 1;
      const peek = Math.round(14 * scale);
      const monLeft = mon.position.x;
      const monRight = mon.position.x + mon.size.width;
      const monTop = mon.position.y;

      isPeekHiddenRef.current = true;
      setIsPeekHidden(true);
      try {
        await win.setAlwaysOnTop(true);
      } catch {
        // ignore
      }
      if (edge === "right") {
        await moveWindowProgrammatically(monRight - peek, pos.y);
      } else if (edge === "left") {
        await moveWindowProgrammatically(monLeft - size.width + peek, pos.y);
      } else if (edge === "top") {
        await moveWindowProgrammatically(pos.x, monTop - size.height + peek);
      }
    } catch {
      // ignore
    }
  }, [moveWindowProgrammatically]);

  const revealFromHiddenEdge = useCallback(async () => {
    if (hideTimerRef.current) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    const edge = dockEdgeRef.current;
    if (!edge || !isPeekHiddenRef.current) return;
    setIsPeekHidden(false);
    await snapToEdge(edge);
  }, [snapToEdge]);

  const handleMouseEnter = () => {
    isPointerInsideRef.current = true;
    revealFromHiddenEdge();
  };

  const handleMouseMove = () => {
    isPointerInsideRef.current = true;
    if (isPeekHiddenRef.current) {
      revealFromHiddenEdge();
    }
  };

  const handleMouseLeave = () => {
    isPointerInsideRef.current = false;
    if (!dockEdgeRef.current || !settingsRef.current.edge_auto_hide || manualProvider) return;
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    hideTimerRef.current = window.setTimeout(() => {
      if (!isPointerInsideRef.current) {
        slideToHiddenEdge();
      }
    }, 650);
  };

  const handleDragStart = async (e: React.MouseEvent) => {
    // If currently tucked as a peek handle, clicking it pops it out instead of dragging it off-screen!
    if (isPeekHiddenRef.current) {
      e.preventDefault();
      revealFromHiddenEdge();
      return;
    }
    if ((e.target as HTMLElement).closest("button")) return;
    if (hideTimerRef.current) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    try {
      await getCurrentWindow().startDragging();
    } catch {
      // ignore
    }
  };

  const handleRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      const data = await api.refreshAll();
      setBundle(data);
    } finally {
      setRefreshing(false);
    }
  };

  const togglePin = async () => {
    if (!bundle) return;
    const next = !bundle.settings.always_on_top;
    await api.updateSettings({ always_on_top: next });
    await load();
  };

  const switchMode = async (compact: boolean, focusProviderId?: string) => {
    if (!bundle) return;
    const patch: Record<string, unknown> = { widget_compact: compact };
    if (focusProviderId !== undefined) {
      patch.mini_provider_id = focusProviderId;
    }
    await api.updateSettings(patch);
    try {
      const win = getCurrentWindow();
      const target = compact ? MINI_SIZE : STD_SIZE;
      await win.setSize(new LogicalSize(target.width, target.height));
      if (dockEdgeRef.current) {
        window.setTimeout(() => snapToEdge(dockEdgeRef.current), 60);
      }
    } catch {
      // ignore
    }
    await load();
  };

  const enabledProviders = useMemo(
    () => (bundle?.providers ?? []).filter((p) => p.enabled),
    [bundle?.providers]
  );

  const cycleMiniProvider = async (delta = 1) => {
    if (!bundle) return;
    const options = ["all", ...enabledProviders.map((p) => p.id)];
    const cur = bundle.settings.mini_provider_id || "all";
    const idx = Math.max(0, options.indexOf(cur));
    const nextId = options[(idx + delta + options.length) % options.length];
    await api.updateSettings({ mini_provider_id: nextId });
    await load();
  };

  const toggleDisplayUnit = async () => {
    if (!bundle) return;
    const next = bundle.settings.widget_display_unit === "raw" ? "cny" : "raw";
    await api.updateSettings({ widget_display_unit: next });
    await load();
  };

  const hideWidget = async () => {
    try {
      await getCurrentWindow().hide();
    } catch {
      // ignore
    }
  };

  const opacity = bundle?.settings.widget_opacity ?? 0.86;
  const compact = bundle?.settings.widget_compact ?? false;
  const bgStyle = {
    backgroundColor: `rgba(14, 18, 28, ${opacity})`,
  };

  if (!bundle) {
    return (
      <div
        style={bgStyle}
        className="h-full w-full rounded-2xl glass-card flex items-center justify-center text-xs text-slate-400"
      >
        加载中…
      </div>
    );
  }

  const { summary, settings } = bundle;
  const lang = normalizeLang(settings.language);
  const t = getI18n(lang);
  const showRaw = settings.widget_display_unit === "raw";

  const peekHandleOverlay = isPeekHidden && dockEdge && (
    <div
      className={`pointer-events-none absolute z-30 flex items-center justify-center ${
        dockEdge === "right"
          ? "left-0 top-0 bottom-0 w-3.5"
          : dockEdge === "left"
            ? "right-0 top-0 bottom-0 w-3.5"
            : "bottom-0 left-0 right-0 h-3.5"
      }`}
    >
      <div
        className={`rounded-full bg-cyan-400 shadow-[0_0_10px_rgba(34,211,238,0.95)] ${
          dockEdge === "top" ? "h-1 w-10" : "w-1 h-9"
        }`}
      />
    </div>
  );

  // =========================================================================
  // MINI MODE: Multi-Row Compact Square Card (204 × 116)
  // Row 1: Generous Drag Header + Site Logo + Full Name + Unit Toggle
  // Row 2: Large Clear Balance + Secondary Unit Line (Zero Truncation!)
  // Row 3: Clean Dedicated Bottom Mini Toolbar
  // =========================================================================
  if (compact) {
    const selectedProvider =
      settings.mini_provider_id && settings.mini_provider_id !== "all"
        ? enabledProviders.find((p) => p.id === settings.mini_provider_id) ?? null
        : null;

    const dotStatus = selectedProvider
      ? selectedProvider.latest?.status
      : summary.error_count > 0
        ? "error"
        : summary.warning_count > 0
          ? "warning"
          : "ok";

    const displayLabel = selectedProvider ? selectedProvider.name : t.allAssets;

    let primaryValue: string;
    let secondaryValue: string;
    if (selectedProvider) {
      const rawStr = formatRaw(selectedProvider.latest?.raw_balance, selectedProvider.unit_name);
      const cnyStr =
        selectedProvider.conversion_mode === "points_only"
          ? t.pointsOnly
          : formatCny(selectedProvider.latest?.cny_balance);
      if (showRaw || selectedProvider.conversion_mode === "points_only") {
        primaryValue = rawStr;
        secondaryValue = selectedProvider.cycle_info
          ? `${selectedProvider.cycle_info.label} · ${t.daysLater(selectedProvider.cycle_info.days_remaining)}`
          : selectedProvider.conversion_mode === "points_only"
            ? t.noCnyConv
            : `${t.equivPrefix} ${cnyStr}`;
      } else {
        primaryValue = cnyStr;
        secondaryValue = selectedProvider.cycle_info
          ? `${rawStr} · ${t.daysLaterReset(selectedProvider.cycle_info.days_remaining)}`
          : rawStr;
      }
    } else {
      const ptsProviders = enabledProviders.filter(
        (p) =>
          (p.unit_name === "pts" || p.unit_name === "credits") &&
          p.latest?.raw_balance !== null &&
          p.latest?.raw_balance !== undefined
      );
      const sumPts = ptsProviders.reduce((acc, p) => acc + (p.latest?.raw_balance ?? 0), 0);
      if (showRaw && ptsProviders.length > 0) {
        primaryValue = `${Math.round(sumPts).toLocaleString("zh-CN")} pts`;
        secondaryValue = `${t.allAssets} ${formatCny(summary.total_cny)}`;
      } else {
        primaryValue = formatCny(summary.total_cny);
        secondaryValue = `${t.todayLabel} -${formatCny(summary.today_spend_cny)} · ${summary.active_count} ${t.sitesUnit}`;
      }
    }

    const tooltip = selectedProvider
      ? buildTooltip(selectedProvider) +
        "\n提示：空白处拖动窗口；滚轮切站点；点击数字切 ¥/点数"
      : `总剩余资产 ${formatCny(summary.total_cny)}\n今日消耗 -${formatCny(summary.today_spend_cny)}\n提示：空白处拖动窗口；滚轮切单个接口；点击数字切 ¥/点数`;

    return (
      <div
        style={bgStyle}
        title={tooltip}
        onMouseDown={handleDragStart}
        onMouseEnter={handleMouseEnter}
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
        onWheel={(e) => {
          e.preventDefault();
          cycleMiniProvider(e.deltaY > 0 ? 1 : -1);
        }}
        className={`relative h-full w-full rounded-2xl glass-card flex flex-col justify-between overflow-hidden cursor-move transition-all ${
          isPeekHidden ? "ring-2 ring-cyan-400/75" : ""
        }`}
      >
        {peekHandleOverlay}
        {/* Row 1: Spacious Draggable Header */}
        <div className="px-2.5 pt-2 pb-1 flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1.5 min-w-0">
            <SiteAvatar
              providerId={selectedProvider ? selectedProvider.id : "all"}
              name={displayLabel}
              status={dotStatus}
              size="sm"
            />
            <span className="text-[11px] font-medium text-slate-200 truncate">
              {displayLabel}
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <GripHorizontal className="w-3.5 h-3.5 text-slate-500/80" />
            <button
              onClick={toggleDisplayUnit}
              title={showRaw ? "切回人民币 (¥)" : "切换原始点数 / 原币"}
              className={`px-1.5 py-0.5 rounded text-[10px] font-mono leading-none transition ${
                showRaw
                  ? "bg-cyan-500/20 text-cyan-300"
                  : "bg-white/[0.08] text-slate-300 hover:text-white"
              }`}
            >
              {showRaw ? t.unitRawShort : t.unitCnyShort}
            </button>
          </div>
        </div>

        {/* Row 2: Hero Balance (Wide, Uncluttered, Easy to Drag Around) */}
        <div className="px-3 py-0.5 flex flex-col items-start">
          <button
            onClick={toggleDisplayUnit}
            title="点击切换 人民币 ¥ / 原始点数"
            className="font-mono font-bold text-[19px] leading-tight text-white hover:text-cyan-200 tabular-nums transition text-left"
          >
            {primaryValue}
          </button>
          <span className="text-[10px] font-mono text-slate-400 tabular-nums truncate max-w-full">
            {secondaryValue}
          </span>
        </div>

        {/* Row 3: Dedicated Bottom Action Bar */}
        <div className="px-2 py-1 border-t border-white/[0.06] bg-white/[0.02] flex items-center justify-between">
          <button
            onClick={() => cycleMiniProvider(1)}
            title="切换下一个站点（也支持滚轮）"
            className="p-1 rounded-md hover:bg-white/10 text-slate-400 hover:text-cyan-300 transition"
          >
            <ArrowLeftRight className="w-3 h-3" />
          </button>
          <button
            onClick={() => snapToEdge(dockEdge === "right" ? "left" : "right")}
            title={dockEdge ? "切换贴左/贴右边缘" : "一键贴边停靠"}
            className={`p-1 rounded-md hover:bg-white/10 transition ${
              dockEdge ? "text-cyan-300" : "text-slate-400 hover:text-slate-100"
            }`}
          >
            <PanelRight className="w-3 h-3" />
          </button>
          <button
            onClick={handleRefresh}
            title="立即刷新"
            className="p-1 rounded-md hover:bg-white/10 text-slate-400 hover:text-slate-100 transition"
          >
            <RefreshCw
              className={`w-3 h-3 ${refreshing ? "animate-spin text-cyan-300" : ""}`}
            />
          </button>
          <button
            onClick={() => switchMode(false)}
            title="展开全部站点卡片"
            className="p-1 rounded-md hover:bg-white/10 text-slate-400 hover:text-slate-100 transition"
          >
            <ChevronDown className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => api.openDashboard()}
            title="打开完整账单面板"
            className="p-1 rounded-md hover:bg-white/10 text-slate-400 hover:text-slate-100 transition"
          >
            <BarChart3 className="w-3 h-3" />
          </button>
        </div>
      </div>
    );
  }

  // =========================================================================
  // STANDARD COMPACT CARD MODE (268 × 306)
  // =========================================================================
  return (
    <div
      style={bgStyle}
      onMouseDown={(e) => {
        if (isPeekHiddenRef.current) {
          e.preventDefault();
          revealFromHiddenEdge();
        }
      }}
      onMouseEnter={handleMouseEnter}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      className={`relative h-full w-full rounded-2xl glass-card flex flex-col overflow-hidden text-slate-100 ${
        isPeekHidden ? "ring-2 ring-cyan-400/75" : ""
      }`}
    >
      {peekHandleOverlay}
      {/* Generous Drag Header */}
      <div
        onMouseDown={handleDragStart}
        className="px-3 pt-2 pb-1.5 flex items-center justify-between cursor-move border-b border-white/[0.06]"
      >
        <div className="flex items-center gap-1.5">
          <GripHorizontal className="w-3.5 h-3.5 text-slate-400" />
          <span className="text-[11px] font-semibold tracking-wide text-slate-200">
            {t.brand}
          </span>
        </div>
        <div className="flex items-center gap-0.5">
          <button
            onClick={toggleDisplayUnit}
            title={showRaw ? t.unitOptCny : t.unitOptRaw}
            className={`px-1.5 py-0.5 rounded text-[10px] font-mono leading-none mr-0.5 transition ${
              showRaw
                ? "bg-cyan-500/20 text-cyan-300"
                : "bg-white/[0.08] text-slate-300 hover:text-white"
            }`}
          >
            {showRaw ? t.unitRawFull : t.unitCnyShort}
          </button>
          <button
            onClick={() => snapToEdge(dockEdge === "right" ? "left" : "right")}
            title={dockEdge ? "已贴边（点击切换左/右）" : "一键贴边停靠"}
            className={`p-1 rounded-md hover:bg-white/10 transition ${
              dockEdge ? "text-cyan-300" : "text-slate-400"
            }`}
          >
            <PanelRight className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={togglePin}
            title={settings.always_on_top ? "取消置顶" : "窗口置顶"}
            className={`p-1 rounded-md hover:bg-white/10 transition ${
              settings.always_on_top ? "text-cyan-300" : "text-slate-400"
            }`}
          >
            {settings.always_on_top ? (
              <Pin className="w-3.5 h-3.5" />
            ) : (
              <PinOff className="w-3.5 h-3.5" />
            )}
          </button>
          <button
            onClick={handleRefresh}
            title="立即刷新"
            className="p-1 rounded-md hover:bg-white/10 text-slate-300 transition"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${refreshing ? "animate-spin text-cyan-300" : ""}`}
            />
          </button>
          <button
            onClick={() => switchMode(true)}
            title="切换简易小方块模式"
            className="p-1 rounded-md hover:bg-white/10 text-cyan-300 transition"
          >
            <ChevronUp className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={hideWidget}
            title="隐藏浮窗（左键托盘图标随时呼出）"
            className="p-1 rounded-md hover:bg-white/10 text-slate-400 transition"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Slim Total Asset Summary (also draggable!) */}
      <div
        onMouseDown={handleDragStart}
        className="px-3 py-2 cursor-move bg-gradient-to-br from-cyan-500/[0.08] via-transparent to-indigo-500/[0.08] border-b border-white/[0.06]"
      >
        <div className="flex items-baseline justify-between">
          <div className="text-xl font-bold font-mono tracking-tight text-white tabular-nums">
            {formatCny(summary.total_cny)}
          </div>
          <div className="text-[10px] text-slate-400 tabular-nums space-x-2">
            <span className="text-rose-300">{t.todayShort} -{formatCny(summary.today_spend_cny)}</span>
            <span className="text-indigo-300">{t.monthShort} -{formatCny(summary.month_spend_cny)}</span>
          </div>
        </div>
      </div>

      {/* Compact Providers List with Website Logo Avatars */}
      <div className="flex-1 overflow-y-auto px-2 py-1.5 space-y-1">
        {enabledProviders.map((p) => {
          const st = p.latest?.status;
          const isManual = p.adapter_type === "manual_external";
          return (
            <div
              key={p.id}
              title={buildTooltip(p)}
              className="group rounded-lg px-2 py-1.5 bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.04] transition flex items-center justify-between gap-2"
            >
              <div className="flex items-center gap-2 min-w-0">
                <SiteAvatar providerId={p.id} name={p.name} status={st} size="sm" />
                <div className="min-w-0">
                  <div className="text-[11px] font-medium text-slate-100 truncate">
                    {p.name}
                  </div>
                  <div className="text-[10px] text-slate-400 truncate tabular-nums">
                    {st === "unconfigured"
                      ? t.unconfiguredKey
                      : st === "error"
                        ? p.latest?.error_message || t.fetchFailed
                        : p.latest?.raw_balance !== null &&
                            p.latest?.raw_balance !== undefined
                          ? showRaw
                            ? p.conversion_mode === "points_only"
                              ? t.noCnyConv
                              : `≈ ${formatCny(p.latest.cny_balance)}`
                            : formatRaw(p.latest.raw_balance, p.unit_name)
                          : isManual
                            ? "Manual / CLI"
                            : t.waitingRefresh}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  onClick={toggleDisplayUnit}
                  title={t.defaultUnit}
                  className="text-xs font-mono font-semibold text-white hover:text-cyan-200 tabular-nums transition"
                >
                  {showRaw
                    ? formatRaw(p.latest?.raw_balance, p.unit_name)
                    : p.conversion_mode === "points_only"
                      ? t.pointsOnly
                      : formatCny(p.latest?.cny_balance)}
                </button>
                <button
                  onClick={() => switchMode(true, p.id)}
                  title={`简易小方块：仅盯「${p.name}」`}
                  className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-cyan-500/20 text-cyan-300 transition"
                >
                  <Crosshair className="w-3 h-3" />
                </button>
                {isManual && (
                  <button
                    onClick={() => setManualProvider(p)}
                    title="记一笔"
                    className="p-1 rounded bg-sky-500/15 hover:bg-sky-500/30 text-sky-300 transition"
                  >
                    <Edit3 className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Slim Footer */}
      <div className="px-3 py-1.5 border-t border-white/[0.06] flex items-center justify-between text-[10px] text-slate-400">
        <span className="tabular-nums">
          {formatShortTime(summary.last_sync_at)} · {settings.poll_interval_minutes}m
        </span>
        <div className="flex items-center gap-2">
          <button
            onClick={() => api.openDashboard()}
            className="text-slate-300 hover:text-white transition"
          >
            {t.dashboard}
          </button>
          <button
            onClick={() => switchMode(true)}
            className="text-cyan-300/90 hover:text-cyan-200 transition"
          >
            {t.miniMode}
          </button>
        </div>
      </div>

      {manualProvider && (
        <ManualEntryModal
          provider={manualProvider}
          lang={lang}
          onClose={() => setManualProvider(null)}
          onSaved={(updated) => {
            setBundle(updated);
            setManualProvider(null);
          }}
        />
      )}
    </div>
  );
};
