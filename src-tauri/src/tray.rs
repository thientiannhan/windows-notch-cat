use std::sync::atomic::Ordering;
use std::sync::OnceLock;

use tauri::menu::{CheckMenuItem, MenuBuilder, MenuItem, PredefinedMenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Manager};

use crate::{
    position_windows, read_geo, save_and_broadcast_settings, taskbar, win32, AppState, CAT_COLORS,
    CAT_MODES,
};

struct TrayItems {
    notch: CheckMenuItem<tauri::Wry>,
    dock: CheckMenuItem<tauri::Wry>,
    replace_tb: CheckMenuItem<tauri::Wry>,
}

static ITEMS: OnceLock<TrayItems> = OnceLock::new();

pub fn apply_cat_color(app: &AppHandle, color: &str) {
    if !CAT_COLORS.contains(&color) {
        return;
    }
    if let Ok(mut s) = app.state::<AppState>().settings.lock() {
        s.cat_color = color.to_string();
    }
    save_and_broadcast_settings(app);
}

pub fn apply_cat_mode(app: &AppHandle, mode: &str) {
    if !CAT_MODES.contains(&mode) {
        return;
    }
    if let Ok(mut s) = app.state::<AppState>().settings.lock() {
        s.cat_mode = mode.to_string();
    }
    save_and_broadcast_settings(app);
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
    if which == "cat" {
        return;
    }
    let (flag, item) = match which {
        "notch" => (&state.notch_visible, ITEMS.get().map(|i| &i.notch)),
        _ => (&state.dock_visible, ITEMS.get().map(|i| &i.dock)),
    };
    flag.store(next, Ordering::Relaxed);
    if let Some(item) = item {
        let _ = item.set_checked(next);
    }
    if let Ok(mut s) = state.settings.lock() {
        if which == "notch" {
            s.notch_visible = next;
        } else {
            s.dock_visible = next;
        }
    }
    // Never leave the user without a taskbar if they hide the custom dock
    if which == "dock" && !next && state.replace_taskbar.load(Ordering::Relaxed) {
        apply_replace_taskbar(app, false);
        return;
    }
    save_and_broadcast_settings(app);
    sync_visibility(app);
}

fn toggle(app: &AppHandle, which: &str) {
    let state = app.state::<AppState>();
    let cur = match which {
        "notch" => state.notch_visible.load(Ordering::Relaxed),
        _ => state.dock_visible.load(Ordering::Relaxed),
    };
    set_toggle(app, which, !cur);
}

pub fn setup_tray(app: &AppHandle) -> tauri::Result<()> {
    let (notch_on, dock_on, replace_on) = {
        let st = app.state::<AppState>();
        let s = st.settings.lock().map(|s| s.clone()).unwrap_or_default();
        (s.notch_visible, s.dock_visible, s.replace_taskbar)
    };

    let toggle_notch = CheckMenuItem::with_id(app, "toggle_notch", "Hiện tai thỏ (Notch)", true, notch_on, None::<&str>)?;
    let toggle_dock = CheckMenuItem::with_id(app, "toggle_dock", "Hiện thanh taskbar nổi", true, dock_on, None::<&str>)?;
    let toggle_replace = CheckMenuItem::with_id(app, "toggle_replace_taskbar", "Thay thế Taskbar Windows", true, replace_on, None::<&str>)?;
    let restore_tb = MenuItem::with_id(app, "restore_taskbar", "Khôi phục Taskbar Windows", true, None::<&str>)?;
    let sep = PredefinedMenuItem::separator(app)?;
    let quit = MenuItem::with_id(app, "quit", "Thoát ứng dụng", true, None::<&str>)?;

    let menu = MenuBuilder::new(app)
        .items(&[
            &toggle_notch,
            &toggle_dock,
            &toggle_replace,
            &restore_tb,
            &sep,
            &quit,
        ])
        .build()?;

    let _ = ITEMS.set(TrayItems {
        notch: toggle_notch,
        dock: toggle_dock,
        replace_tb: toggle_replace,
    });

    let mut builder = TrayIconBuilder::with_id("notch-cat-tray")
        .tooltip("Windows Notch & Dock")
        .menu(&menu)
        .show_menu_on_left_click(false);
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }

    builder
        .on_menu_event(move |app, event| match event.id().as_ref() {
            "toggle_notch" => toggle(app, "notch"),
            "toggle_dock" => toggle(app, "dock"),
            "toggle_replace_taskbar" => {
                let cur = app.state::<AppState>().replace_taskbar.load(Ordering::Relaxed);
                apply_replace_taskbar(app, !cur);
            }
            "restore_taskbar" => apply_replace_taskbar(app, false),
            "quit" => {
                let dir = app.state::<AppState>().config_dir.clone();
                taskbar::force_restore_native(&dir);
                app.exit(0);
            }
            _ => {}
        })
        .build(app)?;

    Ok(())
}
