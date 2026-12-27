import React from "react";
import ReactDOM from "react-dom/client";
import "./index.css";
import { DashboardView } from "./components/DashboardView";
import { WidgetView } from "./components/WidgetView";

const params = new URLSearchParams(window.location.search);
const view = params.get("view") || "widget";

function renderApp(): React.ReactNode {
  if (view === "dashboard") return <DashboardView />;
  if (view === "widgets-preview") {
    return (
      <div
        className="h-full w-full p-8 flex flex-wrap items-start gap-8 overflow-auto"
        style={{
          background: "#121216 radial-gradient(circle at 28% 18%, #23232c 0%, #101014 72%)",
        }}
      >
        <div className="space-y-2.5">
          <div className="text-xs text-white/60">停靠栏 · 竖排（默认 / 贴左右边缘）</div>
          <div style={{ width: 248, height: 424 }}>
            <WidgetView previewCompact={false} previewDockEdge={null} />
          </div>
        </div>

        <div className="space-y-7">
          <div className="space-y-2.5">
            <div className="text-xs text-white/60">停靠栏 · 横排（贴顶部边缘自动切换）</div>
            <div style={{ width: 720, height: 76 }}>
              <WidgetView previewCompact={false} previewDockEdge="top" />
            </div>
          </div>

          <div className="flex flex-wrap gap-6">
            <div className="space-y-2.5">
              <div className="text-xs text-white/60">迷你模式 · 正常站点（滚轮切换）</div>
              <div style={{ width: 184, height: 70 }}>
                <WidgetView previewCompact={true} previewProviderId="p-star" />
              </div>
            </div>
            <div className="space-y-2.5">
              <div className="text-xs text-white/60">迷你模式 · 余额告急</div>
              <div style={{ width: 184, height: 70 }}>
                <WidgetView previewCompact={true} previewProviderId="p-backup" />
              </div>
            </div>
            <div className="space-y-2.5">
              <div className="text-xs text-white/60">迷你模式 · 总资产</div>
              <div style={{ width: 184, height: 70 }}>
                <WidgetView previewCompact={true} previewProviderId="all" />
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }
  return <WidgetView />;
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>{renderApp()}</React.StrictMode>
);
