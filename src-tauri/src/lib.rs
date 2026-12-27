mod dock;
mod guard;
mod media;
mod quick;
mod taskbar;
mod tray;
mod win32;

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use sysinfo::{Disks, System};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, RunEvent, State};

use crate::media::MediaInfo;

const NOTCH_W: f64 = 620.0;
const NOTCH_H: f64 = 330.0;
const DOCK_H: f64 = 540.0;
const DOCK_PILL_H: f64 = 60.0;

static PANIC_CONFIG_DIR: OnceLock<PathBuf> = OnceLock::new();

pub fn try_run_guard() -> bool {
    guard::handle_cli_args()
}

pub const CAT_COLORS: [&str; 20] = [
    // 14 Cat Cursor 3D SDF Coats
    "black",
    "orange",
    "white",
    "calico",
    "ragdoll",
    "mochi",
    "kitsune",
    "galaxy",
    "shorthair",
    "tuxedo",
    "gray",
    "cream",
    "puppy3d",
    "panda",
    // 6 Dog / Sprite Presets
    "samoyed",
    "shiba",
    "corgi",
    "shiba_black",
    "golden",
    "custom_dog",
];

pub const CAT_MODES: [&str; 3] = ["follow", "roam", "sleep"];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub cat_color: String,
    pub cat_mode: String,
    pub cat_scale: f64,
    pub cat_enabled: bool,
    pub notch_visible: bool,
    pub dock_visible: bool,
    pub replace_taskbar: bool,
    pub notch_theme: String,
    pub notch_shape: String,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            cat_color: "black".into(),
            cat_mode: "follow".into(),
            cat_scale: 1.0,
            cat_enabled: true,
            notch_visible: true,
            dock_visible: true,
            replace_taskbar: true,
            notch_theme: "classic".into(),
            notch_shape: "notch".into(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskItem {
    pub id: String,
    pub title: String,
    pub done: bool,
    pub pinned: bool,
    pub due_time: Option<String>,
    pub created_at: u64,
}

pub struct AppState {
    pub settings: Mutex<Settings>,
    pub tasks: Mutex<Vec<TaskItem>>,
    pub config_dir: PathBuf,
    pub cat_enabled: AtomicBool,
    pub notch_visible: AtomicBool,
    pub dock_visible: AtomicBool,
    pub replace_taskbar: AtomicBool,
    pub notch_pinned: AtomicBool,
    pub notch_interactive: AtomicBool,
    pub dock_interactive: AtomicBool,
    pub dock_allow_activate: AtomicBool,
    pub dock_bar_rect: Mutex<Option<[f64; 4]>>,
    pub dock_panel_rect: Mutex<Option<[f64; 4]>>,
    pub fullscreen: AtomicBool,
}

fn settings_path(dir: &PathBuf) -> PathBuf {
    dir.join("settings.json")
}

fn tasks_path(dir: &PathBuf) -> PathBuf {
    dir.join("tasks.json")
}

fn load_tasks(dir: &PathBuf) -> Vec<TaskItem> {
    std::fs::read_to_string(tasks_path(dir))
        .ok()
        .and_then(|txt| serde_json::from_str(&txt).ok())
        .unwrap_or_default()
}

fn load_settings(dir: &PathBuf) -> Settings {
    let mut s: Settings = std::fs::read_to_string(settings_path(dir))
        .ok()
        .and_then(|txt| serde_json::from_str(&txt).ok())
        .unwrap_or_default();
    if !CAT_COLORS.contains(&s.cat_color.as_str()) {
        s.cat_color = "black".into();
    }
    if !CAT_MODES.contains(&s.cat_mode.as_str()) || s.cat_mode == "sleep" {
        s.cat_mode = "follow".into();
        if let Ok(json) = serde_json::to_string_pretty(&s) {
            let _ = std::fs::write(settings_path(dir), json);
        }
    }
    if !matches!(
        s.notch_theme.as_str(),
        "classic" | "liquid" | "frost" | "smoke" | "light"
    ) {
        s.notch_theme = "classic".into();
    }
    if !matches!(s.notch_shape.as_str(), "notch" | "pill") {
        s.notch_shape = "notch".into();
    }
    s
}

pub fn save_and_broadcast_settings(app: &AppHandle) {
    let state = app.state::<AppState>();
    let snapshot = state.settings.lock().map(|s| s.clone()).ok();
    if let Some(s) = snapshot {
        let p = settings_path(&state.config_dir);
        if let Ok(json) = serde_json::to_string_pretty(&s) {
            let _ = std::fs::write(p, json);
        }
        for label in ["notch-window", "dock-window", "cat-overlay"] {
            if let Some(w) = app.get_webview_window(label) {
                let _ = w.emit("settings-changed", &s);
            }
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct CursorPayload {
    x: f64,
    y: f64,
    screen_w: f64,
    screen_h: f64,
    left: bool,
    right: bool,
    middle: bool,
    busy: bool,
    left_clicks: u32,
    right_clicks: u32,
    middle_clicks: u32,
    scroll: f64,
    in_ui: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct HoverPayload {
    hovered: bool,
    dragging: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct TelemetryPayload {
    cpu_percent: f32,
    ram_percent: f32,
    ram_used_gb: f32,
    ram_total_gb: f32,
    disk_free_gb: f32,
    disk_total_gb: f32,
    disk_used_percent: f32,
    battery_percent: Option<u8>,
    battery_charging: bool,
    media: MediaInfo,
}

// ---------------------------------------------------------------- commands

#[tauri::command]
fn get_settings(state: State<'_, AppState>) -> Settings {
    state.settings.lock().map(|s| s.clone()).unwrap_or_default()
}

#[tauri::command]
fn get_tasks(state: State<'_, AppState>) -> Vec<TaskItem> {
    state.tasks.lock().map(|t| t.clone()).unwrap_or_default()
}

#[tauri::command]
fn save_tasks(app: AppHandle, state: State<'_, AppState>, tasks: Vec<TaskItem>) {
    if let Ok(mut guard) = state.tasks.lock() {
        *guard = tasks.clone();
    }
    if let Ok(json) = serde_json::to_string_pretty(&tasks) {
        let _ = std::fs::write(tasks_path(&state.config_dir), json);
    }
    for label in ["notch-window", "dock-window"] {
        if let Some(w) = app.get_webview_window(label) {
            let _ = w.emit("tasks-changed", &tasks);
        }
    }
}

#[tauri::command]
fn open_notch_tab(app: AppHandle, state: State<'_, AppState>, tab: String) {
    if !state.notch_visible.load(Ordering::Relaxed) {
        tray::set_toggle(&app, "notch", true);
    }
    state.notch_pinned.store(true, Ordering::Relaxed);
    state.notch_interactive.store(true, Ordering::Relaxed);
    if let Some(w) = app.get_webview_window("notch-window") {
        let _ = w.show();
        win32::set_notch_click_through(&w, false);
        let _ = w.emit("notch-open-tab", tab);
    }
}

#[tauri::command]
fn set_cat_color(app: AppHandle, color: String) {
    tray::apply_cat_color(&app, &color);
}

#[tauri::command]
fn set_cat_mode(app: AppHandle, mode: String) {
    tray::apply_cat_mode(&app, &mode);
}

#[tauri::command]
fn set_cat_scale(app: AppHandle, scale: f64) {
    let scale = scale.clamp(0.6, 1.7);
    if let Ok(mut s) = app.state::<AppState>().settings.lock() {
        s.cat_scale = scale;
    }
    save_and_broadcast_settings(&app);
    if let Some(w) = app.get_webview_window("cat-overlay") {
        let _ = w.emit("cat-scale-changed", scale);
    }
}

#[tauri::command]
fn set_cat_enabled(app: AppHandle, enabled: bool) {
    tray::set_toggle(&app, "cat", enabled);
}

#[tauri::command]
fn set_dock_visible(app: AppHandle, visible: bool) {
    tray::set_toggle(&app, "dock", visible);
}

#[tauri::command]
fn set_replace_taskbar(app: AppHandle, replace: bool) {
    tray::apply_replace_taskbar(&app, replace);
}

#[tauri::command]
fn set_notch_theme(app: AppHandle, theme: String) {
    let clean = match theme.as_str() {
        "classic" | "liquid" | "frost" | "smoke" | "light" => theme,
        _ => "classic".into(),
    };
    if let Ok(mut s) = app.state::<AppState>().settings.lock() {
        s.notch_theme = clean;
    }
    save_and_broadcast_settings(&app);
}

#[tauri::command]
fn set_notch_shape(app: AppHandle, shape: String) {
    let clean = match shape.as_str() {
        "notch" | "pill" => shape,
        _ => "notch".into(),
    };
    if let Ok(mut s) = app.state::<AppState>().settings.lock() {
        s.notch_shape = clean;
    }
    save_and_broadcast_settings(&app);
}

fn emit_cat_volume(app: &AppHandle, loudness: f32) {
    if let Some(w) = app.get_webview_window("cat-overlay") {
        let _ = w.emit("cat-volume", loudness.clamp(0.15, 1.0));
    }
}

#[tauri::command]
fn toggle_mute(app: AppHandle) {
    taskbar::toggle_volume_mute();
    emit_cat_volume(&app, 0.7);
}

#[tauri::command]
fn toss_yarn(app: AppHandle) {
    if let Some(w) = app.get_webview_window("cat-overlay") {
        let _ = w.emit("cat-toss", ());
    }
}

#[tauri::command]
fn cat_action(app: AppHandle, action: String) {
    if let Some(w) = app.get_webview_window("cat-overlay") {
        let _ = w.emit("cat-action", action);
    }
}

#[tauri::command]
fn set_notch_pinned(app: AppHandle, state: State<'_, AppState>, pinned: bool) {
    state.notch_pinned.store(pinned, Ordering::Relaxed);
    if pinned {
        state.notch_interactive.store(true, Ordering::Relaxed);
        if let Some(w) = app.get_webview_window("notch-window") {
            win32::set_notch_click_through(&w, false);
        }
    }
}

#[tauri::command]
fn set_dock_bar_rect(state: State<'_, AppState>, rect: [f64; 4]) {
    if let Ok(mut r) = state.dock_bar_rect.lock() {
        *r = Some(rect);
    }
}

#[tauri::command]
fn set_dock_panel_rect(state: State<'_, AppState>, rect: Option<[f64; 4]>) {
    if let Ok(mut r) = state.dock_panel_rect.lock() {
        *r = rect.map(|[l, t, ri, b]| [l.max(0.0), t.max(0.0), ri.max(0.0), b.min(DOCK_H)]);
    }
}

#[tauri::command]
async fn get_quick_state() -> Result<quick::QuickState, String> {
    tauri::async_runtime::spawn_blocking(quick::query_quick_state)
        .await
        .map_err(|e| format!("Quick state task error: {e}"))
}

#[tauri::command]
async fn set_volume(app: AppHandle, percent: u8) -> Result<quick::QuickState, String> {
    let loud = (percent as f32) / 100.0;
    let res = tauri::async_runtime::spawn_blocking(move || {
        quick::set_audio_volume(percent);
        quick::query_quick_state()
    })
    .await
    .map_err(|e| format!("Set volume task error: {e}"))?;
    emit_cat_volume(&app, loud);
    Ok(res)
}

#[tauri::command]
async fn set_mute(app: AppHandle, muted: bool) -> Result<quick::QuickState, String> {
    let res = tauri::async_runtime::spawn_blocking(move || {
        quick::set_audio_mute(muted);
        quick::query_quick_state()
    })
    .await
    .map_err(|e| format!("Set mute task error: {e}"))?;
    emit_cat_volume(&app, if muted { 0.35 } else { 0.75 });
    Ok(res)
}

#[tauri::command]
async fn set_brightness(percent: u8) -> Result<quick::QuickState, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let _ = quick::set_brightness(percent);
        quick::query_quick_state()
    })
    .await
    .map_err(|e| format!("Set brightness task error: {e}"))
}

#[tauri::command]
async fn set_radio(kind: String, on: bool) -> Result<quick::QuickState, String> {
    tauri::async_runtime::spawn_blocking(move || {
        quick::set_radio(&kind, on);
        std::thread::sleep(Duration::from_millis(180));
        quick::query_quick_state()
    })
    .await
    .map_err(|e| format!("Set radio task error: {e}"))
}

#[tauri::command]
async fn set_power_mode(mode: String) -> Result<quick::QuickState, String> {
    tauri::async_runtime::spawn_blocking(move || {
        quick::set_power_mode(&mode);
        std::thread::sleep(Duration::from_millis(120));
        quick::query_quick_state()
    })
    .await
    .map_err(|e| format!("Set power mode task error: {e}"))
}

#[tauri::command]
async fn system_shortcut(kind: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        quick::send_hotkey(&kind);
    })
    .await
    .map_err(|e| format!("Shortcut task error: {e}"))
}

#[tauri::command]
async fn list_wifi(rescan: bool) -> Result<quick::WifiScanResult, String> {
    tauri::async_runtime::spawn_blocking(move || quick::list_wifi(rescan))
        .await
        .map_err(|e| format!("List wifi task error: {e}"))
}

#[tauri::command]
async fn connect_wifi(ssid: String, password: Option<String>) -> Result<quick::QuickState, String> {
    tauri::async_runtime::spawn_blocking(move || {
        quick::connect_wifi(&ssid, password.as_deref())?;
        Ok::<_, String>(quick::query_quick_state())
    })
    .await
    .map_err(|e| format!("Connect wifi task error: {e}"))?
}

#[tauri::command]
async fn disconnect_wifi() -> Result<quick::QuickState, String> {
    tauri::async_runtime::spawn_blocking(|| {
        quick::disconnect_wifi();
        quick::query_quick_state()
    })
    .await
    .map_err(|e| format!("Disconnect wifi task error: {e}"))
}

#[tauri::command]
async fn list_bluetooth() -> Result<Vec<quick::BluetoothDeviceInfo>, String> {
    tauri::async_runtime::spawn_blocking(quick::list_bluetooth_devices)
        .await
        .map_err(|e| format!("List bluetooth task error: {e}"))
}

#[tauri::command]
async fn list_audio_devices() -> Result<Vec<quick::AudioDeviceInfo>, String> {
    tauri::async_runtime::spawn_blocking(quick::list_audio_devices)
        .await
        .map_err(|e| format!("List audio devices task error: {e}"))
}

#[tauri::command]
async fn set_audio_device(id: String) -> Result<quick::QuickState, String> {
    tauri::async_runtime::spawn_blocking(move || {
        quick::set_audio_device(&id);
        std::thread::sleep(Duration::from_millis(80));
        quick::query_quick_state()
    })
    .await
    .map_err(|e| format!("Set audio device task error: {e}"))
}

#[tauri::command]
async fn get_power_details() -> Result<quick::PowerDetails, String> {
    tauri::async_runtime::spawn_blocking(quick::get_power_details)
        .await
        .map_err(|e| format!("Get power details task error: {e}"))
}

#[tauri::command]
async fn set_power_plan(id: String) -> Result<quick::QuickState, String> {
    tauri::async_runtime::spawn_blocking(move || {
        quick::set_power_plan(&id);
        std::thread::sleep(Duration::from_millis(120));
        quick::query_quick_state()
    })
    .await
    .map_err(|e| format!("Set power plan task error: {e}"))
}

#[tauri::command]
async fn power_action(kind: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        quick::power_action(&kind);
    })
    .await
    .map_err(|e| format!("Power action task error: {e}"))
}

#[tauri::command]
fn list_windows() -> Vec<dock::WinEntry> {
    dock::list_windows()
}

#[tauri::command]
async fn activate_window(hwnd: i64) {
    let _ = tauri::async_runtime::spawn_blocking(move || {
        dock::activate(hwnd);
    })
    .await;
}

#[tauri::command]
fn close_window(hwnd: i64) {
    dock::close(hwnd);
}

#[tauri::command]
fn open_start() {
    dock::press_win_key();
}

#[tauri::command]
fn app_icon(path: String) -> Option<String> {
    dock::icon_for_path(&path)
}

#[tauri::command]
async fn launch(app: AppHandle, target: String) -> Result<(), String> {
    let res = tauri::async_runtime::spawn_blocking(move || dock::launch_target(&target))
        .await
        .map_err(|e| format!("Launch task error: {e}"))?;
    if res.is_ok() {
        if let Some(w) = app.get_webview_window("cat-overlay") {
            let _ = w.emit("cat-action", "loading");
        }
    }
    res
}

#[tauri::command]
fn set_clipboard(text: String) -> Result<(), String> {
    arboard::Clipboard::new()
        .and_then(|mut c| c.set_text(text))
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn media_action(app: AppHandle, action: String) -> Result<(), String> {
    let res = tauri::async_runtime::spawn_blocking(move || media::control_media(&action))
        .await
        .map_err(|e| format!("Media task join error: {e}"))?;

    let app_clone = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(260));
        emit_telemetry_snapshot(&app_clone, None, None);
    });

    res
}

// ---------------------------------------------------------------- telemetry

fn read_primary_disk(disks: &mut Disks) -> (f32, f32, f32) {
    disks.refresh(true);
    let chosen = disks
        .iter()
        .find(|d| {
            let m = d.mount_point().to_string_lossy().to_uppercase();
            m.starts_with("C:")
        })
        .or_else(|| disks.iter().next());

    let Some(d) = chosen else {
        return (0.0, 0.0, 0.0);
    };
    let gb = 1024.0_f64 * 1024.0 * 1024.0;
    let total = d.total_space();
    let avail = d.available_space();
    let used_pct = if total > 0 {
        (((total.saturating_sub(avail)) as f64 / total as f64) * 100.0) as f32
    } else {
        0.0
    };
    (
        (avail as f64 / gb) as f32,
        (total as f64 / gb) as f32,
        used_pct.clamp(0.0, 100.0),
    )
}

fn emit_telemetry_snapshot(
    app: &AppHandle,
    sys_opt: Option<&mut System>,
    disks_opt: Option<&mut Disks>,
) {
    let (cpu_percent, used, total) = if let Some(sys) = sys_opt {
        sys.refresh_cpu_usage();
        sys.refresh_memory();
        (sys.global_cpu_usage(), sys.used_memory(), sys.total_memory())
    } else {
        let mut sys = System::new();
        sys.refresh_memory();
        (0.0, sys.used_memory(), sys.total_memory())
    };

    let (disk_free_gb, disk_total_gb, disk_used_percent) = if let Some(disks) = disks_opt {
        read_primary_disk(disks)
    } else {
        let mut disks = Disks::new_with_refreshed_list();
        read_primary_disk(&mut disks)
    };

    let (battery_percent, battery_charging) = taskbar::get_battery_status();

    let gb = 1024.0_f64 * 1024.0 * 1024.0;
    let ram_percent = if total > 0 {
        ((used as f64 / total as f64) * 100.0) as f32
    } else {
        0.0
    };

    let payload = TelemetryPayload {
        cpu_percent: cpu_percent.clamp(0.0, 100.0),
        ram_percent: ram_percent.clamp(0.0, 100.0),
        ram_used_gb: (used as f64 / gb) as f32,
        ram_total_gb: (total as f64 / gb) as f32,
        disk_free_gb,
        disk_total_gb,
        disk_used_percent,
        battery_percent,
        battery_charging,
        media: media::query_media_info(),
    };

    for label in ["notch-window", "dock-window"] {
        if let Some(w) = app.get_webview_window(label) {
            let _ = w.emit("system-telemetry", &payload);
        }
    }
}

// ---------------------------------------------------------------- geometry

#[derive(Clone, Copy)]
pub struct Geo {
    x: i32,
    y: i32,
    w: u32,
    h: u32,
    scale: f64,
    work_bottom: i32,
}

impl Geo {
    fn notch_x(&self) -> i32 {
        self.x + (self.w as i32 - (NOTCH_W * self.scale).round() as i32) / 2
    }
    fn notch_y(&self) -> i32 {
        self.y
    }
    fn dock_logical_w(&self) -> f64 {
        ((self.w as f64 / self.scale) - 8.0).clamp(640.0, 1620.0)
    }
    fn dock_phys_w(&self) -> u32 {
        (self.dock_logical_w() * self.scale).round() as u32
    }
    fn dock_x(&self) -> i32 {
        self.x + (self.w as i32 - self.dock_phys_w() as i32) / 2
    }
    fn dock_y(&self, replacing: bool) -> i32 {
        let bottom = if replacing {
            self.y + self.h as i32
        } else {
            self.work_bottom
        };
        bottom - (DOCK_H * self.scale).round() as i32
    }
}

pub fn read_geo(app: &AppHandle) -> Geo {
    let mon = app
        .get_webview_window("cat-overlay")
        .and_then(|w| w.primary_monitor().ok().flatten())
        .or_else(|| app.primary_monitor().ok().flatten());

    match mon {
        Some(m) => {
            let pos = m.position();
            let size = m.size();
            let wa = m.work_area();
            Geo {
                x: pos.x,
                y: pos.y,
                w: size.width,
                h: size.height,
                scale: m.scale_factor().max(0.5),
                work_bottom: wa.position.y + wa.size.height as i32,
            }
        }
        None => Geo { x: 0, y: 0, w: 1920, h: 1080, scale: 1.0, work_bottom: 1040 },
    }
}

pub fn position_windows(app: &AppHandle, g: Geo) {
    let replacing = app
        .state::<AppState>()
        .replace_taskbar
        .load(Ordering::Relaxed);

    if let Some(w) = app.get_webview_window("cat-overlay") {
        let _ = w.set_position(PhysicalPosition::new(g.x, g.y));
        let _ = w.set_size(PhysicalSize::new(g.w, g.h.saturating_sub(1).max(100)));
        let _ = w.set_always_on_top(true);
        win32::apply_cat_click_through(&w);
    }
    if let Some(w) = app.get_webview_window("notch-window") {
        let _ = w.set_size(PhysicalSize::new(
            (NOTCH_W * g.scale).round() as u32,
            (NOTCH_H * g.scale).round() as u32,
        ));
        let _ = w.set_position(PhysicalPosition::new(g.notch_x(), g.notch_y()));
        let _ = w.set_always_on_top(true);
        win32::apply_notch_base_style(&w);
        win32::set_notch_click_through(&w, true);
    }
    if let Some(w) = app.get_webview_window("dock-window") {
        let _ = w.set_size(PhysicalSize::new(
            g.dock_phys_w(),
            (DOCK_H * g.scale).round() as u32,
        ));
        let _ = w.set_position(PhysicalPosition::new(g.dock_x(), g.dock_y(replacing)));
        let _ = w.set_always_on_top(true);
        win32::apply_notch_base_style(&w);
        win32::set_dock_click_through(&w, true);
    }
}

fn hit(v: f64, lo: f64, hi: f64) -> bool {
    v >= lo && v <= hi
}

// ---------------------------------------------------------------- threads

fn start_cursor_thread(app: AppHandle, initial: Geo) {
    std::thread::spawn(move || {
        let mut g = initial;
        let mut tick: u64 = 0;
        let mut last_sample = (i32::MIN, i32::MIN, false, false, false, false);
        let mut last_left = false;
        let mut was_cat_on = false;

        loop {
            std::thread::sleep(Duration::from_millis(16));
            tick = tick.wrapping_add(1);
            let state = app.state::<AppState>();

            if tick % 120 == 0 {
                let u = read_geo(&app);
                if u.w != g.w
                    || u.h != g.h
                    || u.x != g.x
                    || u.y != g.y
                    || u.work_bottom != g.work_bottom
                    || (u.scale - g.scale).abs() > 0.01
                {
                    g = u;
                    position_windows(&app, g);
                }
            }

            // Re-hide native taskbar if Explorer restarts or reveals it while replacing
            if tick % 45 == 0 && state.replace_taskbar.load(Ordering::Relaxed) {
                taskbar::keep_hidden(&state.config_dir);
            }

            if tick % 30 == 0 {
                let fs = dock::foreground_fullscreen(g.x, g.y, g.w, g.h);
                if fs != state.fullscreen.load(Ordering::Relaxed) {
                    state.fullscreen.store(fs, Ordering::Relaxed);
                    tray::sync_visibility(&app);
                }
            }

            let Some((px, py, left, right, middle, busy)) = win32::get_cursor_and_buttons() else {
                continue;
            };
            let (lc, rc, mc, scroll) = win32::drain_raw_mouse();
            let fs = state.fullscreen.load(Ordering::Relaxed);
            let cat_on = state.cat_enabled.load(Ordering::Relaxed);
            let in_ui = state.notch_interactive.load(Ordering::Relaxed)
                || state.dock_interactive.load(Ordering::Relaxed);

            if cat_on {
                let sample = (px, py, left, right, middle, busy);
                let has_raw = lc > 0 || rc > 0 || mc > 0 || scroll.abs() > 0.001;
                let just_enabled = !was_cat_on;
                if just_enabled || sample != last_sample || has_raw || tick % 30 == 0 {
                    last_sample = sample;
                    if let Some(w) = app.get_webview_window("cat-overlay") {
                        let _ = w.emit(
                            "cursor-position",
                            CursorPayload {
                                x: (px - g.x) as f64 / g.scale,
                                y: (py - g.y) as f64 / g.scale,
                                screen_w: g.w as f64 / g.scale,
                                screen_h: g.h as f64 / g.scale,
                                left,
                                right,
                                middle,
                                busy,
                                left_clicks: lc,
                                right_clicks: rc,
                                middle_clicks: mc,
                                scroll,
                                in_ui,
                            },
                        );
                    }
                }
                if (left && !last_left) || lc > 0 {
                    if let Some(w) = app.get_webview_window("cat-overlay") {
                        let _ = w.emit(
                            "mouse-click",
                            CursorPayload {
                                x: (px - g.x) as f64 / g.scale,
                                y: (py - g.y) as f64 / g.scale,
                                screen_w: g.w as f64 / g.scale,
                                screen_h: g.h as f64 / g.scale,
                                left,
                                right,
                                middle,
                                busy,
                                left_clicks: lc,
                                right_clicks: rc,
                                middle_clicks: mc,
                                scroll,
                                in_ui,
                            },
                        );
                    }
                }
            }
            was_cat_on = cat_on;

            if state.notch_visible.load(Ordering::Relaxed) && !fs {
                let nx = (px - g.notch_x()) as f64 / g.scale;
                let ny = (py - g.notch_y()) as f64 / g.scale;
                let pinned = state.notch_pinned.load(Ordering::Relaxed);
                let was = state.notch_interactive.load(Ordering::Relaxed);

                let in_collapsed = hit(nx, 140.0, 480.0) && hit(ny, 0.0, 50.0);
                let in_drag = left && hit(nx, 85.0, 535.0) && hit(ny, 0.0, 96.0);
                let in_expanded = hit(nx, 24.0, 596.0) && hit(ny, 0.0, 305.0);
                let want = pinned || if was { in_expanded } else { in_collapsed || in_drag };

                if want != was || (want && left != last_left) {
                    state.notch_interactive.store(want, Ordering::Relaxed);
                    if let Some(w) = app.get_webview_window("notch-window") {
                        if want != was {
                            win32::set_notch_click_through(&w, !want);
                        }
                        let _ = w.emit("notch-hover", HoverPayload { hovered: want, dragging: left });
                    }
                }
            }

            if state.dock_visible.load(Ordering::Relaxed) && !fs {
                let replacing = state.replace_taskbar.load(Ordering::Relaxed);
                let (win_x, win_y) = app
                    .get_webview_window("dock-window")
                    .and_then(|w| w.outer_position().ok())
                    .map(|p| (p.x, p.y))
                    .unwrap_or_else(|| (g.dock_x(), g.dock_y(replacing)));
                let dx = (px - win_x) as f64 / g.scale;
                let dy = (py - win_y) as f64 / g.scale;
                let bar_rect = state.dock_bar_rect.lock().ok().and_then(|r| *r);
                let panel = state.dock_panel_rect.lock().ok().and_then(|r| *r);
                let in_bar = match bar_rect {
                    Some([l, t, r, b]) => hit(dx, l, r) && hit(dy, t, b),
                    None => hit(dy, DOCK_H - DOCK_PILL_H, DOCK_H),
                };
                let in_panel =
                    panel.is_some_and(|[l, t, r, b]| hit(dx, l, r) && hit(dy, t, b));
                let want = in_bar || in_panel;
                let allow_act = in_panel;

                if panel.is_some() && left && !last_left && !want {
                    if let Some(w) = app.get_webview_window("dock-window") {
                        let _ = w.emit("dock-close-panel", ());
                    }
                }

                let was = state.dock_interactive.load(Ordering::Relaxed);
                let was_act = state.dock_allow_activate.load(Ordering::Relaxed);
                if want != was || allow_act != was_act {
                    state.dock_interactive.store(want, Ordering::Relaxed);
                    state.dock_allow_activate.store(allow_act, Ordering::Relaxed);
                    if let Some(w) = app.get_webview_window("dock-window") {
                        win32::set_window_click_through(&w, !want, allow_act);
                        if want != was {
                            let _ = w.emit("dock-hover", HoverPayload { hovered: want, dragging: left });
                        }
                    }
                }
            }

            last_left = left;
        }
    });
}

fn start_telemetry_thread(app: AppHandle) {
    std::thread::spawn(move || {
        let mut sys = System::new();
        let mut disks = Disks::new_with_refreshed_list();
        sys.refresh_cpu_usage();
        sys.refresh_memory();
        std::thread::sleep(Duration::from_millis(250));
        loop {
            emit_telemetry_snapshot(&app, Some(&mut sys), Some(&mut disks));
            std::thread::sleep(Duration::from_millis(1600));
        }
    });
}

fn start_windows_thread(app: AppHandle) {
    std::thread::spawn(move || {
        let mut last: Vec<dock::WinEntry> = Vec::new();
        loop {
            std::thread::sleep(Duration::from_millis(550));
            let state = app.state::<AppState>();
            if !state.dock_visible.load(Ordering::Relaxed) || state.fullscreen.load(Ordering::Relaxed) {
                continue;
            }
            let now = dock::list_windows();
            if now != last {
                if let Some(w) = app.get_webview_window("dock-window") {
                    let _ = w.emit("windows-changed", &now);
                }
                last = now;
            }
        }
    });
}

fn start_clipboard_thread(app: AppHandle) {
    std::thread::spawn(move || {
        let mut last = String::new();
        loop {
            std::thread::sleep(Duration::from_millis(800));
            let text = arboard::Clipboard::new().and_then(|mut c| c.get_text()).unwrap_or_default();
            if !text.trim().is_empty() && text != last {
                last = text.clone();
                for label in ["notch-window", "dock-window"] {
                    if let Some(w) = app.get_webview_window(label) {
                        let _ = w.emit("clipboard-changed", &text);
                    }
                }
            }
        }
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Guarantee native taskbar restoration on panic
    let default_hook = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        if let Some(dir) = PANIC_CONFIG_DIR.get() {
            taskbar::restore_native(dir);
        }
        default_hook(info);
    }));

    let app = tauri::Builder::default()
        .setup(|app| {
            let handle = app.handle().clone();
            let config_dir = app
                .path()
                .app_config_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("windows-notch-cat"));
            let _ = std::fs::create_dir_all(&config_dir);
            let _ = PANIC_CONFIG_DIR.set(config_dir.clone());
            guard::acquire_instance_mutex();

            let settings = load_settings(&config_dir);
            let tasks = load_tasks(&config_dir);
            let replace_on = settings.replace_taskbar && settings.dock_visible;

            app.manage(AppState {
                cat_enabled: AtomicBool::new(settings.cat_enabled),
                notch_visible: AtomicBool::new(settings.notch_visible),
                dock_visible: AtomicBool::new(settings.dock_visible),
                replace_taskbar: AtomicBool::new(replace_on),
                notch_pinned: AtomicBool::new(false),
                notch_interactive: AtomicBool::new(false),
                dock_interactive: AtomicBool::new(false),
                dock_allow_activate: AtomicBool::new(false),
                dock_bar_rect: Mutex::new(None),
                dock_panel_rect: Mutex::new(None),
                fullscreen: AtomicBool::new(false),
                settings: Mutex::new(settings),
                tasks: Mutex::new(tasks),
                config_dir: config_dir.clone(),
            });

            if config_dir.join("taskbar_state.txt").exists() {
                taskbar::restore_native(&config_dir);
            }
            if replace_on {
                taskbar::hide_native(&config_dir);
                guard::spawn_guard(&config_dir);
            }

            let geo = read_geo(&handle);
            position_windows(&handle, geo);
            tray::setup_tray(&handle)?;
            tray::sync_visibility(&handle);
            win32::start_raw_mouse_listener();
            start_cursor_thread(handle.clone(), geo);
            start_telemetry_thread(handle.clone());
            start_windows_thread(handle.clone());
            start_clipboard_thread(handle);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_settings,
            get_tasks,
            save_tasks,
            open_notch_tab,
            set_cat_color,
            set_cat_mode,
            set_cat_scale,
            set_cat_enabled,
            set_dock_visible,
            set_replace_taskbar,
            set_notch_theme,
            set_notch_shape,
            toggle_mute,
            toss_yarn,
            cat_action,
            set_notch_pinned,
            set_dock_bar_rect,
            set_dock_panel_rect,
            get_quick_state,
            set_volume,
            set_mute,
            set_brightness,
            set_radio,
            set_power_mode,
            system_shortcut,
            list_wifi,
            connect_wifi,
            disconnect_wifi,
            list_bluetooth,
            list_audio_devices,
            set_audio_device,
            get_power_details,
            set_power_plan,
            power_action,
            list_windows,
            activate_window,
            close_window,
            open_start,
            app_icon,
            launch,
            set_clipboard,
            media_action
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    app.run(|app_handle, event| {
        if let RunEvent::Exit = event {
            let dir = app_handle.state::<AppState>().config_dir.clone();
            taskbar::force_restore_native(&dir);
        }
    });
}
