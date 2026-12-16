import React from "react";
import ReactDOM from "react-dom/client";
import "./index.css";
import { WidgetView } from "./components/WidgetView";
import { DashboardView } from "./components/DashboardView";

const params = new URLSearchParams(window.location.search);
const view = params.get("view") || "widget";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    {view === "dashboard" ? <DashboardView /> : <WidgetView />}
  </React.StrictMode>
);
