//! Window enumeration, icon extraction, launching, and reliable window activation
//! for the Smooth-style floating taskbar.

use serde::Serialize;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WinEntry {
    pub hwnd: i64,
    pub title: String,
    pub exe: String,
    pub active: bool,
    pub minimized: bool,
    pub icon: Option<String>,
}

#[cfg(target_os = "windows")]
mod imp {
    use super::WinEntry;
    use base64::Engine;
    use std::collections::HashMap;
    use std::ffi::c_void;
    use std::path::Path;
    use std::sync::{Mutex, OnceLock};
    use windows::core::{w, HSTRING, PCWSTR, PWSTR};
    use windows::Win32::Foundation::{CloseHandle, BOOL, HWND, LPARAM, RECT, WPARAM};
    use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED};
    use windows::Win32::Graphics::Gdi::{
        DeleteObject, GetDC, GetDIBits, GetObjectW, ReleaseDC, BITMAP, BITMAPINFO,
        BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS, HGDIOBJ,
    };
    use windows::Win32::Storage::FileSystem::FILE_FLAGS_AND_ATTRIBUTES;
    use windows::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32,
        PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        keybd_event, SendInput, INPUT, INPUT_MOUSE, KEYBD_EVENT_FLAGS, KEYEVENTF_KEYUP, VK_LWIN,
    };
    use windows::Win32::UI::Shell::{
        SHGetFileInfoW, ShellExecuteW, SHFILEINFOW, SHGFI_ICON, SHGFI_LARGEICON,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        AllowSetForegroundWindow, DestroyIcon, EnumWindows, FindWindowExW, GetClassLongPtrW,
        GetClassNameW, GetForegroundWindow, GetIconInfo, GetLastActivePopup, GetWindow,
        GetWindowLongPtrW, GetWindowLongW, GetWindowRect, GetWindowTextLengthW, GetWindowTextW,
        GetWindowThreadProcessId, IsIconic, IsWindow, IsWindowVisible, IsZoomed, PostMessageW,
        SendMessageTimeoutW, SetForegroundWindow, ShowWindowAsync, SwitchToThisWindow, ASFW_ANY,
        GCLP_HICON, GWL_EXSTYLE, GWL_STYLE, GW_OWNER, HICON, ICONINFO, SC_MINIMIZE,
        SMTO_ABORTIFHUNG, SW_MINIMIZE, SW_RESTORE, SW_SHOWNORMAL, WM_CLOSE, WM_GETICON,
        WM_SYSCOMMAND, WS_CAPTION, WS_EX_APPWINDOW, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW,
        WS_EX_TRANSPARENT,
    };

    fn icon_cache() -> &'static Mutex<HashMap<String, Option<String>>> {
        static CACHE: OnceLock<Mutex<HashMap<String, Option<String>>>> = OnceLock::new();
        CACHE.get_or_init(|| Mutex::new(HashMap::new()))
    }

    fn to_hwnd(v: i64) -> HWND {
        HWND(v as isize as *mut c_void)
    }

    unsafe fn class_name(hwnd: HWND) -> String {
        let mut buf = [0u16; 128];
        let n = GetClassNameW(hwnd, &mut buf);
        String::from_utf16_lossy(&buf[..n.max(0) as usize])
    }

    unsafe fn exe_of(pid: u32) -> Option<String> {
        let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
        let mut buf = [0u16; 1024];
        let mut len = buf.len() as u32;
        let r = QueryFullProcessImageNameW(h, PROCESS_NAME_WIN32, PWSTR(buf.as_mut_ptr()), &mut len);
        let _ = CloseHandle(h);
        r.ok()?;
        Some(String::from_utf16_lossy(&buf[..len as usize]))
    }

    unsafe fn real_pid_of(hwnd: HWND, cls: &str) -> u32 {
        let mut pid = 0u32;
        GetWindowThreadProcessId(hwnd, Some(&mut pid));
        // Store / UWP apps live inside ApplicationFrameWindow owned by ApplicationFrameHost.exe;
        // inspect the inner Windows.UI.Core.CoreWindow to recover the real app executable.
        if cls == "ApplicationFrameWindow" {
            if let Ok(child) = FindWindowExW(hwnd, HWND::default(), w!("Windows.UI.Core.CoreWindow"), None) {
                if !child.0.is_null() {
                    let mut child_pid = 0u32;
                    GetWindowThreadProcessId(child, Some(&mut child_pid));
                    if child_pid != 0 {
                        return child_pid;
                    }
                }
            }
        }
        pid
    }

    unsafe fn is_task_window(hwnd: HWND) -> bool {
        if !IsWindowVisible(hwnd).as_bool() {
            return false;
        }
        if GetWindowTextLengthW(hwnd) == 0 {
            return false;
        }
        let ex = GetWindowLongPtrW(hwnd, GWL_EXSTYLE) as u32;
        let app_window = ex & WS_EX_APPWINDOW.0 != 0;
        if ex & WS_EX_TOOLWINDOW.0 != 0 && !app_window {
            return false;
        }
        if !app_window && (ex & WS_EX_NOACTIVATE.0 != 0) {
            return false;
        }
        if let Ok(owner) = GetWindow(hwnd, GW_OWNER) {
            if !owner.0.is_null() && !app_window {
                return false;
            }
        }
        let mut cloaked: u32 = 0;
        let _ = DwmGetWindowAttribute(
            hwnd,
            DWMWA_CLOAKED,
            &mut cloaked as *mut u32 as *mut c_void,
            std::mem::size_of::<u32>() as u32,
        );
        if cloaked != 0 {
            return false;
        }
        let cls = class_name(hwnd);
        if cls == "Progman" || cls == "Shell_TrayWnd" || cls == "Shell_SecondaryTrayWnd" || cls == "WorkerW" {
            return false;
        }
        let mut pid = 0u32;
        GetWindowThreadProcessId(hwnd, Some(&mut pid));
        if pid == std::process::id() {
            return false;
        }
        true
    }

    unsafe extern "system" fn enum_cb(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let v = &mut *(lparam.0 as *mut Vec<HWND>);
        if is_task_window(hwnd) {
            v.push(hwnd);
        }
        BOOL(1)
    }

    unsafe fn hicon_png_b64(hicon: HICON) -> Option<String> {
        let mut ii = ICONINFO::default();
        GetIconInfo(hicon, &mut ii).ok()?;
        let result = (|| {
            if ii.hbmColor.is_invalid() {
                return None;
            }
            let mut bm = BITMAP::default();
            GetObjectW(
                HGDIOBJ(ii.hbmColor.0),
                std::mem::size_of::<BITMAP>() as i32,
                Some(&mut bm as *mut BITMAP as *mut c_void),
            );
            let (w, h) = (bm.bmWidth, bm.bmHeight);
            if w <= 0 || h <= 0 || w > 256 || h > 256 {
                return None;
            }
            let mut bmi = BITMAPINFO {
                bmiHeader: BITMAPINFOHEADER {
                    biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                    biWidth: w,
                    biHeight: -h,
                    biPlanes: 1,
                    biBitCount: 32,
                    biCompression: BI_RGB.0,
                    ..Default::default()
                },
                ..Default::default()
            };
            let mut buf = vec![0u8; (w * h * 4) as usize];
            let hdc = GetDC(None);
            let lines = GetDIBits(
                hdc,
                ii.hbmColor,
                0,
                h as u32,
                Some(buf.as_mut_ptr() as *mut c_void),
                &mut bmi,
                DIB_RGB_COLORS,
            );
            ReleaseDC(None, hdc);
            if lines == 0 {
                return None;
            }
            let has_alpha = buf.chunks_exact(4).any(|p| p[3] != 0);
            for p in buf.chunks_exact_mut(4) {
                p.swap(0, 2);
                if !has_alpha {
                    p[3] = 255;
                }
            }
            let mut out = Vec::new();
            {
                use image::ImageEncoder;
                let enc = image::codecs::png::PngEncoder::new(&mut out);
                enc.write_image(&buf, w as u32, h as u32, image::ExtendedColorType::Rgba8)
                    .ok()?;
            }
            Some(format!(
                "data:image/png;base64,{}",
                base64::engine::general_purpose::STANDARD.encode(out)
            ))
        })();
        if !ii.hbmColor.is_invalid() {
            let _ = DeleteObject(HGDIOBJ(ii.hbmColor.0));
        }
        if !ii.hbmMask.is_invalid() {
            let _ = DeleteObject(HGDIOBJ(ii.hbmMask.0));
        }
        result
    }

    pub fn icon_for_path(path: &str) -> Option<String> {
        {
            let cache = icon_cache().lock().ok()?;
            if let Some(v) = cache.get(&path.to_lowercase()) {
                return v.clone();
            }
        }
        let res = unsafe {
            let wide: Vec<u16> = path.encode_utf16().chain(std::iter::once(0)).collect();
            let mut info = SHFILEINFOW::default();
            let r = SHGetFileInfoW(
                PCWSTR(wide.as_ptr()),
                FILE_FLAGS_AND_ATTRIBUTES(0),
                Some(&mut info),
                std::mem::size_of::<SHFILEINFOW>() as u32,
                SHGFI_ICON | SHGFI_LARGEICON,
            );
            if r == 0 || info.hIcon.is_invalid() {
                None
            } else {
                let png = hicon_png_b64(info.hIcon);
                let _ = DestroyIcon(info.hIcon);
                png
            }
        };
        if let Ok(mut cache) = icon_cache().lock() {
            cache.insert(path.to_lowercase(), res.clone());
        }
        res
    }

    unsafe fn window_icon(hwnd: HWND) -> Option<String> {
        let mut res: usize = 0;
        let mut hicon = 0usize;
        let r = SendMessageTimeoutW(
            hwnd,
            WM_GETICON,
            WPARAM(1),
            LPARAM(0),
            SMTO_ABORTIFHUNG,
            80,
            Some(&mut res),
        );
        if r.0 != 0 && res != 0 {
            hicon = res;
        }
        if hicon == 0 {
            hicon = GetClassLongPtrW(hwnd, GCLP_HICON);
        }
        if hicon == 0 {
            return None;
        }
        hicon_png_b64(HICON(hicon as *mut c_void))
    }

    pub fn list_windows() -> Vec<WinEntry> {
        unsafe {
            let mut hwnds: Vec<HWND> = Vec::new();
            let _ = EnumWindows(Some(enum_cb), LPARAM(&mut hwnds as *mut Vec<HWND> as isize));
            let fg = GetForegroundWindow();
            let mut out = Vec::new();
            for hwnd in hwnds {
                let len = GetWindowTextLengthW(hwnd);
                let mut tbuf = vec![0u16; (len + 1) as usize];
                let n = GetWindowTextW(hwnd, &mut tbuf);
                let title = String::from_utf16_lossy(&tbuf[..n.max(0) as usize]);
                let cls = class_name(hwnd);
                let pid = real_pid_of(hwnd, &cls);
                let exe = exe_of(pid).unwrap_or_default();
                let is_frame_host = exe.to_lowercase().ends_with("applicationframehost.exe");
                let icon = if is_frame_host || exe.is_empty() {
                    let key = format!("hwnd:{}", hwnd.0 as isize);
                    let cached = icon_cache().lock().ok().and_then(|c| c.get(&key).cloned());
                    match cached {
                        Some(v) => v,
                        None => {
                            let v = window_icon(hwnd);
                            if let Ok(mut c) = icon_cache().lock() {
                                c.insert(key, v.clone());
                            }
                            v
                        }
                    }
                } else {
                    icon_for_path(&exe).or_else(|| window_icon(hwnd))
                };
                out.push(WinEntry {
                    hwnd: hwnd.0 as isize as i64,
                    title,
                    exe,
                    active: hwnd == fg,
                    minimized: IsIconic(hwnd).as_bool(),
                    icon,
                });
            }
            out
        }
    }

    /// Grants foreground activation privilege cleanly without sending fake Alt keystrokes.
    unsafe fn grant_foreground() {
        let _ = AllowSetForegroundWindow(ASFW_ANY);
        let nothing = [INPUT {
            r#type: INPUT_MOUSE,
            ..Default::default()
        }];
        let _ = SendInput(&nothing, core::mem::size_of::<INPUT>() as i32);
    }

    pub fn activate(hwnd: i64) {
        unsafe {
            let h = to_hwnd(hwnd);
            if !IsWindow(h).as_bool() {
                return;
            }
            let raw_popup = GetLastActivePopup(h);
            let popup = if !raw_popup.0.is_null() && IsWindow(raw_popup).as_bool() {
                raw_popup
            } else {
                h
            };

            let fg = GetForegroundWindow();
            if (fg == h || fg == popup) && !IsIconic(h).as_bool() {
                if !ShowWindowAsync(h, SW_MINIMIZE).as_bool() {
                    let _ = PostMessageW(h, WM_SYSCOMMAND, WPARAM(SC_MINIMIZE as usize), LPARAM(0));
                }
                return;
            }

            if IsIconic(h).as_bool() && !ShowWindowAsync(h, SW_RESTORE).as_bool() {
                grant_foreground();
                SwitchToThisWindow(h, true);
            }

            grant_foreground();
            let _ = SetForegroundWindow(popup);
            if GetForegroundWindow() != popup {
                SwitchToThisWindow(popup, true);
            }
        }
    }

    pub fn launch_target(target: &str) -> Result<(), String> {
        unsafe {
            grant_foreground();
            let dir_h = Path::new(target)
                .parent()
                .filter(|p| p.is_dir())
                .map(|p| HSTRING::from(p.as_os_str()))
                .unwrap_or_default();
            let dir_ptr = if dir_h.is_empty() {
                PCWSTR::null()
            } else {
                PCWSTR(dir_h.as_ptr())
            };
            let target_h = HSTRING::from(target);
            let r = ShellExecuteW(
                HWND::default(),
                w!("open"),
                &target_h,
                PCWSTR::null(),
                dir_ptr,
                SW_SHOWNORMAL,
            );
            if (r.0 as isize) > 32 {
                return Ok(());
            }
            let r2 = ShellExecuteW(
                HWND::default(),
                w!("open"),
                w!("explorer.exe"),
                &target_h,
                PCWSTR::null(),
                SW_SHOWNORMAL,
            );
            if (r2.0 as isize) > 32 {
                Ok(())
            } else {
                Err(format!("Không thể mở: {target}"))
            }
        }
    }

    pub fn close(hwnd: i64) {
        unsafe {
            let _ = PostMessageW(to_hwnd(hwnd), WM_CLOSE, WPARAM(0), LPARAM(0));
        }
    }

    pub fn press_win_key() {
        unsafe {
            grant_foreground();
            keybd_event(VK_LWIN.0 as u8, 0, KEYBD_EVENT_FLAGS(0), 0);
            keybd_event(VK_LWIN.0 as u8, 0, KEYEVENTF_KEYUP, 0);
        }
    }

    /// True ONLY for genuine borderless/exclusive fullscreen apps (games, fullscreen video).
    /// Maximized desktop windows (even when native taskbar is auto-hidden and work area fills
    /// the whole screen) MUST return `false` so our dock and notch never disappear!
    pub fn foreground_fullscreen(mx: i32, my: i32, mw: u32, mh: u32) -> bool {
        unsafe {
            let h = GetForegroundWindow();
            if h.0.is_null() {
                return false;
            }
            let cls = class_name(h);
            if cls == "Progman"
                || cls == "WorkerW"
                || cls == "Shell_TrayWnd"
                || cls == "Shell_SecondaryTrayWnd"
            {
                return false;
            }
            let mut pid = 0u32;
            GetWindowThreadProcessId(h, Some(&mut pid));
            if pid == std::process::id() {
                return false;
            }
            if IsZoomed(h).as_bool() {
                return false;
            }
            let ex = GetWindowLongPtrW(h, GWL_EXSTYLE) as u32;
            if (ex & (WS_EX_TRANSPARENT.0 | WS_EX_NOACTIVATE.0 | WS_EX_TOOLWINDOW.0)) != 0 {
                return false;
            }
            let style = GetWindowLongW(h, GWL_STYLE) as u32;
            if (style & WS_CAPTION.0) != 0 {
                return false;
            }
            let mut r = RECT::default();
            if GetWindowRect(h, &mut r).is_err() {
                return false;
            }
            r.left <= mx
                && r.top <= my
                && r.right >= mx + mw as i32
                && r.bottom >= my + mh as i32
        }
    }
}

#[cfg(target_os = "windows")]
pub use imp::*;

#[cfg(not(target_os = "windows"))]
mod stub {
    use super::WinEntry;
    pub fn icon_for_path(_p: &str) -> Option<String> { None }
    pub fn list_windows() -> Vec<WinEntry> { Vec::new() }
    pub fn activate(_h: i64) {}
    pub fn launch_target(target: &str) -> Result<(), String> {
        let _ = std::process::Command::new("xdg-open").arg(target).spawn();
        Ok(())
    }
    pub fn close(_h: i64) {}
    pub fn press_win_key() {}
    pub fn foreground_fullscreen(_x: i32, _y: i32, _w: u32, _h: u32) -> bool { false }
}
#[cfg(not(target_os = "windows"))]
pub use stub::*;
