import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  currentMonitor,
  getCurrentWindow,
  LogicalSize,
} from "@tauri-apps/api/window";
import {
  Edit3,
  EyeOff,
  Hash,
  LayoutDashboard,
  Maximize2,
  PanelLeft,
  PanelRight,
  PanelTop,
  Pin,
  RefreshCw,
} from "lucide-react";
import { api, formatMoney, formatRaw, formatShortTime } from "../api";
import { getI18n, normalizeLang, type I18n, type Lang } from "../i18n";
import { isTauri, listen } from "../tauriEnv";
import type { DashboardBundle, ProviderView } from "../types";
import { cn } from "../ui/cn";
import { ContextMenu, type MenuEntry } from "../ui/Menu";
import { ManualEntryModal } from "./ManualEntryModal";
import {
  fitAmountSizes,
  formatTotalAmount,
  normalizeNumberFormat,
  primaryAmount,
  subline,
  type NumberFormat,
} from "./site/display";
import { FuelCells } from "./site/FuelCells";
import { computeGauge } from "./site/gauge";
import { BrandMark, SiteBadge } from "./site/SiteBadge";

type DockEdge = "left" | "right" | "top" | null;

/** 精简瘦身后的迷你小方块尺寸（去掉多余外框空隙，内部空间紧凑清晰） */
const MINI_SIZE = { width: 184, height: 70 };
const DOCK_V_WIDTH = 248;
const DRAG_THRESHOLD_PX = 5;

function calcDockVHeight(count: number): number {
  if (count <= 0) return 182;
  return Math.min(444, Math.max(196, 112 + count * 51));
}

function calcDockHSize(count: number): { width: number; height: number } {
  const w = Math.min(780, Math.max(360, 168 + Math.max(1, count) * 124));
  return { width: w, height: 76 };
}

function buildTooltip(p: ProviderView, t: I18n): string {
  const proxy =
    p.proxy_mode === "direct"
      ? t.direct
      : p.proxy_mode === "system"
        ? t.systemProxy
        : p.proxy_url || t.customProxy;
  const lines = [`${p.name} (${proxy})`];
  if (p.latest?.raw_balance !== null && p.latest?.raw_balance !== undefined) {
    lines.push(`${t.detailBalance}: ${formatRaw(p.latest.raw_balance, p.unit_name)}`);
  }
  if (p.today_spend_cny > 0) {
    lines.push(`${t.detailTodaySpend}: -¥${p.today_spend_cny.toFixed(2)}`);
  }
  if (p.cycle_info) {
    lines.push(`${p.cycle_info.label} · ${p.cycle_info.next_reset_date}`);
  }
  if (p.latest?.error_message) {
    lines.push(`${t.detailError}: ${p.latest.error_message}`);
  }
  return lines.join("\n");
}

interface WidgetViewProps {
  /** 仅用于开发态浏览器预览强制切换形态 */
  previewCompact?: boolean;
  previewDockEdge?: DockEdge;
  previewProviderId?: string;
}

export const WidgetView: React.FC<WidgetViewProps> = ({
  previewCompact,
  previewDockEdge,
  previewProviderId,
}) => {
  const [bundle, setBundle] = useState<DashboardBundle | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [manualProvider, setManualProvider] = useState<ProviderView | null>(null);
  const [dockEdge, setDockEdge] = useState<DockEdge>(previewDockEdge ?? null);
  const [isPeekHidden, setIsPeekHidden] = useState(false);

  const programmaticMoveRef = useRef(false);
  const programmaticTimerRef = useRef<number | null>(null);
  const moveDebounceRef = useRef<number | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const isPointerInsideRef = useRef(false);
  const menuOpenRef = useRef(false);
  const initializedSizeRef = useRef(false);
  const dockEdgeRef = useRef<DockEdge>(previewDockEdge ?? null);
  const isPeekHiddenRef = useRef(false);
  const settingsRef = useRef({ edge_snap: true, edge_auto_hide: true, always_on_top: true });

  /** 区分「拖拽移动」与「点击空白处切换列表/迷你模式」 */
  const dragIntentRef = useRef<{
    x: number;
    y: number;
    dragging: boolean;
    focusProviderId?: string;
  } | null>(null);

  /** macOS 精密触控板与 Windows 鼠标滚轮通用累加防抖状态 */
  const wheelAccumRef = useRef(0);
  const lastWheelEventRef = useRef(0);
  const lastWheelSwitchRef = useRef(0);

  const syncEdgeWatcher = useCallback((edge: DockEdge, suspended: boolean) => {
    if (isTauri) {
      api.setWidgetEdgeState(edge, suspended).catch(() => {});
    }
  }, []);

  useEffect(() => {
    dockEdgeRef.current = dockEdge;
    syncEdgeWatcher(dockEdge, menuOpenRef.current || Boolean(manualProvider));
  }, [dockEdge, manualProvider, syncEdgeWatcher]);

  useEffect(() => {
    isPeekHiddenRef.current = isPeekHidden;
    if (isTauri) {
      api.setWidgetPeekState(isPeekHidden).catch(() => {});
    }
  }, [isPeekHidden]);

  const applyWindowSize = useCallback(async (compact: boolean, edge: DockEdge, count: number) => {
    if (!isTauri) return;
    try {
      const win = getCurrentWindow();
      const target = compact
        ? MINI_SIZE
        : edge === "top"
          ? calcDockHSize(count)
          : { width: DOCK_V_WIDTH, height: calcDockVHeight(count) };
      await win.setSize(new LogicalSize(target.width, target.height));
    } catch {
      // ignore
    }
  }, []);

  const load = useCallback(async () => {
    try {
      const data = await api.getBundle();
      setBundle(data);
      settingsRef.current = {
        edge_snap: data.settings.edge_snap,
        edge_auto_hide: data.settings.edge_auto_hide,
        always_on_top: data.settings.always_on_top,
      };
      if (isTauri) {
        const enabledCount = data.providers.filter((p) => p.enabled).length;
        if (!initializedSizeRef.current) {
          initializedSizeRef.current = true;
          await applyWindowSize(data.settings.widget_compact, dockEdgeRef.current, enabledCount);
          await getCurrentWindow().setAlwaysOnTop(data.settings.always_on_top);
        } else if (!data.settings.widget_compact) {
          await applyWindowSize(false, dockEdgeRef.current, enabledCount);
        }
      }
    } catch (e) {
      console.error("Failed to load bundle:", e);
    }
  }, [applyWindowSize]);

  useEffect(() => {
    load();
    const unlistenPromise = listen("balances-updated", () => {
      load();
    });
    return () => {
      unlistenPromise.then((fn) => fn());
    };
  }, [load]);

  /** 原生 100Hz easeOutQuart 丝滑滑动（支持中途打断反向回弹，复刻宣传片磁吸轨手感） */
  const animateWindowTo = useCallback(async (x: number, y: number, durationMs = 220) => {
    if (!isTauri) return;
    programmaticMoveRef.current = true;
    if (programmaticTimerRef.current) {
      window.clearTimeout(programmaticTimerRef.current);
      programmaticTimerRef.current = null;
    }
    try {
      await api.animateWidgetPosition(Math.round(x), Math.round(y), durationMs);
    } catch {
      // ignore
    } finally {
      programmaticTimerRef.current = window.setTimeout(() => {
        programmaticMoveRef.current = false;
      }, 180);
    }
  }, []);

  const slideToHiddenEdge = useCallback(async () => {
    if (!isTauri) return;
    const edge = dockEdgeRef.current;
    if (!edge || !settingsRef.current.edge_auto_hide || isPeekHiddenRef.current || menuOpenRef.current) {
      return;
    }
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
        await animateWindowTo(monRight - peek, pos.y, 200);
      } else if (edge === "left") {
        await animateWindowTo(monLeft - size.width + peek, pos.y, 200);
      } else if (edge === "top") {
        await animateWindowTo(pos.x, monTop - size.height + peek, 200);
      }
    } catch {
      // ignore
    }
  }, [animateWindowTo]);

  const snapToEdge = useCallback(
    async (forceEdge?: DockEdge | "none", animate = true) => {
      if (forceEdge === "none") {
        dockEdgeRef.current = null;
        setDockEdge(null);
        setIsPeekHidden(false);
        if (isTauri && bundle) {
          const cnt = bundle.providers.filter((p) => p.enabled).length;
          await applyWindowSize(bundle.settings.widget_compact, null, cnt);
          await getCurrentWindow()
            .setAlwaysOnTop(settingsRef.current.always_on_top)
            .catch(() => {});
        }
        return;
      }
      if (!isTauri) {
        if (forceEdge !== undefined) setDockEdge(forceEdge);
        return;
      }
      if (!forceEdge && !settingsRef.current.edge_snap) {
        setDockEdge(null);
        return;
      }
      try {
        const win = getCurrentWindow();
        const mon = await currentMonitor();
        if (!mon) return;
        const pos = await win.outerPosition();
        let size = await win.outerSize();
        const scale = mon.scaleFactor || 1;
        const monLeft = mon.position.x;
        const monRight = mon.position.x + mon.size.width;
        const monTop = mon.position.y;
        const monBottom = mon.position.y + mon.size.height;
        const threshold = Math.round(52 * scale);

        let edge: DockEdge = forceEdge ?? null;
        if (!edge) {
          const nearOrPastRight = pos.x + size.width >= monRight - threshold;
          const nearOrPastLeft = pos.x <= monLeft + threshold;
          const nearOrPastTop = pos.y <= monTop + threshold;
          if (nearOrPastRight) edge = "right";
          else if (nearOrPastLeft) edge = "left";
          else if (nearOrPastTop) edge = "top";
        }

        const prevEdge = dockEdgeRef.current;
        if ((prevEdge === "top") !== (edge === "top") && bundle && !bundle.settings.widget_compact) {
          const cnt = bundle.providers.filter((p) => p.enabled).length;
          await applyWindowSize(false, edge, cnt);
          size = await win.outerSize();
        }

        let targetX = Math.min(Math.max(pos.x, monLeft), monRight - size.width);
        let targetY = Math.min(
          Math.max(pos.y, monTop),
          monBottom - size.height - Math.round(48 * scale)
        );
        if (edge === "right") targetX = monRight - size.width;
        else if (edge === "left") targetX = monLeft;
        else if (edge === "top") targetY = monTop;

        dockEdgeRef.current = edge;
        setDockEdge(edge);
        isPeekHiddenRef.current = false;
        setIsPeekHidden(false);
        try {
          await win.setAlwaysOnTop(edge !== null ? true : settingsRef.current.always_on_top);
        } catch {
          // ignore
        }
        if (Math.abs(targetX - pos.x) > 1 || Math.abs(targetY - pos.y) > 1) {
          await animateWindowTo(targetX, targetY, animate ? 230 : 0);
        }

        if (edge && settingsRef.current.edge_auto_hide && !isPointerInsideRef.current && !menuOpenRef.current) {
          if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
          hideTimerRef.current = window.setTimeout(() => {
            if (!isPointerInsideRef.current && dockEdgeRef.current && !menuOpenRef.current) {
              slideToHiddenEdge();
            }
          }, 560);
        }
      } catch {
        // ignore
      }
    },
    [animateWindowTo, applyWindowSize, bundle, slideToHiddenEdge]
  );

  useEffect(() => {
    if (!isTauri) return;
    const win = getCurrentWindow();
    const unlistenMove = win.onMoved(() => {
      if (programmaticMoveRef.current || isPeekHiddenRef.current) return;
      if (moveDebounceRef.current) window.clearTimeout(moveDebounceRef.current);
      moveDebounceRef.current = window.setTimeout(() => {
        if (!isPeekHiddenRef.current && !programmaticMoveRef.current) snapToEdge(undefined, true);
      }, 150);
    });
    const unlistenReveal = listen("reveal-widget", () => {
      if (hideTimerRef.current) {
        window.clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
      if (dockEdgeRef.current) snapToEdge(dockEdgeRef.current, true);
      else setIsPeekHidden(false);
    });
    const unlistenHoverReveal = listen("edge-hover-reveal", () => {
      isPointerInsideRef.current = true;
      if (hideTimerRef.current) {
        window.clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
      if (dockEdgeRef.current && isPeekHiddenRef.current) {
        isPeekHiddenRef.current = false;
        setIsPeekHidden(false);
        snapToEdge(dockEdgeRef.current, true);
      }
    });
    const unlistenHoverHide = listen("edge-hover-hide", () => {
      isPointerInsideRef.current = false;
      if (
        dockEdgeRef.current &&
        settingsRef.current.edge_auto_hide &&
        !isPeekHiddenRef.current &&
        !menuOpenRef.current &&
        !programmaticMoveRef.current
      ) {
        slideToHiddenEdge();
      }
    });
    return () => {
      if (moveDebounceRef.current) window.clearTimeout(moveDebounceRef.current);
      unlistenMove.then((fn) => fn());
      unlistenReveal.then((fn) => fn());
      unlistenHoverReveal.then((fn) => fn());
      unlistenHoverHide.then((fn) => fn());
    };
  }, [slideToHiddenEdge, snapToEdge]);

  const revealFromHiddenEdge = useCallback(async () => {
    if (hideTimerRef.current) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    const edge = dockEdgeRef.current;
    if (!edge || !isPeekHiddenRef.current) return;
    isPeekHiddenRef.current = false;
    setIsPeekHidden(false);
    await snapToEdge(edge, true);
  }, [snapToEdge]);

  const handleMouseEnter = () => {
    isPointerInsideRef.current = true;
    revealFromHiddenEdge();
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    isPointerInsideRef.current = true;
    if (isPeekHiddenRef.current) {
      revealFromHiddenEdge();
      return;
    }
    const intent = dragIntentRef.current;
    if (intent && !intent.dragging) {
      if ((e.buttons & 1) === 0) {
        dragIntentRef.current = null;
        return;
      }
      const dist = Math.hypot(e.screenX - intent.x, e.screenY - intent.y);
      if (dist >= DRAG_THRESHOLD_PX) {
        intent.dragging = true;
        if (isTauri) {
          syncEdgeWatcher(dockEdgeRef.current, true);
          api.cancelWidgetAnimation().catch(() => {});
          getCurrentWindow().startDragging().catch(() => {});
          window.setTimeout(() => {
            syncEdgeWatcher(dockEdgeRef.current, menuOpenRef.current || Boolean(manualProvider));
          }, 450);
        }
      }
    }
  };

  const handleMouseLeave = () => {
    isPointerInsideRef.current = false;
    if (dragIntentRef.current && !dragIntentRef.current.dragging) {
      dragIntentRef.current = null;
    }
    if (!dockEdgeRef.current || !settingsRef.current.edge_auto_hide || manualProvider || menuOpenRef.current) {
      return;
    }
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    hideTimerRef.current = window.setTimeout(() => {
      if (!isPointerInsideRef.current && !menuOpenRef.current) {
        slideToHiddenEdge();
      }
    }, 380);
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

  const enabledProviders = useMemo(
    () => (bundle?.providers ?? []).filter((p) => p.enabled),
    [bundle?.providers]
  );

  const switchMode = useCallback(
    async (nextCompact: boolean, focusProviderId?: string) => {
      if (!bundle) return;
      const patch: Record<string, unknown> = { widget_compact: nextCompact };
      if (focusProviderId !== undefined) patch.mini_provider_id = focusProviderId;
      await api.updateSettings(patch);
      await applyWindowSize(nextCompact, dockEdgeRef.current, enabledProviders.length);
      if (dockEdgeRef.current) {
        window.setTimeout(() => snapToEdge(dockEdgeRef.current, true), 40);
      }
      await load();
    },
    [applyWindowSize, bundle, enabledProviders.length, load, snapToEdge]
  );

  /** 在非交互空白区域按下：移动超过阈值则拖拽窗口，轻点松开则切换列表/迷你模式 */
  const handleSurfaceMouseDown = (e: React.MouseEvent, focusProviderId?: string) => {
    if (e.button !== 0) return;
    if (isPeekHiddenRef.current) {
      e.preventDefault();
      revealFromHiddenEdge();
      return;
    }
    if ((e.target as HTMLElement).closest("button, a, input, [data-no-drag]")) return;
    if (hideTimerRef.current) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    dragIntentRef.current = {
      x: e.screenX,
      y: e.screenY,
      dragging: false,
      focusProviderId,
    };
  };

  const handleSurfaceMouseUp = (e: React.MouseEvent, currentCompact: boolean) => {
    const intent = dragIntentRef.current;
    dragIntentRef.current = null;
    if (!intent || intent.dragging || e.button !== 0 || isPeekHiddenRef.current) return;
    if ((e.target as HTMLElement).closest("button, a, input, [data-no-drag]")) return;
    const dist = Math.hypot(e.screenX - intent.x, e.screenY - intent.y);
    if (dist < DRAG_THRESHOLD_PX) {
      if (currentCompact) {
        switchMode(false);
      } else {
        switchMode(true, intent.focusProviderId);
      }
    }
  };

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

  const cycleNumberFormat = async () => {
    if (!bundle) return;
    const cur = normalizeNumberFormat(bundle.settings.widget_number_format);
    const next: NumberFormat = cur === "wan" ? "k" : cur === "k" ? "full" : "wan";
    await api.updateSettings({ widget_number_format: next });
    await load();
  };

  const togglePin = async () => {
    if (!bundle) return;
    await api.updateSettings({ always_on_top: !bundle.settings.always_on_top });
    await load();
  };

  const toggleAutoHide = async () => {
    if (!bundle) return;
    await api.updateSettings({ edge_auto_hide: !bundle.settings.edge_auto_hide });
    await load();
  };

  const hideWidget = async () => {
    if (!isTauri) return;
    try {
      await getCurrentWindow().hide();
    } catch {
      // ignore
    }
  };

  const handleMiniWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const now = Date.now();
    if (now - lastWheelEventRef.current > 240) {
      wheelAccumRef.current = 0;
    }
    lastWheelEventRef.current = now;

    // 320ms 冷却锁：彻底吸收 macOS 触控板惯性余波，轻滑一次只稳切 1 站
    if (now - lastWheelSwitchRef.current < 320) {
      wheelAccumRef.current = 0;
      return;
    }

    const delta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
    if (delta === 0) return;

    if (wheelAccumRef.current !== 0 && Math.sign(delta) !== Math.sign(wheelAccumRef.current)) {
      wheelAccumRef.current = 0;
    }
    wheelAccumRef.current += delta;

    if (Math.abs(wheelAccumRef.current) >= 42) {
      const dir = wheelAccumRef.current > 0 ? 1 : -1;
      wheelAccumRef.current = 0;
      lastWheelSwitchRef.current = now;
      cycleMiniProvider(dir);
    }
  };

  const openNativeMenu = useCallback(async (e?: React.MouseEvent) => {
    if (!isTauri) return;
    e?.preventDefault();
    e?.stopPropagation();
    menuOpenRef.current = true;
    syncEdgeWatcher(dockEdgeRef.current, true);
    if (hideTimerRef.current) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    try {
      await api.showWidgetContextMenu(dockEdgeRef.current);
    } catch (err) {
      console.error("Failed to open native menu:", err);
    } finally {
      window.setTimeout(() => {
        menuOpenRef.current = false;
        syncEdgeWatcher(dockEdgeRef.current, false);
      }, 220);
    }
  }, [syncEdgeWatcher]);

  // 监听原生浮窗右键菜单点击事件
  const menuActionRef = useRef<(action: string) => void>(() => {});
  useEffect(() => {
    if (!isTauri) return;
    const unlisten = listen<string>("widget-menu-action", (ev) => {
      menuActionRef.current(ev.payload);
    });
    return () => {
      unlisten.then((fn) => fn());
    };
  }, []);

  const opacity = bundle?.settings.widget_opacity ?? 0.96;
  const bgStyle: React.CSSProperties = {
    backgroundColor: `rgba(18, 18, 21, ${opacity})`,
  };
  /** 仅在浏览器预览时显示外部 CSS 阴影；桌面原生透明窗口 100% 撑满时加外部阴影会被裁成灰角 */
  const frameShadow = isTauri ? "" : "shadow-float";

  if (!bundle) {
    return (
      <div
        style={bgStyle}
        className="h-full w-full rounded-[14px] border border-line-2 flex items-center justify-center text-xs text-fg-3"
      >
        …
      </div>
    );
  }

  const { summary, settings } = bundle;
  const lang: Lang = normalizeLang(settings.language);
  const t = getI18n(lang);
  const showRaw = settings.widget_display_unit === "raw";
  const numFmt: NumberFormat = normalizeNumberFormat(settings.widget_number_format);
  const compact = previewCompact ?? settings.widget_compact;
  const activeDockEdge = previewDockEdge !== undefined ? previewDockEdge : dockEdge;

  /** 贴边微光拉手：带平滑淡入淡出过渡 */
  const peekHandleOverlay = activeDockEdge && (
    <div
      className={cn(
        "pointer-events-none absolute z-30 flex items-center justify-center transition-opacity duration-200 ease-out",
        isPeekHidden ? "opacity-100" : "opacity-0",
        activeDockEdge === "right"
          ? "left-0 top-0 bottom-0 w-3.5"
          : activeDockEdge === "left"
            ? "right-0 top-0 bottom-0 w-3.5"
            : "bottom-0 left-0 right-0 h-3.5"
      )}
    >
      <div
        className={cn(
          "rounded-full bg-amber shadow-[0_0_10px_rgba(245,165,36,0.95)]",
          activeDockEdge === "top" ? "h-1 w-10" : "w-1 h-9"
        )}
      />
    </div>
  );

  /** 内容平滑显隐 + 贴边方向微位移，与原生窗口缓动叠加出丝滑滑轨质感 */
  const contentAnimClass = cn(
    "transition-all duration-200 ease-out",
    isPeekHidden &&
      (activeDockEdge === "right"
        ? "opacity-0 translate-x-2"
        : activeDockEdge === "left"
          ? "opacity-0 -translate-x-2"
          : activeDockEdge === "top"
            ? "opacity-0 -translate-y-1.5"
            : "opacity-0")
  );

  const numFmtLabel =
    numFmt === "k" ? t.numFmtKShort : numFmt === "full" ? t.numFmtFullShort : t.numFmtWanShort;

  /** 浏览器预览回退菜单：与原生右键菜单严格保持一致（常用项置顶） */
  const menuEntries: MenuEntry[] = [
    {
      label: t.refresh,
      icon: <RefreshCw />,
      onSelect: handleRefresh,
    },
    {
      label: t.dashboard,
      icon: <LayoutDashboard />,
      onSelect: () => api.openDashboard(),
    },
    {
      label: t.widgetMenuHide,
      icon: <EyeOff />,
      onSelect: hideWidget,
    },
    { type: "separator" },
    {
      type: "check",
      label: t.dockMode,
      checked: !compact,
      onSelect: () => switchMode(false),
    },
    {
      type: "check",
      label: t.miniMode,
      checked: compact,
      onSelect: () => switchMode(true),
    },
    { type: "separator" },
    {
      label: `${t.widgetMenuDisplay}：${showRaw ? t.widgetMenuRaw : t.widgetMenuCny}`,
      hint: showRaw ? t.unitCnyShort : t.unitRawShort,
      onSelect: toggleDisplayUnit,
    },
    {
      label: `${t.widgetMenuNumFmt}：${numFmtLabel}`,
      icon: <Hash />,
      onSelect: cycleNumberFormat,
    },
    {
      type: "check",
      label: t.widgetMenuPin,
      icon: <Pin />,
      checked: settings.always_on_top,
      onSelect: togglePin,
    },
    {
      type: "check",
      label: t.widgetMenuAutoHide,
      checked: settings.edge_auto_hide,
      onSelect: toggleAutoHide,
    },
    { type: "separator" },
    {
      label: t.widgetMenuSnapRight,
      icon: <PanelRight />,
      onSelect: () => snapToEdge("right", true),
    },
    {
      label: t.widgetMenuSnapLeft,
      icon: <PanelLeft />,
      onSelect: () => snapToEdge("left", true),
    },
    {
      label: t.widgetMenuSnapTop,
      icon: <PanelTop />,
      onSelect: () => snapToEdge("top", true),
    },
    ...(activeDockEdge
      ? [
          {
            label: t.widgetMenuUndock,
            onSelect: () => snapToEdge("none"),
          } as MenuEntry,
        ]
      : []),
  ];

  const onMenuOpenChange = (open: boolean) => {
    menuOpenRef.current = open;
    if (open && hideTimerRef.current) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  };

  menuActionRef.current = (action: string) => {
    switch (action) {
      case "w_mode_dock":
        switchMode(false);
        break;
      case "w_mode_mini":
        switchMode(true);
        break;
      case "w_toggle_unit":
        toggleDisplayUnit();
        break;
      case "w_cycle_num_fmt":
        cycleNumberFormat();
        break;
      case "w_toggle_pin":
        togglePin();
        break;
      case "w_toggle_autohide":
        toggleAutoHide();
        break;
      case "w_snap_right":
        snapToEdge("right", true);
        break;
      case "w_snap_left":
        snapToEdge("left", true);
        break;
      case "w_snap_top":
        snapToEdge("top", true);
        break;
      case "w_undock":
        snapToEdge("none");
        break;
      case "w_refresh":
        handleRefresh();
        break;
      case "w_dashboard":
        api.openDashboard();
        break;
      case "w_hide":
        hideWidget();
        break;
    }
  };

  /** 桌面原生环境用系统弹出菜单；浏览器预览保留 Radix 菜单 */
  const wrapMenu = (content: React.ReactElement) =>
    isTauri ? (
      React.cloneElement(content, {
        onContextMenu: (e: React.MouseEvent) => {
          openNativeMenu(e);
        },
      })
    ) : (
      <ContextMenu entries={menuEntries} onOpenChange={onMenuOpenChange}>
        {content}
      </ContextMenu>
    );

  /** 边栏展开按钮：用斜向放大箭头直接打开完整面板，不再和右键菜单冲突 */
  const renderExpandButton = () => (
    <button
      type="button"
      onClick={() => api.openDashboard()}
      title={t.expandDashboard}
      className="w-6 h-6 rounded-md flex items-center justify-center text-fg-2 hover:text-amber hover:bg-white/[0.08] transition-colors"
    >
      <Maximize2 className="w-3.5 h-3.5" />
    </button>
  );

  /* =========================================================================
   * 1. 迷你模式 (184 × 70)：紧致瘦身外框 + 自适应单行数字缩放 + 轻点空白展回列表
   * ========================================================================= */
  if (compact) {
    const miniOptions = ["all", ...enabledProviders.map((p) => p.id)];
    const targetId = previewProviderId ?? settings.mini_provider_id ?? "all";
    const selectedProvider =
      targetId !== "all" ? enabledProviders.find((p) => p.id === targetId) ?? null : null;
    const activeIdx = Math.max(0, miniOptions.indexOf(selectedProvider ? selectedProvider.id : "all"));

    const gauge = selectedProvider
      ? computeGauge(selectedProvider)
      : {
          ratio: null,
          tone: "amber" as const,
          broken: false,
          low: false,
        };

    const amt = selectedProvider
      ? primaryAmount(selectedProvider, showRaw, lang, numFmt)
      : formatTotalAmount(summary.total_cny, numFmt);

    const displayName = selectedProvider ? selectedProvider.name : t.allAssets;
    const sizes = fitAmountSizes(amt, "mini");

    return wrapMenu(
      <div
        style={bgStyle}
        title={
          selectedProvider
            ? buildTooltip(selectedProvider, t)
            : `${t.allAssets} ¥${formatMoney(summary.total_cny)}`
        }
        onMouseDown={(e) => handleSurfaceMouseDown(e)}
        onMouseUp={(e) => handleSurfaceMouseUp(e, true)}
        onMouseEnter={handleMouseEnter}
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
        onWheel={handleMiniWheel}
        className={cn(
          "relative h-full w-full rounded-[14px] border flex items-center px-2.5 overflow-hidden cursor-pointer select-none transition-colors duration-200",
          frameShadow,
          isPeekHidden ? "border-amber/60" : "border-line-2"
        )}
      >
        {peekHandleOverlay}

        <div className={cn("flex items-center gap-2.5 w-full min-w-0", contentAnimClass)}>
          <div className="flex flex-col items-center gap-1 shrink-0">
            {selectedProvider ? (
              <>
                <SiteBadge
                  providerId={selectedProvider.id}
                  name={selectedProvider.name}
                  size={36}
                  dim={gauge.broken}
                  alert={gauge.broken}
                />
                <FuelCells gauge={gauge} width={36} height={3.5} gap={1.5} />
              </>
            ) : (
              <BrandMark size={38} lang={lang} />
            )}
          </div>

          <div className="min-w-0 flex-1">
            <div className="text-[11px] leading-[14px] text-fg-2 truncate">{displayName}</div>
            <button
              type="button"
              onClick={toggleDisplayUnit}
              style={{ fontSize: `${sizes.valuePx}px` }}
              className={cn(
                "num font-semibold leading-[1.18] text-left max-w-full inline-flex items-baseline whitespace-nowrap mt-0.5 transition-opacity hover:opacity-85",
                gauge.low ? "text-danger" : amt.empty ? "text-fg-3" : "text-fg"
              )}
            >
              {amt.symbol && (
                <span
                  style={{ fontSize: `${sizes.symbolPx}px` }}
                  className={cn("mr-0.5", gauge.low ? "text-danger/70" : "text-fg-2")}
                >
                  {amt.symbol}
                </span>
              )}
              <span>{amt.value}</span>
              {amt.unit && (
                <span
                  style={{ fontSize: `${sizes.unitPx}px` }}
                  className={cn(
                    "font-normal tracking-normal ml-0.5",
                    gauge.low ? "text-danger/75" : "text-fg-2"
                  )}
                >
                  {amt.unit}
                </span>
              )}
            </button>
            <div className="flex items-center gap-[3px] mt-1">
              {miniOptions.slice(0, 9).map((id, i) => (
                <i
                  key={id}
                  className={cn(
                    "h-[3.5px] rounded-full transition-all",
                    i === activeIdx ? "w-2.5 bg-amber" : "w-1 bg-white/[0.18]"
                  )}
                />
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  /* =========================================================================
   * 2. 停靠栏模式 · 横排（贴屏幕顶部边缘时自动横排）
   * ========================================================================= */
  if (activeDockEdge === "top") {
    const totalAmt = formatTotalAmount(summary.total_cny, numFmt);
    return wrapMenu(
      <div
        style={bgStyle}
        onMouseDown={(e) => handleSurfaceMouseDown(e)}
        onMouseUp={(e) => handleSurfaceMouseUp(e, false)}
        onMouseEnter={handleMouseEnter}
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
        className={cn(
          "relative h-full w-full rounded-2xl border flex items-center overflow-hidden text-fg select-none transition-colors duration-200",
          frameShadow,
          isPeekHidden ? "border-amber/60" : "border-line-2"
        )}
      >
        {peekHandleOverlay}
        <div className={cn("flex items-center w-full h-full min-w-0", contentAnimClass)}>
          <div className="px-3.5 py-2 border-r border-line shrink-0 cursor-pointer">
            <div className="text-2xs text-fg-3">{t.allAssets}</div>
            <div className="num text-[17px] font-semibold leading-tight mt-0.5 whitespace-nowrap">
              <span className="text-xs text-fg-2 mr-0.5">{totalAmt.symbol}</span>
              {totalAmt.value}
            </div>
          </div>

          <div className="flex-1 min-w-0 flex items-center gap-1 px-2 overflow-x-auto">
            {enabledProviders.map((p) => {
              const g = computeGauge(p);
              const a = primaryAmount(p, showRaw, lang, numFmt);
              const sz = fitAmountSizes(a, "dockH");
              return (
                <button
                  key={p.id}
                  type="button"
                  title={buildTooltip(p, t)}
                  onClick={() => switchMode(true, p.id)}
                  className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-white/[0.06] shrink-0 text-left transition-colors"
                >
                  <div className="flex flex-col items-center gap-1">
                    <SiteBadge providerId={p.id} name={p.name} size={28} dim={g.broken} alert={g.broken} />
                    <FuelCells gauge={g} width={28} height={3} gap={1.5} />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-fg truncate max-w-[74px]">{p.name}</div>
                    <div
                      style={{ fontSize: `${sz.valuePx}px` }}
                      className={cn(
                        "num font-semibold whitespace-nowrap",
                        g.low ? "text-danger" : a.empty ? "text-fg-3" : "text-fg"
                      )}
                    >
                      {a.symbol && <span style={{ fontSize: `${sz.symbolPx}px` }}>{a.symbol}</span>}
                      {a.value}
                      {a.unit && (
                        <span
                          style={{ fontSize: `${sz.unitPx}px` }}
                          className="font-normal text-fg-2 ml-0.5"
                        >
                          {a.unit}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="px-2 border-l border-line flex flex-col items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={handleRefresh}
              title={t.refresh}
              className="w-6 h-6 rounded-md flex items-center justify-center text-fg-2 hover:text-fg hover:bg-white/[0.08]"
            >
              <RefreshCw className={cn("w-3.5 h-3.5", refreshing && "animate-spin text-amber")} />
            </button>
            {renderExpandButton()}
          </div>
        </div>
      </div>
    );
  }

  /* =========================================================================
   * 3. 停靠栏模式 · 竖排（默认与贴左/右边缘；轻点空白即切迷你模式，右下改为放大展开面板）
   * ========================================================================= */
  const totalAmt = formatTotalAmount(summary.total_cny, numFmt);

  return wrapMenu(
    <div
      style={bgStyle}
      onMouseDown={(e) => handleSurfaceMouseDown(e)}
      onMouseUp={(e) => handleSurfaceMouseUp(e, false)}
      onMouseEnter={handleMouseEnter}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      className={cn(
        "relative h-full w-full rounded-2xl border flex flex-col overflow-hidden text-fg select-none transition-colors duration-200",
        frameShadow,
        isPeekHidden ? "border-amber/60" : "border-line-2"
      )}
    >
      {peekHandleOverlay}

      <div className={cn("flex flex-col flex-1 min-h-0", contentAnimClass)}>
        {/* 顶部总资产（轻点空白切迷你模式，按住拖动移动窗口） */}
        <div className="px-3.5 py-2.5 border-b border-line flex items-end justify-between cursor-pointer shrink-0">
          <div>
            <div className="text-2xs text-fg-3">{t.allAssets}</div>
            <div className="num text-[21px] font-semibold leading-tight mt-0.5 whitespace-nowrap">
              <span className="text-sm text-fg-2 mr-0.5">{totalAmt.symbol}</span>
              {totalAmt.value}
            </div>
          </div>
          <div className="text-2xs text-fg-2 text-right leading-[1.55]">
            <div>
              {t.todayShort}{" "}
              <span className="num text-fg font-medium">-{formatMoney(summary.today_spend_cny)}</span>
            </div>
            <div>
              {t.monthShort}{" "}
              <span className="num text-fg font-medium">-{formatMoney(summary.month_spend_cny)}</span>
            </div>
          </div>
        </div>

        {/* 站点停靠列表 */}
        <div className="flex-1 min-h-0 overflow-y-auto p-1.5 space-y-0.5">
          {enabledProviders.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center py-6 px-3 text-center">
              <div className="text-xs text-fg-3">{t.emptySitesTitle}</div>
              <button
                type="button"
                onClick={() => api.openDashboard("providers")}
                className="mt-2 px-2.5 py-1 rounded-md bg-amber text-amber-ink text-xs font-semibold hover:brightness-110"
              >
                {t.addProvider}
              </button>
            </div>
          ) : (
            enabledProviders.map((p) => {
              const g = computeGauge(p);
              const a = primaryAmount(p, showRaw, lang, numFmt);
              const sub = subline(p, showRaw, t, lang, numFmt);
              const sz = fitAmountSizes(a, "dock");
              const isManual = p.adapter_type === "manual_external";
              return (
                <div
                  key={p.id}
                  title={buildTooltip(p, t)}
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    handleSurfaceMouseDown(e, p.id);
                  }}
                  onMouseUp={(e) => {
                    e.stopPropagation();
                    handleSurfaceMouseUp(e, false);
                  }}
                  className="group flex items-center gap-2 px-2 py-[7px] rounded-[9px] hover:bg-white/[0.05] transition-colors cursor-pointer"
                >
                  <div className="flex flex-col items-center gap-1 shrink-0">
                    <SiteBadge providerId={p.id} name={p.name} size={30} dim={g.broken} alert={g.broken} />
                    <FuelCells gauge={g} width={30} height={4} gap={2} />
                  </div>
                  <div className="min-w-[68px] flex-1 overflow-hidden">
                    <div className="text-[13px] font-medium text-fg truncate leading-snug">{p.name}</div>
                    <div
                      className={cn(
                        "text-2xs truncate leading-snug mt-0.5",
                        sub.tone === "red" ? "text-danger" : "text-fg-3"
                      )}
                    >
                      {sub.text}
                    </div>
                  </div>
                  <div className="shrink-0 flex items-center gap-1">
                    {isManual && (
                      <button
                        type="button"
                        onClick={() => setManualProvider(p)}
                        title={t.logEntry}
                        className="opacity-0 group-hover:opacity-100 w-5 h-5 rounded-md flex items-center justify-center text-fg-2 hover:text-amber hover:bg-white/[0.08] transition-opacity"
                      >
                        <Edit3 className="w-3 h-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={toggleDisplayUnit}
                      style={{ fontSize: `${sz.valuePx}px` }}
                      className={cn(
                        "num font-semibold text-right leading-none whitespace-nowrap transition-opacity hover:opacity-80",
                        g.low ? "text-danger" : a.empty ? "text-fg-3 font-normal" : "text-fg"
                      )}
                    >
                      {a.symbol && (
                        <span
                          style={{ fontSize: `${sz.symbolPx}px` }}
                          className={cn("mr-0.5", g.low ? "text-danger/75" : "text-fg-2")}
                        >
                          {a.symbol}
                        </span>
                      )}
                      {a.value}
                      {a.unit && (
                        <span
                          style={{ fontSize: `${sz.unitPx}px` }}
                          className="font-normal text-fg-2 ml-0.5"
                        >
                          {a.unit}
                        </span>
                      )}
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* 底部极简栏：同步时间 + 刷新 + 放大展开完整面板 */}
        <div className="px-3 py-[7px] border-t border-line flex items-center justify-between text-2xs text-fg-3 shrink-0 cursor-pointer">
          <span className="num truncate">
            {t.widgetSyncMeta(formatShortTime(summary.last_sync_at, t.notSyncedYet), settings.poll_interval_minutes)}
          </span>
          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={handleRefresh}
              title={t.refresh}
              className="w-6 h-6 rounded-md flex items-center justify-center text-fg-2 hover:text-fg hover:bg-white/[0.08] transition-colors"
            >
              <RefreshCw className={cn("w-3.5 h-3.5", refreshing && "animate-spin text-amber")} />
            </button>
            {renderExpandButton()}
          </div>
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
