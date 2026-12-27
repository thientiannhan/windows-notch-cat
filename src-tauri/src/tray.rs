use std::sync::atomic::Ordering;
use std::sync::OnceLock;

use tauri::menu::{CheckMenuItem, MenuBuilder, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Emitter, Manager};

use crate::{
    position_windows, read_geo, save_and_broadcast_settings, taskbar, win32, AppState, CAT_COLORS,
    CAT_MODES,
};

struct TrayItems {
    cat: CheckMenuItem<tauri::Wry>,
    notch: CheckMenuItem<tauri::Wry>,
    dock: CheckMenuItem<tauri::Wry>,
    replace_tb: CheckMenuItem<tauri::Wry>,
    colors: Vec<(&'static str, CheckMenuItem<tauri::Wry>)>,
    modes: Vec<(&'static str, CheckMenuItem<tauri::Wry>)>,
}

static ITEMS: OnceLock<TrayItems> = OnceLock::new();

fn color_label(key: &str) -> &'static str {
    match key {
        "black" => "Midnight (Đen)",
        "orange" => "Marmalade (Cam)",
        "white" => "Snow (Trắng)",
        "calico" => "Calico (Tam thể)",
        "ragdoll" => "Siamese / Ragdoll",
        "mochi" => "Mochi Hồng",
        "kitsune" => "Fox (Cáo)",
        "galaxy" => "Galaxy",
        "shorthair" => "Smoke (BSH)",
        "tuxedo" => "Tuxedo",
        "gray" => "Smoke (Xám)",
        "cream" => "Cream (Kem)",
        "puppy3d" => "Puppy 3D",
        "panda" => "Panda Mập 3D Chibi",
        "samoyed" => "Cún Bông Trắng (2D)",
        "shiba" => "Shiba Vàng (2D)",
        "corgi" => "Corgi Chibi (2D)",
        "shiba_black" => "Shiba Đen (2D)",
        "golden" => "Golden Tai Cụp (2D)",
        "custom_dog" => "Cún Tùy Chỉnh (2×2)",
        _ => "Midnight (Đen)",
    }
}

fn mode_label(key: &str) -> &'static str {
    match key {
        "follow" => "Đi theo chuột",
        "roam" => "Đi dạo",
        _ => "Ngủ",
    }
}

pub fn apply_cat_color(app: &AppHandle, color: &str) {
    if !CAT_COLORS.contains(&color) {
        return;
    }
    let state = app.state::<AppState>();
    let mut woke = false;
    if let Ok(mut s) = state.settings.lock() {
        s.cat_color = color.to_string();
        if s.cat_mode == "sleep" {
            s.cat_mode = "follow".to_string();
            woke = true;
        }
    }
    if let Some(items) = ITEMS.get() {
        for (k, item) in &items.colors {
            let _ = item.set_checked(*k == color);
        }
        if woke {
            for (k, item) in &items.modes {
                let _ = item.set_checked(*k == "follow");
            }
        }
    }
    if !state.cat_enabled.load(Ordering::Relaxed) {
        set_toggle(app, "cat", true);
    } else {
        save_and_broadcast_settings(app);
    }
    if let Some(w) = app.get_webview_window("cat-overlay") {
        let _ = w.emit("cat-color-changed", color);
        if woke {
            let _ = w.emit("cat-mode-changed", "follow");
            let _ = w.emit("cat-wake", ());
        }
    }
}

pub fn apply_cat_mode(app: &AppHandle, mode: &str) {
    if !CAT_MODES.contains(&mode) {
        return;
    }
    if let Ok(mut s) = app.state::<AppState>().settings.lock() {
        s.cat_mode = mode.to_string();
    }
    if let Some(items) = ITEMS.get() {
        for (k, item) in &items.modes {
            let _ = item.set_checked(*k == mode);
        }
    }
    save_and_broadcast_settings(app);
    if let Some(w) = app.get_webview_window("cat-overlay") {
        let _ = w.emit("cat-mode-changed", mode);
    }
}

pub fn apply_replace_taskbar(app: &AppHandle, replace: bool) {
    let state = app.state::<AppState>();
    let dir = state.config_dir.clone();
    state.replace_taskbar.store(replace, Ordering::Relaxed);
    if let Some(items) = ITEMS.get() {
        let _ = items.replace_tb.set_checked(replace);
    }
    if let Ok(mut s) = state.settings.lock() {
        s.replace_taskbar = replace;
    }
    if replace {
        taskbar::hide_native(&dir);
        crate::guard::spawn_guard(&dir);
    } else {
        taskbar::force_restore_native(&dir);
    }
    let geo = read_geo(app);
    position_windows(app, geo);
    save_and_broadcast_settings(app);
    sync_visibility(app);
}

pub fn sync_visibility(app: &AppHandle) {
    let state = app.state::<AppState>();
    let fs = state.fullscreen.load(Ordering::Relaxed);

    if let Some(w) = app.get_webview_window("cat-overlay") {
        if state.cat_enabled.load(Ordering::Relaxed) {
            let _ = w.show();
            win32::apply_cat_click_through(&w);
            let _ = w.set_always_on_top(true);
        } else {
            let _ = w.hide();
        }
    }

    if let Some(w) = app.get_webview_window("notch-window") {
        if state.notch_visible.load(Ordering::Relaxed) && !fs {
            let _ = w.show();
            win32::apply_notch_base_style(&w);
            let interactive = state.notch_pinned.load(Ordering::Relaxed)
                || state.notch_interactive.load(Ordering::Relaxed);
            win32::set_notch_click_through(&w, !interactive);
            let _ = w.set_always_on_top(true);
        } else {
            let _ = w.hide();
        }
    }

    if let Some(w) = app.get_webview_window("dock-window") {
        if state.dock_visible.load(Ordering::Relaxed) && !fs {
            let _ = w.show();
            win32::apply_notch_base_style(&w);
            let interactive = state.dock_interactive.load(Ordering::Relaxed);
            let allow_act = state.dock_allow_activate.load(Ordering::Relaxed);
            win32::set_window_click_through(&w, !interactive, allow_act);
            let _ = w.set_always_on_top(true);
        } else {
            let _ = w.hide();
        }
    }
}

pub fn set_toggle(app: &AppHandle, which: &str, next: bool) {
    let state = app.state::<AppState>();
    let (flag, item) = match which {
        "cat" => (&state.cat_enabled, ITEMS.get().map(|i| &i.cat)),
        "notch" => (&state.notch_visible, ITEMS.get().map(|i| &i.notch)),
        _ => (&state.dock_visible, ITEMS.get().map(|i| &i.dock)),
    };
    flag.store(next, Ordering::Relaxed);
    if let Some(item) = item {
        let _ = item.set_checked(next);
    }
    let mut woke = false;
    if let Ok(mut s) = state.settings.lock() {
        match which {
            "cat" => {
                s.cat_enabled = next;
                if next && s.cat_mode == "sleep" {
                    s.cat_mode = "follow".to_string();
                    woke = true;
                }
            }
            "notch" => s.notch_visible = next,
            _ => s.dock_visible = next,
        }
    }
    if woke {
        if let Some(items) = ITEMS.get() {
            for (k, item) in &items.modes {
                let _ = item.set_checked(*k == "follow");
            }
        }
    }
    // Never leave the user without a taskbar if they hide the custom dock
    if which == "dock" && !next && state.replace_taskbar.load(Ordering::Relaxed) {
        apply_replace_taskbar(app, false);
        return;
    }
    save_and_broadcast_settings(app);
    sync_visibility(app);
    if which == "cat" && next {
        if let Some(w) = app.get_webview_window("cat-overlay") {
            if woke {
                let _ = w.emit("cat-mode-changed", "follow");
            }
            let _ = w.emit("cat-wake", ());
        }
    }
}

fn toggle(app: &AppHandle, which: &str) {
    let state = app.state::<AppState>();
    let cur = match which {
        "cat" => state.cat_enabled.load(Ordering::Relaxed),
        "notch" => state.notch_visible.load(Ordering::Relaxed),
        _ => state.dock_visible.load(Ordering::Relaxed),
    };
    set_toggle(app, which, !cur);
}

pub fn setup_tray(app: &AppHandle) -> tauri::Result<()> {
    let (cur_color, cur_mode, cat_on, notch_on, dock_on, replace_on) = {
        let st = app.state::<AppState>();
        let s = st.settings.lock().map(|s| s.clone()).unwrap_or_default();
        (
            s.cat_color,
            s.cat_mode,
            s.cat_enabled,
            s.notch_visible,
            s.dock_visible,
            s.replace_taskbar,
        )
    };

    let toggle_cat = CheckMenuItem::with_id(app, "toggle_cat", "Bật thú cưng màn hình", true, cat_on, None::<&str>)?;
    let toggle_notch = CheckMenuItem::with_id(app, "toggle_notch", "Hiện tai thỏ", true, notch_on, None::<&str>)?;
    let toggle_dock = CheckMenuItem::with_id(app, "toggle_dock", "Hiện thanh taskbar nổi", true, dock_on, None::<&str>)?;
    let toggle_replace = CheckMenuItem::with_id(app, "toggle_replace_taskbar", "Thay thế Taskbar Windows", true, replace_on, None::<&str>)?;
    let restore_tb = MenuItem::with_id(app, "restore_taskbar", "Khôi phục Taskbar Windows", true, None::<&str>)?;

    let mut colors = Vec::new();
    for key in CAT_COLORS {
        let id = format!("color_{key}");
        colors.push((key, CheckMenuItem::with_id(app, id, color_label(key), true, key == cur_color, None::<&str>)?));
    }
    let mut modes = Vec::new();
    for key in CAT_MODES {
        let id = format!("mode_{key}");
        modes.push((key, CheckMenuItem::with_id(app, id, mode_label(key), true, key == cur_mode, None::<&str>)?));
    }

    let cat_refs: Vec<&dyn tauri::menu::IsMenuItem<tauri::Wry>> = colors[..14]
        .iter()
        .map(|(_, i)| i as &dyn tauri::menu::IsMenuItem<tauri::Wry>)
        .collect();
    let dog_refs: Vec<&dyn tauri::menu::IsMenuItem<tauri::Wry>> = colors[14..]
        .iter()
        .map(|(_, i)| i as &dyn tauri::menu::IsMenuItem<tauri::Wry>)
        .collect();
    let mode_refs: Vec<&dyn tauri::menu::IsMenuItem<tauri::Wry>> = modes
        .iter()
        .map(|(_, i)| i as &dyn tauri::menu::IsMenuItem<tauri::Wry>)
        .collect();

    let cat_menu = Submenu::with_items(app, "Cat Cursor 3D", true, &cat_refs)?;
    let dog_menu = Submenu::with_items(app, "Cún Chibi (Sprite / 3D)", true, &dog_refs)?;
    let mode_menu = Submenu::with_items(app, "Chế độ thú cưng", true, &mode_refs)?;

    let wave = MenuItem::with_id(app, "cat_wave", "Vẫy tay chào", true, None::<&str>)?;
    let toss = MenuItem::with_id(app, "toss_yarn", "Ném cuộn len", true, None::<&str>)?;
    let loading = MenuItem::with_id(app, "cat_loading", "Bật Loading trên trán", true, None::<&str>)?;
    let sep1 = PredefinedMenuItem::separator(app)?;
    let sep2 = PredefinedMenuItem::separator(app)?;
    let quit = MenuItem::with_id(app, "quit", "Thoát ứng dụng", true, None::<&str>)?;

    let menu = MenuBuilder::new(app)
        .items(&[
            &toggle_cat,
            &cat_menu,
            &dog_menu,
            &mode_menu,
            &wave,
            &toss,
            &loading,
            &sep1,
            &toggle_notch,
            &toggle_dock,
            &toggle_replace,
            &restore_tb,
            &sep2,
            &quit,
        ])
        .build()?;

    let _ = ITEMS.set(TrayItems {
        cat: toggle_cat,
        notch: toggle_notch,
        dock: toggle_dock,
        replace_tb: toggle_replace,
        colors,
        modes,
    });

    let mut builder = TrayIconBuilder::with_id("notch-cat-tray")
        .tooltip("windows-notch-cat")
        .menu(&menu)
        .show_menu_on_left_click(false);
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }

    builder
        .on_menu_event(move |app, event| {
            let id = event.id().as_ref().to_string();
            match id.as_str() {
                "toggle_cat" => toggle(app, "cat"),
                "toggle_notch" => toggle(app, "notch"),
                "toggle_dock" => toggle(app, "dock"),
                "toggle_replace_taskbar" => {
                    let cur = app.state::<AppState>().replace_taskbar.load(Ordering::Relaxed);
                    apply_replace_taskbar(app, !cur);
                }
                "restore_taskbar" => apply_replace_taskbar(app, false),
                "cat_wave" => {
                    if let Some(w) = app.get_webview_window("cat-overlay") {
                        let _ = w.emit("cat-action", "wave");
                    }
                }
                "toss_yarn" => {
                    if let Some(w) = app.get_webview_window("cat-overlay") {
                        let _ = w.emit("cat-toss", ());
                    }
                }
                "cat_loading" => {
                    if let Some(w) = app.get_webview_window("cat-overlay") {
                        let _ = w.emit("cat-action", "loading");
                    }
                }
                "quit" => {
                    let dir = app.state::<AppState>().config_dir.clone();
                    taskbar::force_restore_native(&dir);
                    app.exit(0);
                }
                other => {
                    if let Some(c) = other.strip_prefix("color_") {
                        apply_cat_color(app, c);
                    } else if let Some(m) = other.strip_prefix("mode_") {
                        apply_cat_mode(app, m);
                    }
                }
            }
        })
        .build(app)?;

    Ok(())
}
