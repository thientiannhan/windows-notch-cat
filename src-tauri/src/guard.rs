//! Double-detached watchdog process (modeled on `fursonek/smooth`):
//! waits for the main process to end — even via Task Manager, `Ctrl+C`, or crash —
//! and guarantees the native Windows taskbar comes back if no replacement instance took over.

#[cfg(target_os = "windows")]
mod imp {
    use std::os::windows::process::CommandExt;
    use std::path::Path;
    use std::process::Command;
    use std::sync::OnceLock;
    use std::time::Duration;
    use windows::core::{w, PCWSTR};
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Threading::{
        CreateMutexW, OpenMutexW, OpenProcess, WaitForSingleObject, CREATE_NEW_PROCESS_GROUP,
        DETACHED_PROCESS, INFINITE, PROCESS_SYNCHRONIZE, SYNCHRONIZATION_SYNCHRONIZE,
    };

    const MUTEX_NAME: PCWSTR = w!("Local\\WindowsNotchCat-Active");
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    const DETACH_FLAGS: u32 = CREATE_NEW_PROCESS_GROUP.0 | DETACHED_PROCESS.0 | CREATE_NO_WINDOW;

    static MUTEX_HOLD: OnceLock<isize> = OnceLock::new();

    /// Creates and holds a named mutex for the lifetime of the main process.
    /// Windows automatically closes it when the process exits or is terminated.
    pub fn acquire_instance_mutex() {
        let _ = MUTEX_HOLD.get_or_init(|| unsafe {
            CreateMutexW(None, false, MUTEX_NAME)
                .map(|h| h.0 as isize)
                .unwrap_or(0)
        });
    }

    pub fn is_instance_running() -> bool {
        unsafe {
            match OpenMutexW(SYNCHRONIZATION_SYNCHRONIZE, false, MUTEX_NAME) {
                Ok(h) => {
                    let _ = CloseHandle(h);
                    true
                }
                Err(_) => false,
            }
        }
    }

    fn spawn_mode(mode: &str, pid: &str, config_dir: &str) {
        if let Ok(exe) = std::env::current_exe() {
            let _ = Command::new(exe)
                .args([mode, pid, config_dir])
                .creation_flags(DETACH_FLAGS)
                .spawn();
        }
    }

    pub fn spawn_guard(config_dir: &Path) {
        let pid = std::process::id().to_string();
        let dir = config_dir.to_string_lossy();
        spawn_mode("--guard", &pid, &dir);
    }

    fn watch(pid: u32, config_dir: &Path) {
        unsafe {
            if let Ok(proc_h) = OpenProcess(PROCESS_SYNCHRONIZE, false, pid) {
                let _ = WaitForSingleObject(proc_h, INFINITE);
                let _ = CloseHandle(proc_h);
            }
        }
        // Give hot-reload restarts a brief window to acquire the instance mutex
        std::thread::sleep(Duration::from_millis(650));
        if is_instance_running() {
            return;
        }
        for _ in 0..10 {
            if is_instance_running() {
                return;
            }
            crate::taskbar::force_restore_native(config_dir);
            if !crate::taskbar::explorer_bars().is_empty() {
                return;
            }
            std::thread::sleep(Duration::from_secs(1));
        }
    }

    /// Returns `true` if the current invocation is a `--guard` or `--watch` helper process
    /// and `main()` should exit immediately instead of starting the GUI.
    pub fn handle_cli_args() -> bool {
        let args: Vec<String> = std::env::args().collect();
        match args.get(1).map(|s| s.as_str()) {
            Some("--guard") => {
                if let (Some(pid), Some(dir)) = (args.get(2), args.get(3)) {
                    // Double-detach so "End process tree" / tauri dev teardown cannot kill `--watch`
                    spawn_mode("--watch", pid, dir);
                }
                true
            }
            Some("--watch") => {
                if let (Some(pid_str), Some(dir)) = (args.get(2), args.get(3)) {
                    if let Ok(pid) = pid_str.parse::<u32>() {
                        watch(pid, Path::new(dir));
                    }
                }
                true
            }
            _ => false,
        }
    }
}

#[cfg(target_os = "windows")]
pub use imp::*;

#[cfg(not(target_os = "windows"))]
mod stub {
    use std::path::Path;
    pub fn acquire_instance_mutex() {}
    pub fn spawn_guard(_config_dir: &Path) {}
    pub fn handle_cli_args() -> bool { false }
}
#[cfg(not(target_os = "windows"))]
pub use stub::*;
