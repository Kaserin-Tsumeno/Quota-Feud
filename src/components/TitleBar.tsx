import React, { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Minus, Plus, RefreshCw, Square, Copy, X } from "lucide-react";
import { getI18n, type Lang } from "../i18n";
import { isTauri } from "../tauriEnv";
import { Button } from "../ui/Button";
import { BrandMark } from "./site/SiteBadge";

interface Props {
  title: string;
  lang: Lang;
  refreshing: boolean;
  onAddProvider: () => void;
  onRefreshAll: () => void;
}

export const TitleBar: React.FC<Props> = ({
  title,
  lang,
  refreshing,
  onAddProvider,
  onRefreshAll,
}) => {
  const t = getI18n(lang);
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    if (!isTauri) return;
    const win = getCurrentWindow();
    win.isMaximized().then(setMaximized).catch(() => {});
    const unlisten = win.onResized(() => {
      win.isMaximized().then(setMaximized).catch(() => {});
    });
    return () => {
      unlisten.then((fn) => fn());
    };
  }, []);

  const startDrag = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest("button, input, a")) return;
    if (!isTauri) return;
    getCurrentWindow().startDragging().catch(() => {});
  };

  const toggleMaximize = () => {
    if (!isTauri) return;
    getCurrentWindow()
      .toggleMaximize()
      .then(() => getCurrentWindow().isMaximized().then(setMaximized))
      .catch(() => {});
  };

  const minimize = () => {
    if (!isTauri) return;
    getCurrentWindow().minimize().catch(() => {});
  };

  const close = () => {
    if (!isTauri) return;
    getCurrentWindow().close().catch(() => {});
  };

  return (
    <header
      onMouseDown={startDrag}
      onDoubleClick={(e) => {
        if ((e.target as HTMLElement).closest("button")) return;
        toggleMaximize();
      }}
      className="h-10 border-b border-line bg-bg flex items-center shrink-0 select-none"
    >
      {/* 左侧品牌区（与侧边栏同宽） */}
      <div className="w-[208px] h-full px-3.5 border-r border-line flex items-center gap-2.5 shrink-0">
        <BrandMark size={24} lang={lang} />
        <div className="text-sm font-semibold text-fg truncate">
          {t.brand}
          {lang === "zh" && <span className="ml-1.5 text-2xs font-normal text-fg-3">Quota Feud</span>}
        </div>
      </div>

      {/* 中间页名与可拖拽空白区 */}
      <div className="flex-1 min-w-0 px-5 flex items-center">
        <span className="text-sm font-medium text-fg truncate">{title}</span>
      </div>

      {/* 全局动作按钮 */}
      <div className="flex items-center gap-2 pr-2">
        <Button variant="secondary" size="sm" icon={<Plus />} onClick={onAddProvider}>
          {t.addProvider}
        </Button>
        <Button
          variant="primary"
          size="sm"
          icon={<RefreshCw />}
          loading={refreshing}
          onClick={onRefreshAll}
        >
          {refreshing ? t.syncing : t.refreshAll}
        </Button>
      </div>

      {/* Windows 风格窗口控制按钮 */}
      <div className="flex items-center h-full ml-1">
        <button
          type="button"
          onClick={minimize}
          title={t.winMinimize}
          className="w-11 h-full flex items-center justify-center text-fg-2 hover:bg-white/[0.06] hover:text-fg transition-colors"
        >
          <Minus className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={toggleMaximize}
          title={t.winMaximize}
          className="w-11 h-full flex items-center justify-center text-fg-2 hover:bg-white/[0.06] hover:text-fg transition-colors"
        >
          {maximized ? <Copy className="w-3 h-3" /> : <Square className="w-3 h-3" />}
        </button>
        <button
          type="button"
          onClick={close}
          title={t.winClose}
          className="w-11 h-full flex items-center justify-center text-fg-2 hover:bg-danger hover:text-white transition-colors"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </header>
  );
};
