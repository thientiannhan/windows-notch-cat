use std::sync::atomic::{AtomicI32, AtomicU32, Ordering};
use std::sync::OnceLock;
use tauri::WebviewWindow;

#[cfg(target_os = "windows")]
use windows::core::PCWSTR;
#[cfg(target_os = "windows")]
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, POINT, WPARAM};
#[cfg(target_os = "windows")]
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
#[cfg(target_os = "windows")]
use windows::Win32::UI::Input::{
    GetRawInputData, RegisterRawInputDevices, HRAWINPUT, RAWINPUT, RAWINPUTDEVICE, RAWINPUTHEADER,
    RIDEV_INPUTSINK, RID_INPUT, RIM_TYPEMOUSE,
};
#[cfg(target_os = "windows")]
use windows::Win32::UI::Input::KeyboardAndMouse::{
    GetAsyncKeyState, VK_LBUTTON, VK_MBUTTON, VK_RBUTTON,
};
#[cfg(target_os = "windows")]
use windows::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, DispatchMessageW, GetCursorInfo, GetCursorPos,
    GetMessageW, GetSystemMetrics, GetWindowLongPtrW, LoadCursorW, RegisterClassW,
    SetWindowLongPtrW, TranslateMessage, CURSORINFO, GWL_EXSTYLE, HWND_MESSAGE, IDC_APPSTARTING,
    IDC_WAIT, MSG, SM_SWAPBUTTON, WINDOW_EX_STYLE, WINDOW_STYLE, WM_INPUT, WNDCLASSW,
    WS_EX_LAYERED, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_EX_TRANSPARENT,
};

static RAW_LEFT: AtomicU32 = AtomicU32::new(0);
static RAW_RIGHT: AtomicU32 = AtomicU32::new(0);
static RAW_MIDDLE: AtomicU32 = AtomicU32::new(0);
static RAW_WHEEL: AtomicI32 = AtomicI32::new(0);
static RAW_STARTED: OnceLock<()> = OnceLock::new();

#[cfg(target_os = "windows")]
unsafe extern "system" fn raw_wnd_proc(
    hwnd: HWND,
    msg: u32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    if msg == WM_INPUT {
        let mut raw = RAWINPUT::default();
        let mut size = core::mem::size_of::<RAWINPUT>() as u32;
        let copied = GetRawInputData(
            HRAWINPUT(lparam.0 as *mut core::ffi::c_void),
            RID_INPUT,
            Some(&mut raw as *mut _ as *mut core::ffi::c_void),
            &mut size,
            core::mem::size_of::<RAWINPUTHEADER>() as u32,
        );
        if copied != u32::MAX && copied > 0 && raw.header.dwType == RIM_TYPEMOUSE.0 {
            let flags = raw.data.mouse.Anonymous.Anonymous.usButtonFlags;
            let wheel = raw.data.mouse.Anonymous.Anonymous.usButtonData as i16;
            let swapped = GetSystemMetrics(SM_SWAPBUTTON) != 0;
            if (flags & 0x0001) != 0 {
                if swapped {
                    RAW_RIGHT.fetch_add(1, Ordering::Relaxed);
                } else {
                    RAW_LEFT.fetch_add(1, Ordering::Relaxed);
                }
            }
            if (flags & 0x0004) != 0 {
                if swapped {
                    RAW_LEFT.fetch_add(1, Ordering::Relaxed);
                } else {
                    RAW_RIGHT.fetch_add(1, Ordering::Relaxed);
                }
            }
            if (flags & 0x0010) != 0 {
                RAW_MIDDLE.fetch_add(1, Ordering::Relaxed);
            }
            if (flags & 0x0C00) != 0 {
                RAW_WHEEL.fetch_add(wheel as i32, Ordering::Relaxed);
            }
        }
    }
    DefWindowProcW(hwnd, msg, wparam, lparam)
}

/// Starts a lightweight background `HWND_MESSAGE` RawInput mouse sink so fast clicks,
/// middle/right clicks, and wheel scroll deltas are never dropped between 16ms polls.
pub fn start_raw_mouse_listener() {
    #[cfg(target_os = "windows")]
    {
        RAW_STARTED.get_or_init(|| {
            std::thread::spawn(|| unsafe {
                let class_name: Vec<u16> = "WncRawMouseSink\0".encode_utf16().collect();
                let hinstance = GetModuleHandleW(None).unwrap_or_default();
                let wc = WNDCLASSW {
                    lpfnWndProc: Some(raw_wnd_proc),
                    hInstance: hinstance.into(),
                    lpszClassName: PCWSTR(class_name.as_ptr()),
                    ..Default::default()
                };
                let _ = RegisterClassW(&wc);
                let Ok(hwnd) = CreateWindowExW(
                    WINDOW_EX_STYLE(0),
                    PCWSTR(class_name.as_ptr()),
                    PCWSTR(class_name.as_ptr()),
                    WINDOW_STYLE(0),
                    0,
                    0,
                    0,
                    0,
                    HWND_MESSAGE,
                    None,
                    hinstance,
                    None,
                ) else {
                    return;
                };
                let devices = [RAWINPUTDEVICE {
                    usUsagePage: 0x01,
                    usUsage: 0x02,
                    dwFlags: RIDEV_INPUTSINK,
                    hwndTarget: hwnd,
                }];
                let _ = RegisterRawInputDevices(
                    &devices,
                    core::mem::size_of::<RAWINPUTDEVICE>() as u32,
                );
                let mut msg = MSG::default();
                while GetMessageW(&mut msg, None, 0, 0).as_bool() {
                    let _ = TranslateMessage(&msg);
                    DispatchMessageW(&msg);
                }
            });
        });
    }
}

/// Drains accumulated global mouse click counts and wheel delta (in radians-scaled units).
pub fn drain_raw_mouse() -> (u32, u32, u32, f64) {
    let l = RAW_LEFT.swap(0, Ordering::Relaxed);
    let r = RAW_RIGHT.swap(0, Ordering::Relaxed);
    let m = RAW_MIDDLE.swap(0, Ordering::Relaxed);
    let w = RAW_WHEEL.swap(0, Ordering::Relaxed);
    (l, r, m, (w as f64 / 120.0) * 6.0)
}

#[cfg(target_os = "windows")]
fn to_win_hwnd(window: &WebviewWindow) -> Option<HWND> {
    let raw = window.hwnd().ok()?;
    Some(HWND(raw.0 as *mut core::ffi::c_void))
}

/// Makes `cat-overlay` 100% click-through, layered, hidden from Alt+Tab, and non-activating.
pub fn apply_cat_click_through(window: &WebviewWindow) {
    let _ = window.set_ignore_cursor_events(true);

    #[cfg(target_os = "windows")]
    if let Some(hwnd) = to_win_hwnd(window) {
        unsafe {
            let ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
            let target = ex_style
                | WS_EX_LAYERED.0 as isize
                | WS_EX_TRANSPARENT.0 as isize
                | WS_EX_TOOLWINDOW.0 as isize
                | WS_EX_NOACTIVATE.0 as isize;
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, target);
        }
    }
}

/// Applies base layered + toolwindow styles so floating chrome stays off Alt+Tab
/// and supports toggling click-through cleanly on hover.
pub fn apply_notch_base_style(window: &WebviewWindow) {
    #[cfg(target_os = "windows")]
    if let Some(hwnd) = to_win_hwnd(window) {
        unsafe {
            let ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
            let target = ex_style
                | WS_EX_LAYERED.0 as isize
                | WS_EX_TOOLWINDOW.0 as isize
                | WS_EX_NOACTIVATE.0 as isize;
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, target);
        }
    }
}

/// Dynamically toggles whether a floating window lets mouse clicks pass through.
pub fn set_window_click_through(window: &WebviewWindow, click_through: bool, allow_activate: bool) {
    let _ = window.set_ignore_cursor_events(click_through);

    #[cfg(target_os = "windows")]
    if let Some(hwnd) = to_win_hwnd(window) {
        unsafe {
            let ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
            let base = ex_style | WS_EX_LAYERED.0 as isize | WS_EX_TOOLWINDOW.0 as isize;
            let mut target = if click_through {
                base | WS_EX_TRANSPARENT.0 as isize
            } else {
                base & !(WS_EX_TRANSPARENT.0 as isize)
            };
            if allow_activate && !click_through {
                target &= !(WS_EX_NOACTIVATE.0 as isize);
            } else {
                target |= WS_EX_NOACTIVATE.0 as isize;
            }
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, target);
        }
    }
}

pub fn set_notch_click_through(window: &WebviewWindow, click_through: bool) {
    set_window_click_through(window, click_through, true);
}

pub fn set_dock_click_through(window: &WebviewWindow, click_through: bool) {
    set_window_click_through(window, click_through, false);
}

#[cfg(target_os = "windows")]
fn busy_cursors() -> (isize, isize) {
    static CURSORS: OnceLock<(isize, isize)> = OnceLock::new();
    *CURSORS.get_or_init(|| unsafe {
        let wait = LoadCursorW(None, IDC_WAIT).map(|h| h.0 as isize).unwrap_or(0);
        let appstart = LoadCursorW(None, IDC_APPSTARTING)
            .map(|h| h.0 as isize)
            .unwrap_or(0);
        (wait, appstart)
    })
}

/// Returns `(x, y, left_down, right_down, middle_down, cursor_busy)`.
pub fn get_cursor_and_buttons() -> Option<(i32, i32, bool, bool, bool, bool)> {
    #[cfg(target_os = "windows")]
    unsafe {
        let mut pt = POINT { x: 0, y: 0 };
        if GetCursorPos(&mut pt).is_ok() {
            let swapped = GetSystemMetrics(SM_SWAPBUTTON) != 0;
            let raw_left = GetAsyncKeyState(VK_LBUTTON.0 as i32) < 0;
            let raw_right = GetAsyncKeyState(VK_RBUTTON.0 as i32) < 0;
            let (left, right) = if swapped {
                (raw_right, raw_left)
            } else {
                (raw_left, raw_right)
            };
            let middle = GetAsyncKeyState(VK_MBUTTON.0 as i32) < 0;
            let (wait_h, appstart_h) = busy_cursors();
            let mut ci = CURSORINFO {
                cbSize: core::mem::size_of::<CURSORINFO>() as u32,
                ..Default::default()
            };
            let busy = GetCursorInfo(&mut ci).is_ok()
                && ((wait_h != 0 && ci.hCursor.0 as isize == wait_h)
                    || (appstart_h != 0 && ci.hCursor.0 as isize == appstart_h));
            return Some((pt.x, pt.y, left, right, middle, busy));
        }
        None
    }

    #[cfg(not(target_os = "windows"))]
    {
        None
    }
}
