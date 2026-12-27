pub mod adapters;
pub mod core;
pub mod models;
pub mod security;
pub mod storage;

use crate::adapters::all_adapter_schemas;
use crate::core::autostart::set_autostart;
use crate::core::converter::fetch_live_usd_cny;
use crate::core::engine::{
    apply_manual_balance, export_sanitized_providers, poll_all_providers, poll_provider,
    test_provider_input, AlertNotification,
};
use crate::core::exporter::{export_csv, export_xlsx};
use crate::core::favicon::{fetch_provider_favicon, try_fetch_image, validate_custom_icon};
use crate::core::http_client::build_client;
use crate::core::formula::eval_provider_formula;
use crate::models::{
    AdapterSchema, AnalyticsResult, AppSettings, DashboardBundle, LedgerEntry, LedgerQuery,
    ManualAdjustInput, ProviderInput, TestConnectionResult,
};
use crate::storage::db::Database;
use serde::Deserialize;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, State, WindowEvent};
use tauri_plugin_notification::NotificationExt;
use tokio::time::{sleep, Duration, Instant};

pub struct AppState {
    pub db: Database,
    pub widget_peek_hidden: AtomicBool,
    pub widget_anim_gen: AtomicU64,
    pub widget_dock_edge: Mutex<Option<String>>,
    pub widget_hover_suspended: AtomicBool,
}

const EMBEDDED_AGENT_GUIDE_ZH: &str = include_str!("../../docs/agent/AGENT_GUIDE.zh-CN.md");
const EMBEDDED_AGENT_GUIDE_EN: &str = include_str!("../../docs/agent/AGENT_GUIDE.md");

fn emit_refresh(app: &AppHandle) {
    let _ = app.emit("balances-updated", ());
}

fn dispatch_alerts(app: &AppHandle, db: &Database, alerts: Vec<AlertNotification>) {
    let settings = db.get_app_settings();
    if !settings.notifications_enabled {
        return;
    }
    for alert in alerts {
        let _ = app
            .notification()
            .builder()
            .title(&alert.title)
            .body(&alert.body)
            .show();
    }
}

#[tauri::command]
fn get_dashboard_bundle(state: State<'_, AppState>) -> Result<DashboardBundle, String> {
    let (summary, providers) = state
        .db
        .build_provider_views()
        .map_err(|e| e.to_string())?;
    let settings = state.db.get_app_settings();
    Ok(DashboardBundle {
        summary,
        providers,
        settings,
    })
}

#[tauri::command]
fn get_adapter_schemas() -> Vec<AdapterSchema> {
    all_adapter_schemas()
}

#[tauri::command]
async fn save_provider(
    app: AppHandle,
    state: State<'_, AppState>,
    input: ProviderInput,
) -> Result<DashboardBundle, String> {
    let provider = state
        .db
        .upsert_provider(input)
        .map_err(|e| e.to_string())?;
    if provider.enabled {
        if let Ok(Some(alert)) = poll_provider(&state.db, &provider).await {
            dispatch_alerts(&app, &state.db, vec![alert]);
        }
    }
    emit_refresh(&app);
    get_dashboard_bundle(state)
}

#[tauri::command]
fn delete_provider(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<DashboardBundle, String> {
    state.db.delete_provider(&id).map_err(|e| e.to_string())?;
    emit_refresh(&app);
    get_dashboard_bundle(state)
}

#[tauri::command]
async fn test_provider(
    state: State<'_, AppState>,
    input: ProviderInput,
) -> Result<TestConnectionResult, String> {
    test_provider_input(&state.db, input)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn refresh_all(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<DashboardBundle, String> {
    let alerts = poll_all_providers(&state.db)
        .await
        .map_err(|e| e.to_string())?;
    dispatch_alerts(&app, &state.db, alerts);
    emit_refresh(&app);
    get_dashboard_bundle(state)
}

#[tauri::command]
async fn refresh_provider(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<DashboardBundle, String> {
    let p = state
        .db
        .get_provider(&id)
        .map_err(|e| e.to_string())?
        .ok_or_else(|| format!("找不到站点: {id}"))?;
    let alert = poll_provider(&state.db, &p)
        .await
        .map_err(|e| e.to_string())?;
    if let Some(a) = alert {
        dispatch_alerts(&app, &state.db, vec![a]);
    }
    emit_refresh(&app);
    get_dashboard_bundle(state)
}

#[tauri::command]
fn submit_manual_balance(
    app: AppHandle,
    state: State<'_, AppState>,
    input: ManualAdjustInput,
) -> Result<DashboardBundle, String> {
    let alert = apply_manual_balance(&state.db, input).map_err(|e| e.to_string())?;
    if let Some(a) = alert {
        dispatch_alerts(&app, &state.db, vec![a]);
    }
    emit_refresh(&app);
    get_dashboard_bundle(state)
}

#[tauri::command]
fn query_ledger(
    state: State<'_, AppState>,
    query: LedgerQuery,
) -> Result<Vec<LedgerEntry>, String> {
    state.db.query_ledger(&query).map_err(|e| e.to_string())
}

#[tauri::command]
fn update_ledger_entry(
    app: AppHandle,
    state: State<'_, AppState>,
    id: i64,
    entry_type: Option<String>,
    tag: String,
    note: String,
) -> Result<(), String> {
    state
        .db
        .update_ledger_entry(id, entry_type.as_deref(), &tag, &note)
        .map_err(|e| e.to_string())?;
    emit_refresh(&app);
    Ok(())
}

#[tauri::command]
fn delete_ledger_entry(
    app: AppHandle,
    state: State<'_, AppState>,
    id: i64,
) -> Result<(), String> {
    state
        .db
        .delete_ledger_entry(id)
        .map_err(|e| e.to_string())?;
    emit_refresh(&app);
    Ok(())
}

#[tauri::command]
fn get_analytics(
    state: State<'_, AppState>,
    granularity: String,
    days: i64,
    provider_id: Option<String>,
) -> Result<AnalyticsResult, String> {
    state
        .db
        .get_analytics(&granularity, days, provider_id.as_deref())
        .map_err(|e| e.to_string())
}

#[derive(Debug, Deserialize)]
pub struct SettingsPatch {
    pub language: Option<String>,
    pub poll_interval_minutes: Option<u64>,
    pub polling_paused: Option<bool>,
    pub always_on_top: Option<bool>,
    pub widget_opacity: Option<f64>,
    pub widget_compact: Option<bool>,
    pub mini_provider_id: Option<String>,
    pub widget_display_unit: Option<String>,
    pub widget_number_format: Option<String>,
    pub edge_snap: Option<bool>,
    pub edge_auto_hide: Option<bool>,
    pub autostart: Option<bool>,
    pub default_proxy_url: Option<String>,
    pub fx_mode: Option<String>,
    pub manual_usd_cny: Option<f64>,
    pub notifications_enabled: Option<bool>,
}

#[tauri::command]
fn update_settings(
    app: AppHandle,
    state: State<'_, AppState>,
    patch: SettingsPatch,
) -> Result<AppSettings, String> {
    if let Some(v) = patch.language {
        let normalized = if v == "en" { "en" } else { "zh" };
        state
            .db
            .set_setting("language", normalized)
            .map_err(|e| e.to_string())?;
    }
    if let Some(v) = patch.poll_interval_minutes {
        state
            .db
            .set_setting("poll_interval_minutes", &v.clamp(1, 1440).to_string())
            .map_err(|e| e.to_string())?;
    }
    if let Some(v) = patch.polling_paused {
        state
            .db
            .set_setting("polling_paused", if v { "true" } else { "false" })
            .map_err(|e| e.to_string())?;
    }
    if let Some(v) = patch.always_on_top {
        state
            .db
            .set_setting("always_on_top", if v { "true" } else { "false" })
            .map_err(|e| e.to_string())?;
        if let Some(w) = app.get_webview_window("widget") {
            let _ = w.set_always_on_top(v);
        }
    }
    if let Some(v) = patch.widget_opacity {
        state
            .db
            .set_setting("widget_opacity", &format!("{:.2}", v.clamp(0.45, 1.0)))
            .map_err(|e| e.to_string())?;
    }
    if let Some(v) = patch.widget_compact {
        state
            .db
            .set_setting("widget_compact", if v { "true" } else { "false" })
            .map_err(|e| e.to_string())?;
    }
    if let Some(v) = patch.mini_provider_id {
        state
            .db
            .set_setting("mini_provider_id", v.trim())
            .map_err(|e| e.to_string())?;
    }
    if let Some(v) = patch.widget_display_unit {
        let normalized = if v == "raw" { "raw" } else { "cny" };
        state
            .db
            .set_setting("widget_display_unit", normalized)
            .map_err(|e| e.to_string())?;
    }
    if let Some(v) = patch.widget_number_format {
        let normalized = match v.as_str() {
            "k" => "k",
            "full" => "full",
            _ => "wan",
        };
        state
            .db
            .set_setting("widget_number_format", normalized)
            .map_err(|e| e.to_string())?;
    }
    if let Some(v) = patch.edge_snap {
        state
            .db
            .set_setting("edge_snap", if v { "true" } else { "false" })
            .map_err(|e| e.to_string())?;
    }
    if let Some(v) = patch.edge_auto_hide {
        state
            .db
            .set_setting("edge_auto_hide", if v { "true" } else { "false" })
            .map_err(|e| e.to_string())?;
    }
    if let Some(v) = patch.autostart {
        set_autostart(v).map_err(|e| e.to_string())?;
        state
            .db
            .set_setting("autostart", if v { "true" } else { "false" })
            .map_err(|e| e.to_string())?;
    }
    if let Some(v) = patch.default_proxy_url {
        state
            .db
            .set_setting("default_proxy_url", v.trim())
            .map_err(|e| e.to_string())?;
    }
    if let Some(v) = patch.fx_mode {
        state
            .db
            .set_setting("fx_mode", &v)
            .map_err(|e| e.to_string())?;
    }
    if let Some(v) = patch.manual_usd_cny {
        state
            .db
            .set_setting("manual_usd_cny", &format!("{:.4}", v.clamp(0.01, 100.0)))
            .map_err(|e| e.to_string())?;
    }
    if let Some(v) = patch.notifications_enabled {
        state
            .db
            .set_setting("notifications_enabled", if v { "true" } else { "false" })
            .map_err(|e| e.to_string())?;
    }
    emit_refresh(&app);
    Ok(state.db.get_app_settings())
}

#[tauri::command]
async fn refresh_fx_rate(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<AppSettings, String> {
    let settings = state.db.get_app_settings();
    let (rate, source) = fetch_live_usd_cny(&settings.default_proxy_url)
        .await
        .map_err(|e| e.to_string())?;
    state
        .db
        .set_fx_rate("USD_CNY", rate, &source)
        .map_err(|e| e.to_string())?;
    emit_refresh(&app);
    Ok(state.db.get_app_settings())
}

#[tauri::command]
fn export_ledger(
    state: State<'_, AppState>,
    path: String,
    format: String,
    query: LedgerQuery,
) -> Result<usize, String> {
    let entries = state.db.query_ledger(&query).map_err(|e| e.to_string())?;
    let pb = PathBuf::from(&path);
    match format.as_str() {
        "xlsx" => export_xlsx(&pb, &entries).map_err(|e| e.to_string())?,
        _ => export_csv(&pb, &entries).map_err(|e| e.to_string())?,
    }
    Ok(entries.len())
}

#[tauri::command]
fn open_dashboard(app: AppHandle, tab: Option<String>) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        // 打开完整面板时在 macOS 程序坞展示图标，方便 Cmd+Tab 切换
        let _ = app.set_activation_policy(tauri::ActivationPolicy::Regular);
    }
    if let Some(w) = app.get_webview_window("dashboard") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
        if let Some(t) = tab {
            let _ = w.emit("switch-tab", t);
        }
    }
    Ok(())
}

#[tauri::command]
fn show_widget_context_menu(
    app: AppHandle,
    state: State<'_, AppState>,
    dock_edge: Option<String>,
) -> Result<(), String> {
    let win = app
        .get_webview_window("widget")
        .ok_or_else(|| "widget window not found".to_string())?;
    let s = state.db.get_app_settings();
    let en = s.language == "en";
    let show_raw = s.widget_display_unit == "raw";

    // 最顶上放最高频操作：立即刷新 / 打开完整面板 / 隐藏浮窗
    let refresh = MenuItem::with_id(
        &app,
        "w_refresh",
        if en { "Refresh Now" } else { "立即刷新" },
        true,
        None::<&str>,
    )
    .map_err(|e| e.to_string())?;
    let open_dash = MenuItem::with_id(
        &app,
        "w_dashboard",
        if en { "Open Dashboard" } else { "打开完整面板" },
        true,
        None::<&str>,
    )
    .map_err(|e| e.to_string())?;
    let hide = MenuItem::with_id(
        &app,
        "w_hide",
        if en { "Hide Widget" } else { "隐藏浮窗" },
        true,
        None::<&str>,
    )
    .map_err(|e| e.to_string())?;
    let sep0 = PredefinedMenuItem::separator(&app).map_err(|e| e.to_string())?;

    let mode_dock = CheckMenuItem::with_id(
        &app,
        "w_mode_dock",
        if en { "Dock Mode" } else { "停靠栏模式" },
        true,
        !s.widget_compact,
        None::<&str>,
    )
    .map_err(|e| e.to_string())?;
    let mode_mini = CheckMenuItem::with_id(
        &app,
        "w_mode_mini",
        if en { "Mini Mode" } else { "迷你模式" },
        true,
        s.widget_compact,
        None::<&str>,
    )
    .map_err(|e| e.to_string())?;
    let sep1 = PredefinedMenuItem::separator(&app).map_err(|e| e.to_string())?;

    let unit_label = if en {
        if show_raw {
            "Display Unit: Raw (Switch to CNY)"
        } else {
            "Display Unit: CNY ¥ (Switch to Raw)"
        }
    } else if show_raw {
        "显示单位：原始点数（点击切人民币）"
    } else {
        "显示单位：人民币 ¥（点击切点数）"
    };
    let toggle_unit = MenuItem::with_id(&app, "w_toggle_unit", unit_label, true, None::<&str>)
        .map_err(|e| e.to_string())?;

    let fmt_label = match s.widget_number_format.as_str() {
        "k" => {
            if en {
                "Number Format: K (Switch to Full)"
            } else {
                "数字格式：K 缩写（点击切完整）"
            }
        }
        "full" => {
            if en {
                "Number Format: Full (Switch to Wan)"
            } else {
                "数字格式：完整数字（点击切万）"
            }
        }
        _ => {
            if en {
                "Number Format: Wan (Switch to K)"
            } else {
                "数字格式：万缩写（点击切 K）"
            }
        }
    };
    let cycle_num_fmt = MenuItem::with_id(&app, "w_cycle_num_fmt", fmt_label, true, None::<&str>)
        .map_err(|e| e.to_string())?;

    let toggle_pin = CheckMenuItem::with_id(
        &app,
        "w_toggle_pin",
        if en { "Always on Top" } else { "窗口置顶" },
        true,
        s.always_on_top,
        None::<&str>,
    )
    .map_err(|e| e.to_string())?;
    let toggle_autohide = CheckMenuItem::with_id(
        &app,
        "w_toggle_autohide",
        if en { "Auto-hide at Edge" } else { "贴边自动收起" },
        true,
        s.edge_auto_hide,
        None::<&str>,
    )
    .map_err(|e| e.to_string())?;
    let sep2 = PredefinedMenuItem::separator(&app).map_err(|e| e.to_string())?;

    let snap_right = MenuItem::with_id(
        &app,
        "w_snap_right",
        if en { "Dock to Right Edge" } else { "停靠右侧边缘" },
        true,
        None::<&str>,
    )
    .map_err(|e| e.to_string())?;
    let snap_left = MenuItem::with_id(
        &app,
        "w_snap_left",
        if en { "Dock to Left Edge" } else { "停靠左侧边缘" },
        true,
        None::<&str>,
    )
    .map_err(|e| e.to_string())?;
    let snap_top = MenuItem::with_id(
        &app,
        "w_snap_top",
        if en { "Dock to Top Edge" } else { "停靠顶部边缘" },
        true,
        None::<&str>,
    )
    .map_err(|e| e.to_string())?;
    let undock = MenuItem::with_id(
        &app,
        "w_undock",
        if en { "Undock" } else { "取消贴边" },
        true,
        None::<&str>,
    )
    .map_err(|e| e.to_string())?;

    let mut items: Vec<&dyn tauri::menu::IsMenuItem<tauri::Wry>> = vec![
        &refresh,
        &open_dash,
        &hide,
        &sep0,
        &mode_dock,
        &mode_mini,
        &sep1,
        &toggle_unit,
        &cycle_num_fmt,
        &toggle_pin,
        &toggle_autohide,
        &sep2,
        &snap_right,
        &snap_left,
        &snap_top,
    ];
    if dock_edge.as_deref().map(|s| !s.is_empty()).unwrap_or(false) {
        items.push(&undock);
    }

    let menu = Menu::with_items(&app, &items).map_err(|e| e.to_string())?;
    win.popup_menu(&menu).map_err(|e| e.to_string())
}

#[tauri::command]
fn cancel_widget_animation(state: State<'_, AppState>) {
    state.widget_anim_gen.fetch_add(1, Ordering::SeqCst);
}

#[tauri::command]
async fn animate_widget_position(
    app: AppHandle,
    state: State<'_, AppState>,
    target_x: i32,
    target_y: i32,
    duration_ms: Option<u64>,
) -> Result<(), String> {
    let win = app
        .get_webview_window("widget")
        .ok_or_else(|| "widget window not found".to_string())?;
    let my_gen = state.widget_anim_gen.fetch_add(1, Ordering::SeqCst) + 1;
    let start = win.outer_position().map_err(|e| e.to_string())?;
    let dx = target_x - start.x;
    let dy = target_y - start.y;
    let dur = duration_ms.unwrap_or(220).clamp(0, 600);

    if dur == 0 || (dx.abs() <= 2 && dy.abs() <= 2) {
        let _ = win.set_position(PhysicalPosition::new(target_x, target_y));
        return Ok(());
    }

    let start_time = Instant::now();
    let total = Duration::from_millis(dur);
    let mut last_x = start.x;
    let mut last_y = start.y;

    loop {
        if state.widget_anim_gen.load(Ordering::Relaxed) != my_gen {
            return Ok(());
        }
        let elapsed = start_time.elapsed();
        let t = (elapsed.as_secs_f64() / total.as_secs_f64()).clamp(0.0, 1.0);
        // easeOutQuart：起步干脆、落点丝滑减速（还原宣传片里的磁吸滑轨手感）
        let eased = 1.0 - (1.0 - t).powi(4);
        let cx = start.x + (dx as f64 * eased).round() as i32;
        let cy = start.y + (dy as f64 * eased).round() as i32;
        if cx != last_x || cy != last_y {
            let _ = win.set_position(PhysicalPosition::new(cx, cy));
            last_x = cx;
            last_y = cy;
        }
        if t >= 1.0 {
            break;
        }
        sleep(Duration::from_millis(10)).await;
    }

    if state.widget_anim_gen.load(Ordering::Relaxed) == my_gen
        && (last_x != target_x || last_y != target_y)
    {
        let _ = win.set_position(PhysicalPosition::new(target_x, target_y));
    }
    Ok(())
}

#[tauri::command]
fn set_widget_peek_state(state: State<'_, AppState>, hidden: bool) {
    state.widget_peek_hidden.store(hidden, Ordering::Relaxed);
}

#[tauri::command]
fn set_widget_edge_state(
    state: State<'_, AppState>,
    dock_edge: Option<String>,
    suspended: bool,
) {
    if let Ok(mut guard) = state.widget_dock_edge.lock() {
        *guard = dock_edge.filter(|s| !s.is_empty());
    }
    state
        .widget_hover_suspended
        .store(suspended, Ordering::Relaxed);
}

#[tauri::command]
fn toggle_widget_visibility(app: AppHandle) -> Result<bool, String> {
    let state = app.state::<AppState>();
    let is_peek = state.widget_peek_hidden.load(Ordering::Relaxed);
    if let Some(w) = app.get_webview_window("widget") {
        let visible = w.is_visible().unwrap_or(true);
        let minimized = w.is_minimized().unwrap_or(false);
        // If hidden, minimized, or tucked away at the screen edge -> 1 click immediately pops it out!
        if !visible || minimized || is_peek {
            state.widget_peek_hidden.store(false, Ordering::Relaxed);
            let _ = w.unminimize();
            let _ = w.show();
            let _ = w.set_focus();
            let settings = state.db.get_app_settings();
            if settings.always_on_top {
                let _ = w.set_always_on_top(true);
            }
            let _ = w.emit("reveal-widget", ());
            return Ok(true);
        } else {
            let _ = w.hide();
            return Ok(false);
        }
    }
    Ok(false)
}

#[tauri::command]
fn read_agent_guide(lang: Option<String>) -> String {
    let is_en = lang.as_deref() == Some("en");
    let filename = if is_en {
        "docs/agent/AGENT_GUIDE.md"
    } else {
        "docs/agent/AGENT_GUIDE.zh-CN.md"
    };
    for candidate in [PathBuf::from(filename), PathBuf::from(format!("../{filename}"))] {
        if let Ok(text) = std::fs::read_to_string(candidate) {
            return text;
        }
    }
    if is_en {
        EMBEDDED_AGENT_GUIDE_EN.to_string()
    } else {
        EMBEDDED_AGENT_GUIDE_ZH.to_string()
    }
}

#[tauri::command]
fn export_providers_template(state: State<'_, AppState>) -> Result<String, String> {
    let val = export_sanitized_providers(&state.db).map_err(|e| e.to_string())?;
    serde_json::to_string_pretty(&val).map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_provider_favicon(
    state: State<'_, AppState>,
    provider_id: String,
    force_refresh: Option<bool>,
) -> Result<Option<String>, String> {
    // 用户手动指定的图标优先，永不被自动抓取覆盖
    let custom = state.db.get_setting(&custom_icon_key(&provider_id), "");
    if custom.starts_with("data:image/") {
        return Ok(Some(custom));
    }

    // v2：抓取顺序已改进，旧的 v1 缓存（可能抓错）自动失效
    let cache_key = format!("favicon_v2:{provider_id}");
    if !force_refresh.unwrap_or(false) {
        let cached = state.db.get_setting(&cache_key, "");
        if cached == "__NONE__" {
            return Ok(None);
        }
        if cached.starts_with("data:image/") {
            return Ok(Some(cached));
        }
    }

    let provider = match state.db.get_provider(&provider_id).map_err(|e| e.to_string())? {
        Some(p) => p,
        None => return Ok(None),
    };

    let fetched = fetch_provider_favicon(&provider).await;
    match &fetched {
        Some(data_uri) => {
            let _ = state.db.set_setting(&cache_key, data_uri);
        }
        None => {
            let _ = state.db.set_setting(&cache_key, "__NONE__");
        }
    }
    Ok(fetched)
}

fn custom_icon_key(provider_id: &str) -> String {
    format!("favicon_custom:{provider_id}")
}

/// 设置或清除站点的自定义图标。`data_uri` 为 None 或空字符串时清除，恢复自动抓取。
#[tauri::command]
fn set_provider_custom_icon(
    app: AppHandle,
    state: State<'_, AppState>,
    provider_id: String,
    data_uri: Option<String>,
) -> Result<(), String> {
    let value = data_uri.unwrap_or_default();
    let value = value.trim();
    if !value.is_empty() {
        validate_custom_icon(value)?;
    }
    state
        .db
        .set_setting(&custom_icon_key(&provider_id), value)
        .map_err(|e| e.to_string())?;
    emit_refresh(&app);
    Ok(())
}

/// 从图片地址下载图标并保存为站点自定义图标（走该站点的代理策略）。
#[tauri::command]
async fn set_provider_icon_from_url(
    app: AppHandle,
    state: State<'_, AppState>,
    provider_id: String,
    url: String,
) -> Result<String, String> {
    let url = url.trim();
    if !(url.starts_with("http://") || url.starts_with("https://")) {
        return Err("图标地址必须以 http:// 或 https:// 开头".into());
    }
    let provider = state
        .db
        .get_provider(&provider_id)
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "站点不存在".to_string())?;
    let client = build_client(&provider.proxy_mode, &provider.proxy_url, 10)
        .map_err(|e| e.to_string())?;
    let data_uri = try_fetch_image(&client, url)
        .await
        .ok_or_else(|| "下载失败，或该地址不是图片 / 图片超过 256 KB".to_string())?;
    state
        .db
        .set_setting(&custom_icon_key(&provider_id), &data_uri)
        .map_err(|e| e.to_string())?;
    emit_refresh(&app);
    Ok(data_uri)
}

#[derive(Debug, serde::Serialize)]
pub struct FormulaPreviewResult {
    pub ok: bool,
    pub cny: Option<f64>,
    pub usd_cny: f64,
    pub error: Option<String>,
}

#[tauri::command]
fn preview_formula(
    state: State<'_, AppState>,
    expression: String,
    sample_raw: f64,
    factor: Option<f64>,
) -> FormulaPreviewResult {
    let (usd_cny, _) = state.db.effective_usd_cny();
    match eval_provider_formula(&expression, sample_raw, usd_cny, factor.unwrap_or(1.0)) {
        Ok(val) => FormulaPreviewResult {
            ok: true,
            cny: Some((val * 10000.0).round() / 10000.0),
            usd_cny,
            error: None,
        },
        Err(e) => FormulaPreviewResult {
            ok: false,
            cny: None,
            usd_cny,
            error: Some(e.to_string()),
        },
    }
}

#[tauri::command]
fn get_executable_path() -> String {
    std::env::current_exe()
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_else(|_| "ai-balance-monitor.exe".to_string())
}

#[tauri::command]
fn send_test_notification(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    let is_en = state.db.get_setting("language", "zh") == "en";
    let (title, body) = if is_en {
        (
            "Quota Feud Notification Test",
            "Windows low-balance alert notifications are working properly.",
        )
    } else {
        (
            "额坞充图 通知测试",
            "Windows 系统低余额预警通知工作正常。",
        )
    };
    app.notification()
        .builder()
        .title(title)
        .body(body)
        .show()
        .map_err(|e| e.to_string())
}

fn setup_tray(app: &AppHandle, db: Database) -> tauri::Result<()> {
    let show_widget = MenuItem::with_id(app, "toggle_widget", "显示 / 隐藏悬浮小组件", true, None::<&str>)?;
    let open_dash = MenuItem::with_id(app, "open_dashboard", "打开完整账单面板", true, None::<&str>)?;
    let refresh_now = MenuItem::with_id(app, "refresh_now", "立即全部刷新", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "退出程序", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show_widget, &open_dash, &refresh_now, &quit])?;

    let db_for_menu = db.clone();
    let _tray = TrayIconBuilder::with_id("main-tray")
        .icon(app.default_window_icon().cloned().expect("app icon"))
        .tooltip("额坞充图 · Quota Feud")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(move |app, event| match event.id.as_ref() {
            "toggle_widget" => {
                let _ = toggle_widget_visibility(app.clone());
            }
            "open_dashboard" => {
                let _ = open_dashboard(app.clone(), None);
            }
            "refresh_now" => {
                let handle = app.clone();
                let db_c = db_for_menu.clone();
                tauri::async_runtime::spawn(async move {
                    if let Ok(alerts) = poll_all_providers(&db_c).await {
                        dispatch_alerts(&handle, &db_c, alerts);
                        emit_refresh(&handle);
                    }
                });
            }
            "quit" => {
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                let _ = toggle_widget_visibility(tray.app_handle().clone());
            }
        })
        .build(app)?;

    Ok(())
}

pub fn run() {
    let db_path = Database::resolve_default_path();
    let db = Database::open(&db_path).expect("failed to initialize SQLite database");

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .manage(AppState {
            db: db.clone(),
            widget_peek_hidden: AtomicBool::new(false),
            widget_anim_gen: AtomicU64::new(0),
            widget_dock_edge: Mutex::new(None),
            widget_hover_suspended: AtomicBool::new(false),
        })
        .on_menu_event(|app, event| {
            let id = event.id().as_ref();
            if id.starts_with("w_") {
                let _ = app.emit("widget-menu-action", id.to_string());
            }
        })
        .setup(move |app| {
            let handle = app.handle().clone();

            #[cfg(target_os = "macos")]
            {
                // 启动时仅展示桌面浮窗与菜单栏图标，不在 macOS 程序坞显示 Dock 图标
                let _ = app.set_activation_policy(tauri::ActivationPolicy::Accessory);
            }

            // Configure floating widget window (pure per-pixel transparency for crisp rounded corners)
            if let Some(widget) = app.get_webview_window("widget") {
                let settings = db.get_app_settings();
                let _ = widget.set_always_on_top(settings.always_on_top);
            }

            // Intercept dashboard close so it hides to tray instead of exiting the widget
            if let Some(dash) = app.get_webview_window("dashboard") {
                let dash_clone = dash.clone();
                let close_handle = handle.clone();
                dash.on_window_event(move |ev| {
                    if let WindowEvent::CloseRequested { api, .. } = ev {
                        api.prevent_close();
                        let _ = dash_clone.hide();
                        #[cfg(target_os = "macos")]
                        {
                            // 关闭完整面板后恢复为纯浮窗/菜单栏应用，从程序坞隐藏图标，同时保活浮窗可见
                            let widget_was_visible = close_handle
                                .get_webview_window("widget")
                                .and_then(|w| w.is_visible().ok())
                                .unwrap_or(false);
                            let _ = close_handle
                                .set_activation_policy(tauri::ActivationPolicy::Accessory);
                            if widget_was_visible {
                                if let Some(w) = close_handle.get_webview_window("widget") {
                                    let _ = w.show();
                                }
                            }
                        }
                    }
                });
            }

            setup_tray(&handle, db.clone())?;

            // 跨平台全局光标边缘监听：解决 macOS 非聚焦窗口不接收 mouseenter/mouseleave 的原生限制
            // （同时提升 Windows 下其他全屏/置顶程序获焦时的边缘呼出可靠性；无需任何辅助功能权限）
            let hover_handle = handle.clone();
            tauri::async_runtime::spawn(async move {
                let mut outside_since: Option<Instant> = None;
                let mut last_reveal_emit: Option<Instant> = None;
                let mut last_hide_emit: Option<Instant> = None;
                loop {
                    sleep(Duration::from_millis(60)).await;
                    let state = hover_handle.state::<AppState>();
                    let docked = state
                        .widget_dock_edge
                        .lock()
                        .ok()
                        .and_then(|g| g.clone());
                    let Some(_edge) = docked else {
                        outside_since = None;
                        continue;
                    };
                    if state.widget_hover_suspended.load(Ordering::Relaxed) {
                        outside_since = None;
                        continue;
                    }
                    let settings = state.db.get_app_settings();
                    if !settings.edge_auto_hide {
                        outside_since = None;
                        continue;
                    }
                    let Some(widget) = hover_handle.get_webview_window("widget") else {
                        continue;
                    };
                    if !widget.is_visible().unwrap_or(false) {
                        outside_since = None;
                        continue;
                    }
                    let (Ok(cursor), Ok(pos), Ok(size)) = (
                        hover_handle.cursor_position(),
                        widget.outer_position(),
                        widget.outer_size(),
                    ) else {
                        continue;
                    };

                    // 给贴边拉手与窗口外缘留 10px 物理像素容差，鼠标顶到屏幕边线即可稳稳命中
                    let pad = 10.0;
                    let inside = cursor.x >= (pos.x as f64 - pad)
                        && cursor.x <= (pos.x as f64 + size.width as f64 + pad)
                        && cursor.y >= (pos.y as f64 - pad)
                        && cursor.y <= (pos.y as f64 + size.height as f64 + pad);

                    let is_peek = state.widget_peek_hidden.load(Ordering::Relaxed);
                    let now = Instant::now();
                    if is_peek {
                        outside_since = None;
                        if inside {
                            let ok_to_emit = last_reveal_emit
                                .map(|t| now.duration_since(t) > Duration::from_millis(320))
                                .unwrap_or(true);
                            if ok_to_emit {
                                last_reveal_emit = Some(now);
                                let _ = widget.emit("edge-hover-reveal", ());
                            }
                        }
                    } else if inside {
                        outside_since = None;
                    } else {
                        let start = *outside_since.get_or_insert(now);
                        if now.duration_since(start) >= Duration::from_millis(380) {
                            let ok_to_emit = last_hide_emit
                                .map(|t| now.duration_since(t) > Duration::from_millis(450))
                                .unwrap_or(true);
                            if ok_to_emit {
                                last_hide_emit = Some(now);
                                outside_since = None;
                                let _ = widget.emit("edge-hover-hide", ());
                            }
                        }
                    }
                }
            });

            // Background polling + live FX rate refresh loop
            let bg_db = db.clone();
            let bg_handle = handle.clone();
            tauri::async_runtime::spawn(async move {
                // Initial FX update + initial balance poll shortly after startup
                sleep(Duration::from_secs(2)).await;
                let init_settings = bg_db.get_app_settings();
                if init_settings.fx_mode == "auto" {
                    if let Ok((rate, src)) = fetch_live_usd_cny(&init_settings.default_proxy_url).await {
                        let _ = bg_db.set_fx_rate("USD_CNY", rate, &src);
                    }
                }
                if !init_settings.polling_paused {
                    if let Ok(alerts) = poll_all_providers(&bg_db).await {
                        dispatch_alerts(&bg_handle, &bg_db, alerts);
                        emit_refresh(&bg_handle);
                    }
                }

                let mut elapsed_secs: u64 = 0;
                loop {
                    sleep(Duration::from_secs(15)).await;
                    elapsed_secs += 15;
                    let settings = bg_db.get_app_settings();
                    if settings.polling_paused {
                        continue;
                    }
                    let interval_secs = settings.poll_interval_minutes.max(1) * 60;
                    if elapsed_secs >= interval_secs {
                        elapsed_secs = 0;
                        if let Ok(alerts) = poll_all_providers(&bg_db).await {
                            dispatch_alerts(&bg_handle, &bg_db, alerts);
                            emit_refresh(&bg_handle);
                        }
                    }
                }
            });

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_dashboard_bundle,
            get_adapter_schemas,
            save_provider,
            delete_provider,
            test_provider,
            refresh_all,
            refresh_provider,
            submit_manual_balance,
            query_ledger,
            update_ledger_entry,
            delete_ledger_entry,
            get_analytics,
            update_settings,
            refresh_fx_rate,
            export_ledger,
            open_dashboard,
            toggle_widget_visibility,
            set_widget_peek_state,
            set_widget_edge_state,
            show_widget_context_menu,
            animate_widget_position,
            cancel_widget_animation,
            read_agent_guide,
            export_providers_template,
            get_provider_favicon,
            set_provider_custom_icon,
            set_provider_icon_from_url,
            preview_formula,
            get_executable_path,
            send_test_notification,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
