//! Safe hiding & restoration of the native Windows taskbar (modeled on `fursonek/smooth`),
//! with a background queue for hiding so a busy Explorer never stalls the UI thread,
//! plus battery status & volume mute helpers.

use std::path::{Path, PathBuf};

fn state_file(app_dir: &Path) -> PathBuf {
    app_dir.join("taskbar_state.txt")
}

#[cfg(target_os = "windows")]
mod imp {
    use super::state_file;
    use std::path::Path;
    use std::sync::atomic::{AtomicBool, Ordering::SeqCst};
    use std::sync::mpsc::{channel, Sender};
    use std::sync::OnceLock;
    use windows::core::{w, PWSTR};
    use windows::Win32::Foundation::{CloseHandle, HWND, LPARAM};
    use windows::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};
    use windows::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32,
        PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYBD_EVENT_FLAGS, KEYEVENTF_KEYUP,
        VK_VOLUME_MUTE,
    };
    use windows::Win32::UI::Shell::{
        SHAppBarMessage, ABM_GETSTATE, ABM_SETSTATE, ABS_ALWAYSONTOP, ABS_AUTOHIDE, APPBARDATA,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        FindWindowExW, GetWindowThreadProcessId, IsWindowVisible, ShowWindowAsync, SW_HIDE,
        SW_SHOWNA,
    };

    static RESTORING: AtomicBool = AtomicBool::new(false);

    fn ask_explorer(job: impl FnOnce() + Send + 'static) {
        type Job = Box<dyn FnOnce() + Send>;
        static TX: OnceLock<Sender<Job>> = OnceLock::new();
        let tx = TX.get_or_init(|| {
            let (tx, rx) = channel::<Job>();
            std::thread::spawn(move || {
                for f in rx {
                    f();
                }
            });
            tx
        });
        let _ = tx.send(Box::new(job));
    }

    fn is_explorer_pid(pid: u32) -> bool {
        unsafe {
            let Ok(h) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else {
                return false;
            };
            let mut buf = [0u16; 1024];
            let mut len = buf.len() as u32;
            let ok =
                QueryFullProcessImageNameW(h, PROCESS_NAME_WIN32, PWSTR(buf.as_mut_ptr()), &mut len)
                    .is_ok();
            let _ = CloseHandle(h);
            if !ok {
                return false;
            }
            let p = String::from_utf16_lossy(&buf[..len as usize]).to_lowercase();
            p.ends_with("\\explorer.exe")
        }
    }

    pub fn explorer_bars() -> Vec<HWND> {
        let mut out = Vec::new();
        let my_pid = std::process::id();
        unsafe {
            for cls in [w!("Shell_TrayWnd"), w!("Shell_SecondaryTrayWnd")] {
                let mut after = HWND::default();
                while let Ok(h) = FindWindowExW(HWND::default(), after, cls, None) {
                    if h.0.is_null() {
                        break;
                    }
                    let mut pid = 0u32;
                    GetWindowThreadProcessId(h, Some(&mut pid));
                    if pid != my_pid && is_explorer_pid(pid) {
                        out.push(h);
                    }
                    after = h;
                }
            }
        }
        out
    }

    fn appbar_data(h: HWND) -> APPBARDATA {
        APPBARDATA {
            cbSize: core::mem::size_of::<APPBARDATA>() as u32,
            hWnd: h,
            ..Default::default()
        }
    }

    fn set_taskbar_state(state: u32) {
        if let Some(h) = explorer_bars().first().copied() {
            let mut d = appbar_data(h);
            d.lParam = LPARAM(state as isize);
            unsafe {
                let _ = SHAppBarMessage(ABM_SETSTATE, &mut d);
            }
        }
    }

    pub fn hide_native(app_dir: &Path) {
        let note = state_file(app_dir);
        let dir_buf = app_dir.to_path_buf();
        RESTORING.store(false, SeqCst);
        ask_explorer(move || {
            if RESTORING.load(SeqCst) {
                return;
            }
            if !note.exists() {
                let mut d = appbar_data(HWND::default());
                let prev = unsafe { SHAppBarMessage(ABM_GETSTATE, &mut d) } as u32;
                let _ = std::fs::write(&note, prev.to_string());
            }
            keep_hidden(&dir_buf);
            set_taskbar_state(ABS_AUTOHIDE);
            keep_hidden(&dir_buf);
        });
    }

    pub fn keep_hidden(app_dir: &Path) {
        if RESTORING.load(SeqCst) || !state_file(app_dir).exists() {
            return;
        }
        for h in explorer_bars() {
            unsafe {
                if IsWindowVisible(h).as_bool() {
                    let _ = ShowWindowAsync(h, SW_HIDE);
                }
            }
        }
    }

    pub fn restore_native(app_dir: &Path) {
        let note = state_file(app_dir);
        let Ok(saved) = std::fs::read_to_string(&note) else {
            return;
        };
        let bars = explorer_bars();
        if bars.is_empty() {
            return;
        }
        RESTORING.store(true, SeqCst);
        for h in &bars {
            unsafe {
                let _ = ShowWindowAsync(*h, SW_SHOWNA);
            }
        }
        let prev_state: u32 = saved.trim().parse().unwrap_or(ABS_ALWAYSONTOP);
        set_taskbar_state(prev_state);
        let _ = std::fs::remove_file(&note);
        for h in &bars {
            unsafe {
                let _ = ShowWindowAsync(*h, SW_SHOWNA);
            }
        }
        RESTORING.store(false, SeqCst);
    }

    /// Always attempts to bring the native Windows taskbar back — even if `taskbar_state.txt`
    /// is missing or already deleted (e.g. after an abnormal termination or manual recovery).
    pub fn force_restore_native(app_dir: &Path) {
        let note = state_file(app_dir);
        let saved = std::fs::read_to_string(&note).ok();
        let bars = explorer_bars();
        if bars.is_empty() {
            return;
        }
        RESTORING.store(true, SeqCst);
        for h in &bars {
            unsafe {
                let _ = ShowWindowAsync(*h, SW_SHOWNA);
            }
        }
        let target_state: u32 = match saved {
            Some(txt) => txt.trim().parse().unwrap_or(ABS_ALWAYSONTOP),
            None => {
                let mut d = appbar_data(HWND::default());
                let cur = unsafe { SHAppBarMessage(ABM_GETSTATE, &mut d) } as u32;
                cur & !ABS_AUTOHIDE
            }
        };
        set_taskbar_state(target_state);
        if note.exists() {
            let _ = std::fs::remove_file(&note);
        }
        for h in &bars {
            unsafe {
                let _ = ShowWindowAsync(*h, SW_SHOWNA);
            }
        }
        RESTORING.store(false, SeqCst);
    }

    pub fn get_battery_status() -> (Option<u8>, bool) {
        unsafe {
            let mut sps = SYSTEM_POWER_STATUS::default();
            if GetSystemPowerStatus(&mut sps).is_err() {
                return (None, false);
            }
            // 128 = no system battery (desktop PC), 255 = unknown
            if (sps.BatteryFlag & 128) != 0 || sps.BatteryLifePercent == 255 {
                return (None, false);
            }
            (Some(sps.BatteryLifePercent.min(100)), sps.ACLineStatus == 1)
        }
    }

    pub fn toggle_volume_mute() {
        let inputs = [
            INPUT {
                r#type: INPUT_KEYBOARD,
                Anonymous: INPUT_0 {
                    ki: KEYBDINPUT {
                        wVk: VK_VOLUME_MUTE,
                        wScan: 0,
                        dwFlags: KEYBD_EVENT_FLAGS(0),
                        time: 0,
                        dwExtraInfo: 0,
                    },
                },
            },
            INPUT {
                r#type: INPUT_KEYBOARD,
                Anonymous: INPUT_0 {
                    ki: KEYBDINPUT {
                        wVk: VK_VOLUME_MUTE,
                        wScan: 0,
                        dwFlags: KEYEVENTF_KEYUP,
                        time: 0,
                        dwExtraInfo: 0,
                    },
                },
            },
        ];
        unsafe {
            let _ = SendInput(&inputs, core::mem::size_of::<INPUT>() as i32);
        }
    }
}

#[cfg(target_os = "windows")]
pub use imp::*;

#[cfg(not(target_os = "windows"))]
mod stub {
    use std::path::Path;
    pub fn hide_native(_dir: &Path) {}
    pub fn keep_hidden(_dir: &Path) {}
    pub fn restore_native(_dir: &Path) {}
    pub fn force_restore_native(_dir: &Path) {}
    pub fn get_battery_status() -> (Option<u8>, bool) { (None, false) }
    pub fn toggle_volume_mute() {}
}
#[cfg(not(target_os = "windows"))]
pub use stub::*;
