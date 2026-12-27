//! Native Windows Control Center backend (modeled on `fursonek/smooth`):
//! master audio volume/mute & output switching (`IPolicyConfig`), laptop panel brightness (`\\.\LCD`),
//! Wi-Fi scanning/connect/disconnect (`wlanapi`), Bluetooth paired devices, power mode overlay schemes,
//! Windows power plans, detailed battery status, and system shortcuts/power actions.

use serde::Serialize;

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QuickState {
    pub volume: u8,
    pub muted: bool,
    pub has_audio: bool,
    pub audio_device_id: String,
    pub audio_device_name: String,
    pub audio_headphones: bool,
    pub brightness: Option<u8>,
    pub wifi_on: Option<bool>,
    pub wifi_name: String,
    pub online: bool,
    pub bluetooth_on: Option<bool>,
    pub bt_device_name: String,
    pub power_mode: String,
    pub power_plan_name: String,
    pub battery_percent: Option<u8>,
    pub battery_charging: bool,
    pub battery_plugged: bool,
    pub battery_minutes: Option<u32>,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WifiNetwork {
    pub ssid: String,
    pub signal: u32,
    pub secure: bool,
    pub known: bool,
    pub connected: bool,
    pub profile: String,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WifiScanResult {
    pub networks: Vec<WifiNetwork>,
    pub blocked: bool,
    pub wifi_on: bool,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BluetoothDeviceInfo {
    pub name: String,
    pub connected: bool,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioDeviceInfo {
    pub id: String,
    pub name: String,
    pub headphones: bool,
    pub active: bool,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PowerPlanInfo {
    pub id: String,
    pub name: String,
    pub active: bool,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PowerDetails {
    pub mode: String,
    pub plans: Vec<PowerPlanInfo>,
}

#[cfg(target_os = "windows")]
#[allow(non_snake_case)]
mod imp {
    use super::{
        AudioDeviceInfo, BluetoothDeviceInfo, PowerDetails, PowerPlanInfo, QuickState, WifiNetwork,
        WifiScanResult,
    };
    use std::cmp::Reverse;
    use std::os::windows::process::CommandExt;
    use std::process::Command;
    use std::sync::OnceLock;
    use std::time::Duration;
    use windows::core::{
        interface, s, w, IUnknown, IUnknown_Vtbl, GUID, HRESULT, HSTRING, PCSTR, PCWSTR, PWSTR,
    };
    use windows::Devices::Bluetooth::{
        BluetoothConnectionStatus, BluetoothDevice, BluetoothLEDevice,
    };
    use windows::Devices::Enumeration::DeviceInformation;
    use windows::Devices::Radios::{Radio, RadioKind, RadioState};
    use windows::Networking::Connectivity::{NetworkConnectivityLevel, NetworkInformation};
    use windows::Win32::Devices::Properties::DEVPKEY_Device_FriendlyName;
    use windows::Win32::Foundation::{
        CloseHandle, LocalFree, ERROR_ACCESS_DENIED, ERROR_SUCCESS, HANDLE, HLOCAL, HMODULE,
    };
    use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
    use windows::Win32::Media::Audio::{
        eCommunications, eConsole, eMultimedia, eRender, ERole, IMMDevice, IMMDeviceEnumerator,
        MMDeviceEnumerator, PKEY_AudioEndpoint_FormFactor, DEVICE_STATE_ACTIVE,
    };
    use windows::Win32::NetworkManagement::WiFi::{
        dot11_BSS_type_any, wlan_connection_mode_profile, wlan_interface_state_connected,
        wlan_interface_state_not_ready, WlanCloseHandle, WlanConnect, WlanDeleteProfile,
        WlanDisconnect, WlanEnumInterfaces, WlanFreeMemory, WlanGetAvailableNetworkList,
        WlanOpenHandle, WlanScan, WlanSetProfile, DOT11_AUTH_ALGORITHM, DOT11_AUTH_ALGO_80211_OPEN,
        DOT11_AUTH_ALGO_RSNA_PSK, DOT11_AUTH_ALGO_WPA3_SAE, DOT11_AUTH_ALGO_WPA_PSK,
        DOT11_CIPHER_ALGORITHM, DOT11_CIPHER_ALGO_TKIP, WLAN_CONNECTION_PARAMETERS,
    };
    use windows::Win32::Storage::FileSystem::{
        CreateFileW, FILE_SHARE_READ, FILE_SHARE_WRITE, OPEN_EXISTING,
    };
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_ALL,
        COINIT_MULTITHREADED, STGM_READ,
    };
    use windows::Win32::System::IO::DeviceIoControl;
    use windows::Win32::System::LibraryLoader::{
        GetProcAddress, LoadLibraryExW, LOAD_LIBRARY_SEARCH_SYSTEM32,
    };
    use windows::Win32::System::Power::{
        GetSystemPowerStatus, PowerEnumerate, PowerGetActiveScheme, PowerReadFriendlyName,
        PowerSetActiveScheme, ACCESS_SCHEME, SYSTEM_POWER_STATUS,
    };
    use windows::Win32::System::Registry::HKEY;
    use windows::Win32::System::Shutdown::LockWorkStation;
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYBD_EVENT_FLAGS, KEYEVENTF_KEYUP,
        VIRTUAL_KEY, VK_A, VK_D, VK_LWIN, VK_N, VK_S, VK_SHIFT,
    };
    use windows::Win32::UI::Shell::PropertiesSystem::PROPERTYKEY;

    const EFFICIENCY: GUID = GUID::from_u128(0x961cc777_2547_4f9d_8174_7d86181b8a7a);
    const BETTER: GUID = GUID::from_u128(0x3af9b8d9_7c97_431d_ad78_34a8bfea439f);
    const BEST: GUID = GUID::from_u128(0xded574b5_45a0_4f42_8737_46345c09c238);

    const LCD_QUERY: u32 = 0x23_0498;
    const LCD_SET: u32 = 0x23_049C;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    #[interface("f8679f50-850a-41cf-9c72-430f290290c8")]
    unsafe trait IPolicyConfig: IUnknown {
        fn a(&self) -> HRESULT;
        fn b(&self) -> HRESULT;
        fn c(&self) -> HRESULT;
        fn d(&self) -> HRESULT;
        fn e(&self) -> HRESULT;
        fn f(&self) -> HRESULT;
        fn g(&self) -> HRESULT;
        fn h(&self) -> HRESULT;
        fn i(&self) -> HRESULT;
        fn j(&self) -> HRESULT;
        fn SetDefaultEndpoint(&self, id: PCWSTR, role: ERole) -> HRESULT;
    }

    const POLICY_CLSID: GUID = GUID::from_u128(0x870af99c_171d_4f9e_af0d_e63df40c2bc9);

    fn with_com<T>(f: impl FnOnce() -> T) -> T {
        let hr = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
        let result = f();
        if hr.is_ok() {
            unsafe { CoUninitialize() };
        }
        result
    }

    fn wide_to_string(buf: &[u16]) -> String {
        let end = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
        String::from_utf16_lossy(&buf[..end])
    }

    fn take_pwstr(p: PWSTR) -> String {
        let s = unsafe { p.to_string().unwrap_or_default() };
        unsafe { CoTaskMemFree(Some(p.0 as *const _)) };
        s
    }

    fn device_meta(d: &IMMDevice) -> (String, String, bool) {
        unsafe {
            let id = d.GetId().map(take_pwstr).unwrap_or_default();
            let mut name = String::new();
            let mut headphones = false;
            if let Ok(store) = d.OpenPropertyStore(STGM_READ) {
                let key = PROPERTYKEY {
                    fmtid: DEVPKEY_Device_FriendlyName.fmtid,
                    pid: DEVPKEY_Device_FriendlyName.pid,
                };
                if let Ok(v) = store.GetValue(&key) {
                    name = v.to_string();
                }
                let form = store
                    .GetValue(&PKEY_AudioEndpoint_FormFactor)
                    .ok()
                    .and_then(|v| u32::try_from(&v).ok())
                    .unwrap_or(1);
                headphones = matches!(form as i32, 3 | 5);
            }
            (id, name, headphones)
        }
    }

    fn enumerator() -> Option<IMMDeviceEnumerator> {
        unsafe { CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).ok() }
    }

    /// Returns `(volume_percent, muted, has_audio, device_id, device_name, headphones)`.
    pub fn get_audio_summary() -> (u8, bool, bool, String, String, bool) {
        with_com(|| {
            let Some(e) = enumerator() else {
                return (0, false, false, String::new(), String::new(), false);
            };
            unsafe {
                let Ok(device) = e.GetDefaultAudioEndpoint(eRender, eConsole) else {
                    return (0, false, false, String::new(), String::new(), false);
                };
                let (id, name, headphones) = device_meta(&device);
                let Ok(vol) = device.Activate::<IAudioEndpointVolume>(CLSCTX_ALL, None) else {
                    return (0, false, false, id, name, headphones);
                };
                let scalar = vol.GetMasterVolumeLevelScalar().unwrap_or(0.0);
                let muted = vol.GetMute().map(|m| m.as_bool()).unwrap_or(false);
                (
                    (scalar.clamp(0.0, 1.0) * 100.0).round() as u8,
                    muted,
                    true,
                    id,
                    name,
                    headphones,
                )
            }
        })
    }

    pub fn set_audio_volume(percent: u8) {
        let pct = (percent.min(100) as f32) / 100.0;
        with_com(|| {
            let Some(e) = enumerator() else { return };
            unsafe {
                if let Ok(device) = e.GetDefaultAudioEndpoint(eRender, eConsole) {
                    if let Ok(vol) = device.Activate::<IAudioEndpointVolume>(CLSCTX_ALL, None) {
                        let _ = vol.SetMasterVolumeLevelScalar(pct, std::ptr::null());
                        if percent > 0 {
                            let _ = vol.SetMute(false, std::ptr::null());
                        }
                    }
                }
            }
        });
    }

    pub fn set_audio_mute(muted: bool) {
        with_com(|| {
            let Some(e) = enumerator() else { return };
            unsafe {
                if let Ok(device) = e.GetDefaultAudioEndpoint(eRender, eConsole) {
                    if let Ok(vol) = device.Activate::<IAudioEndpointVolume>(CLSCTX_ALL, None) {
                        let _ = vol.SetMute(muted, std::ptr::null());
                    }
                }
            }
        });
    }

    pub fn list_audio_devices() -> Vec<AudioDeviceInfo> {
        with_com(|| {
            let Some(e) = enumerator() else {
                return Vec::new();
            };
            unsafe {
                let active_id = e
                    .GetDefaultAudioEndpoint(eRender, eConsole)
                    .ok()
                    .and_then(|d| d.GetId().ok())
                    .map(take_pwstr)
                    .unwrap_or_default();
                let Ok(coll) = e.EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE) else {
                    return Vec::new();
                };
                let count = coll.GetCount().unwrap_or(0);
                let mut out = Vec::with_capacity(count as usize);
                for i in 0..count {
                    let Ok(d) = coll.Item(i) else { continue };
                    let (id, name, headphones) = device_meta(&d);
                    if id.is_empty() || name.is_empty() {
                        continue;
                    }
                    let active = id == active_id;
                    out.push(AudioDeviceInfo {
                        id,
                        name,
                        headphones,
                        active,
                    });
                }
                out
            }
        })
    }

    pub fn set_audio_device(id: &str) {
        let id = id.to_string();
        with_com(|| unsafe {
            let Ok(policy) = CoCreateInstance::<_, IPolicyConfig>(&POLICY_CLSID, None, CLSCTX_ALL)
            else {
                return;
            };
            let wide = HSTRING::from(&id);
            for role in [eConsole, eMultimedia, eCommunications] {
                let _ = policy.SetDefaultEndpoint(PCWSTR(wide.as_ptr()), role);
            }
        });
    }

    fn ac_plugged() -> Option<bool> {
        let mut s = SYSTEM_POWER_STATUS::default();
        unsafe { GetSystemPowerStatus(&mut s).ok()? };
        match s.ACLineStatus {
            0 => Some(false),
            1 => Some(true),
            _ => None,
        }
    }

    fn panel_io(set: Option<u8>) -> Option<u8> {
        unsafe {
            let h = CreateFileW(
                w!(r"\\.\LCD"),
                0,
                FILE_SHARE_READ | FILE_SHARE_WRITE,
                None,
                OPEN_EXISTING,
                Default::default(),
                None,
            )
            .ok()?;
            let mut n = 0u32;
            let res = if let Some(v) = set {
                let p = v.min(100);
                let buf = [3u8, p, p];
                DeviceIoControl(
                    h,
                    LCD_SET,
                    Some(buf.as_ptr() as _),
                    buf.len() as u32,
                    None,
                    0,
                    Some(&mut n),
                    None,
                )
                .ok()
                .map(|_| p)
            } else {
                let mut buf = [0u8; 3];
                DeviceIoControl(
                    h,
                    LCD_QUERY,
                    None,
                    0,
                    Some(buf.as_mut_ptr() as _),
                    buf.len() as u32,
                    Some(&mut n),
                    None,
                )
                .ok()
                .filter(|_| n == 3)
                .map(|_| {
                    let raw = match buf[0] {
                        1 => buf[1],
                        2 => buf[2],
                        _ => {
                            if ac_plugged() == Some(false) {
                                buf[2]
                            } else {
                                buf[1]
                            }
                        }
                    };
                    raw.min(100)
                })
            };
            let _ = CloseHandle(h);
            res
        }
    }

    pub fn get_brightness() -> Option<u8> {
        panel_io(None)
    }

    pub fn set_brightness(percent: u8) -> Option<u8> {
        panel_io(Some(percent))
    }

    /// Returns `(online, wifi_name, wifi_on, bluetooth_on)`.
    pub fn get_network() -> (bool, String, Option<bool>, Option<bool>) {
        with_com(|| {
            let mut online = false;
            let mut wifi_name = String::new();
            if let Ok(profile) = NetworkInformation::GetInternetConnectionProfile() {
                online = profile
                    .GetNetworkConnectivityLevel()
                    .is_ok_and(|l| l == NetworkConnectivityLevel::InternetAccess);
                wifi_name = profile
                    .ProfileName()
                    .map(|s| s.to_string())
                    .unwrap_or_default();
            }

            let mut wifi_on: Option<bool> = None;
            let mut bt_on: Option<bool> = None;
            if let Ok(op) = Radio::GetRadiosAsync() {
                if let Ok(radios) = op.get() {
                    for r in radios {
                        let Ok(kind) = r.Kind() else { continue };
                        let Ok(state) = r.State() else { continue };
                        let is_on = state == RadioState::On;
                        if kind == RadioKind::WiFi {
                            wifi_on = Some(is_on);
                        } else if kind == RadioKind::Bluetooth {
                            bt_on = Some(is_on);
                        }
                    }
                }
            }

            (online, wifi_name, wifi_on, bt_on)
        })
    }

    pub fn set_radio(kind: &str, on: bool) {
        let target_kind = match kind {
            "wifi" => RadioKind::WiFi,
            "bluetooth" => RadioKind::Bluetooth,
            _ => return,
        };
        with_com(|| {
            let _ = Radio::RequestAccessAsync().and_then(|a| a.get());
            if let Ok(op) = Radio::GetRadiosAsync() {
                if let Ok(radios) = op.get() {
                    for r in radios {
                        if r.Kind().is_ok_and(|k| k == target_kind) {
                            let st = if on { RadioState::On } else { RadioState::Off };
                            let _ = r.SetStateAsync(st).and_then(|a| a.get());
                        }
                    }
                }
            }
        });
    }

    // ---------------------------------------------------------------- Wi-Fi

    struct WlanEntry {
        wifi: WifiNetwork,
        auth: DOT11_AUTH_ALGORITHM,
        cipher: DOT11_CIPHER_ALGORITHM,
    }

    struct Wlan {
        handle: HANDLE,
        interface: GUID,
    }

    impl Wlan {
        fn open() -> Option<Wlan> {
            unsafe {
                let (mut negotiated, mut handle) = (0u32, HANDLE::default());
                if WlanOpenHandle(2, None, &mut negotiated, &mut handle) != 0 {
                    return None;
                }
                let mut list_ptr = std::ptr::null_mut();
                let res = WlanEnumInterfaces(handle, None, &mut list_ptr);
                if res != 0 || list_ptr.is_null() {
                    WlanCloseHandle(handle, None);
                    return None;
                }
                let ifaces = std::slice::from_raw_parts(
                    (*list_ptr).InterfaceInfo.as_ptr(),
                    (*list_ptr).dwNumberOfItems as usize,
                );
                let picked = ifaces
                    .iter()
                    .find(|i| i.isState == wlan_interface_state_connected)
                    .or_else(|| ifaces.iter().find(|i| i.isState != wlan_interface_state_not_ready))
                    .or_else(|| ifaces.first())
                    .map(|i| i.InterfaceGuid);
                WlanFreeMemory(list_ptr as _);
                match picked {
                    Some(interface) => Some(Wlan { handle, interface }),
                    None => {
                        WlanCloseHandle(handle, None);
                        None
                    }
                }
            }
        }

        fn entries(&self) -> Result<Vec<WlanEntry>, u32> {
            unsafe {
                let mut list_ptr = std::ptr::null_mut();
                let r = WlanGetAvailableNetworkList(
                    self.handle,
                    &self.interface,
                    0,
                    None,
                    &mut list_ptr,
                );
                if r != 0 || list_ptr.is_null() {
                    return Err(r);
                }
                let mut out: Vec<WlanEntry> = Vec::new();
                let items = std::slice::from_raw_parts(
                    (*list_ptr).Network.as_ptr(),
                    (*list_ptr).dwNumberOfItems as usize,
                );
                for n in items {
                    let s = &n.dot11Ssid;
                    let ssid = String::from_utf8_lossy(
                        &s.ucSSID[..(s.uSSIDLength as usize).min(32)],
                    )
                    .into_owned();
                    if ssid.is_empty() {
                        continue;
                    }
                    let wifi = WifiNetwork {
                        ssid,
                        signal: n.wlanSignalQuality,
                        secure: n.bSecurityEnabled.as_bool(),
                        known: (n.dwFlags & 2) != 0,
                        connected: (n.dwFlags & 1) != 0,
                        profile: wide_to_string(&n.strProfileName),
                    };
                    match out.iter_mut().find(|o| o.wifi.ssid == wifi.ssid) {
                        Some(o) => {
                            if (!o.wifi.secure && wifi.secure)
                                || (wifi.secure == o.wifi.secure && wifi.signal > o.wifi.signal)
                            {
                                o.auth = n.dot11DefaultAuthAlgorithm;
                                o.cipher = n.dot11DefaultCipherAlgorithm;
                            }
                            o.wifi.signal = o.wifi.signal.max(wifi.signal);
                            o.wifi.known |= wifi.known;
                            if o.wifi.profile.is_empty() {
                                o.wifi.profile = wifi.profile;
                            }
                            o.wifi.connected |= wifi.connected;
                            o.wifi.secure |= wifi.secure;
                        }
                        None => out.push(WlanEntry {
                            wifi,
                            auth: n.dot11DefaultAuthAlgorithm,
                            cipher: n.dot11DefaultCipherAlgorithm,
                        }),
                    }
                }
                WlanFreeMemory(list_ptr as _);
                out.sort_by_key(|e| (!e.wifi.connected, !e.wifi.known, Reverse(e.wifi.signal)));
                Ok(out)
            }
        }

        fn forget(&self, profile: &str) {
            unsafe {
                WlanDeleteProfile(self.handle, &self.interface, &HSTRING::from(profile), None);
            }
        }
    }

    impl Drop for Wlan {
        fn drop(&mut self) {
            unsafe {
                WlanCloseHandle(self.handle, None);
            }
        }
    }

    fn profile_xml(
        ssid: &str,
        password: &str,
        auth: DOT11_AUTH_ALGORITHM,
        cipher: DOT11_CIPHER_ALGORITHM,
    ) -> Option<String> {
        let esc = |s: &str| {
            s.replace('&', "&amp;")
                .replace('<', "&lt;")
                .replace('>', "&gt;")
                .replace('"', "&quot;")
        };
        let enc = if cipher == DOT11_CIPHER_ALGO_TKIP {
            "TKIP"
        } else {
            "AES"
        };
        let (auth_name, enc_name, mode, has_key) = match auth {
            DOT11_AUTH_ALGO_80211_OPEN => ("open", "none", "manual", false),
            DOT11_AUTH_ALGO_WPA3_SAE => ("WPA3SAE", "AES", "auto", true),
            DOT11_AUTH_ALGO_RSNA_PSK => ("WPA2PSK", enc, "auto", true),
            DOT11_AUTH_ALGO_WPA_PSK => ("WPAPSK", enc, "auto", true),
            _ => return None,
        };
        if has_key && password.is_empty() {
            return None;
        }
        let key = if has_key {
            format!(
                "<sharedKey><keyType>passPhrase</keyType><protected>false</protected><keyMaterial>{}</keyMaterial></sharedKey>",
                esc(password)
            )
        } else {
            String::new()
        };
        let s = esc(ssid);
        Some(format!(
            "<?xml version=\"1.0\"?><WLANProfile xmlns=\"http://www.microsoft.com/networking/WLAN/profile/v1\"><name>{s}</name><SSIDConfig><SSID><name>{s}</name></SSID></SSIDConfig><connectionType>ESS</connectionType><connectionMode>{mode}</connectionMode><MSM><security><authEncryption><authentication>{auth_name}</authentication><encryption>{enc_name}</encryption><useOneX>false</useOneX></authEncryption>{key}</security></MSM></WLANProfile>"
        ))
    }

    pub fn list_wifi(rescan: bool) -> WifiScanResult {
        let (_, _, wifi_on, _) = get_network();
        if wifi_on != Some(true) {
            return WifiScanResult {
                networks: Vec::new(),
                blocked: false,
                wifi_on: false,
            };
        }
        let Some(wlan) = Wlan::open() else {
            return WifiScanResult {
                networks: Vec::new(),
                blocked: false,
                wifi_on: true,
            };
        };
        if rescan {
            unsafe {
                let _ = WlanScan(wlan.handle, &wlan.interface, None, None, None);
            }
            std::thread::sleep(Duration::from_millis(900));
        }
        match wlan.entries() {
            Ok(entries) => WifiScanResult {
                networks: entries.into_iter().map(|e| e.wifi).collect(),
                blocked: false,
                wifi_on: true,
            },
            Err(code) => WifiScanResult {
                networks: Vec::new(),
                blocked: code == ERROR_ACCESS_DENIED.0,
                wifi_on: true,
            },
        }
    }

    pub fn connect_wifi(ssid: &str, password: Option<&str>) -> Result<(), String> {
        let wlan = Wlan::open().ok_or_else(|| "Không tìm thấy card Wi-Fi".to_string())?;
        let entries = wlan
            .entries()
            .map_err(|_| "Không thể đọc danh sách Wi-Fi".to_string())?;
        let entry = entries
            .iter()
            .find(|e| e.wifi.ssid == ssid)
            .ok_or_else(|| "Mạng Wi-Fi không còn trong vùng phủ sóng".to_string())?;

        let save = |xml: String, replace: bool| unsafe {
            let mut why = 0u32;
            WlanSetProfile(
                wlan.handle,
                &wlan.interface,
                0,
                &HSTRING::from(xml),
                None,
                replace,
                None,
                &mut why,
            ) == 0
        };

        let (profile_name, forget_on_fail): (String, bool) = match password {
            Some(pw) if !pw.is_empty() => {
                let xml = profile_xml(ssid, pw, entry.auth, entry.cipher)
                    .ok_or_else(|| "Chuẩn bảo mật mạng chưa được hỗ trợ".to_string())?;
                if !save(xml, true) {
                    return Err("Không thể lưu cấu hình Wi-Fi".to_string());
                }
                (ssid.to_string(), !entry.wifi.known)
            }
            _ if entry.wifi.known && !entry.wifi.profile.is_empty() => {
                (entry.wifi.profile.clone(), false)
            }
            _ if !entry.wifi.secure => {
                let xml = profile_xml(ssid, "", entry.auth, entry.cipher)
                    .ok_or_else(|| "Không tạo được cấu hình mạng mở".to_string())?;
                if !save(xml, false) {
                    return Err("Không thể lưu cấu hình Wi-Fi".to_string());
                }
                (ssid.to_string(), false)
            }
            _ => return Err("Mạng này cần mật khẩu".to_string()),
        };

        let name_h = HSTRING::from(&profile_name);
        let params = WLAN_CONNECTION_PARAMETERS {
            wlanConnectionMode: wlan_connection_mode_profile,
            strProfile: PCWSTR(name_h.as_ptr()),
            dot11BssType: dot11_BSS_type_any,
            ..Default::default()
        };
        let code = unsafe { WlanConnect(wlan.handle, &wlan.interface, &params, None) };
        if code != 0 {
            if forget_on_fail {
                wlan.forget(&profile_name);
            }
            return Err("Không thể kết nối Wi-Fi".to_string());
        }
        std::thread::sleep(Duration::from_millis(650));
        Ok(())
    }

    pub fn disconnect_wifi() {
        if let Some(wlan) = Wlan::open() {
            unsafe {
                let _ = WlanDisconnect(wlan.handle, &wlan.interface, None);
            }
            std::thread::sleep(Duration::from_millis(250));
        }
    }

    // ---------------------------------------------------------------- Bluetooth

    pub fn list_bluetooth_devices() -> Vec<BluetoothDeviceInfo> {
        with_com(|| {
            let mut out: Vec<BluetoothDeviceInfo> = Vec::new();

            if let Ok(sel) = BluetoothDevice::GetDeviceSelectorFromPairingState(true) {
                if let Ok(list) = DeviceInformation::FindAllAsyncAqsFilter(&sel).and_then(|o| o.get())
                {
                    for info in list {
                        let Ok(name) = info.Name().map(|s| s.to_string()) else { continue };
                        if name.trim().is_empty() {
                            continue;
                        }
                        let connected = info
                            .Id()
                            .ok()
                            .and_then(|id| BluetoothDevice::FromIdAsync(&id).ok()?.get().ok())
                            .is_some_and(|d| {
                                d.ConnectionStatus()
                                    .is_ok_and(|st| st == BluetoothConnectionStatus::Connected)
                            });
                        match out.iter_mut().find(|o| o.name == name) {
                            Some(o) => o.connected |= connected,
                            None => out.push(BluetoothDeviceInfo { name, connected }),
                        }
                    }
                }
            }

            if let Ok(sel) = BluetoothLEDevice::GetDeviceSelectorFromPairingState(true) {
                if let Ok(list) = DeviceInformation::FindAllAsyncAqsFilter(&sel).and_then(|o| o.get())
                {
                    for info in list {
                        let Ok(name) = info.Name().map(|s| s.to_string()) else { continue };
                        if name.trim().is_empty() {
                            continue;
                        }
                        let connected = info
                            .Id()
                            .ok()
                            .and_then(|id| BluetoothLEDevice::FromIdAsync(&id).ok()?.get().ok())
                            .is_some_and(|d| {
                                d.ConnectionStatus()
                                    .is_ok_and(|st| st == BluetoothConnectionStatus::Connected)
                            });
                        match out.iter_mut().find(|o| o.name == name) {
                            Some(o) => o.connected |= connected,
                            None => out.push(BluetoothDeviceInfo { name, connected }),
                        }
                    }
                }
            }

            out.sort_by_key(|d| (!d.connected, d.name.to_lowercase()));
            out
        })
    }

    // ---------------------------------------------------------------- Power

    fn powrprof(name: PCSTR) -> Option<unsafe extern "system" fn() -> isize> {
        static DLL: OnceLock<Option<isize>> = OnceLock::new();
        let h = (*DLL.get_or_init(|| unsafe {
            LoadLibraryExW(w!("powrprof.dll"), None, LOAD_LIBRARY_SEARCH_SYSTEM32)
                .ok()
                .map(|m| m.0 as isize)
        }))?;
        unsafe { GetProcAddress(HMODULE(h as _), name) }
    }

    pub fn get_power_mode() -> String {
        unsafe {
            let Some(raw) = powrprof(s!("PowerGetEffectiveOverlayScheme")) else {
                return "balanced".into();
            };
            let f: unsafe extern "system" fn(*mut GUID) -> u32 = std::mem::transmute(raw);
            let mut g = GUID::zeroed();
            if f(&mut g) != 0 {
                return "balanced".into();
            }
            if g == EFFICIENCY {
                "efficiency".into()
            } else if g == BEST || g == BETTER {
                "performance".into()
            } else {
                "balanced".into()
            }
        }
    }

    pub fn set_power_mode(mode: &str) {
        let guid = match mode {
            "efficiency" => EFFICIENCY,
            "performance" => BEST,
            _ => GUID::zeroed(),
        };
        unsafe {
            let Some(raw) = powrprof(s!("PowerSetActiveOverlayScheme")) else {
                return;
            };
            let f: unsafe extern "system" fn(*const GUID) -> u32 = std::mem::transmute(raw);
            let _ = f(&guid);
        }
    }

    pub fn list_power_plans() -> Vec<PowerPlanInfo> {
        unsafe {
            let mut active_ptr: *mut GUID = std::ptr::null_mut();
            let active = if PowerGetActiveScheme(HKEY::default(), &mut active_ptr) == ERROR_SUCCESS
                && !active_ptr.is_null()
            {
                let g = *active_ptr;
                let _ = LocalFree(HLOCAL(active_ptr as _));
                g
            } else {
                GUID::zeroed()
            };

            let mut out = Vec::new();
            for i in 0..32u32 {
                let mut g = GUID::zeroed();
                let mut size = std::mem::size_of::<GUID>() as u32;
                let err = PowerEnumerate(
                    HKEY::default(),
                    None,
                    None,
                    ACCESS_SCHEME,
                    i,
                    Some(&mut g as *mut GUID as *mut u8),
                    &mut size,
                );
                if err != ERROR_SUCCESS {
                    break;
                }
                let mut buf = [0u16; 256];
                let mut buf_bytes = (buf.len() * 2) as u32;
                if PowerReadFriendlyName(
                    HKEY::default(),
                    Some(&g),
                    None,
                    None,
                    Some(buf.as_mut_ptr() as *mut u8),
                    &mut buf_bytes,
                ) == ERROR_SUCCESS
                {
                    out.push(PowerPlanInfo {
                        id: format!("{:032x}", g.to_u128()),
                        name: wide_to_string(&buf),
                        active: g == active,
                    });
                }
            }
            out
        }
    }

    pub fn get_power_details() -> PowerDetails {
        PowerDetails {
            mode: get_power_mode(),
            plans: list_power_plans(),
        }
    }

    pub fn set_power_plan(id_hex: &str) {
        let Ok(raw) = u128::from_str_radix(id_hex.trim(), 16) else {
            return;
        };
        let g = GUID::from_u128(raw);
        unsafe {
            let _ = PowerSetActiveScheme(HKEY::default(), Some(&g));
        }
    }

    pub fn power_action(kind: &str) {
        match kind {
            "sleep" => {
                let _ = Command::new("rundll32.exe")
                    .args(["powrprof.dll,SetSuspendState", "0,1,0"])
                    .creation_flags(CREATE_NO_WINDOW)
                    .spawn();
            }
            "restart" => {
                let _ = Command::new("shutdown.exe")
                    .args(["/r", "/t", "0"])
                    .creation_flags(CREATE_NO_WINDOW)
                    .spawn();
            }
            "shutdown" => {
                let _ = Command::new("shutdown.exe")
                    .args(["/s", "/t", "0"])
                    .creation_flags(CREATE_NO_WINDOW)
                    .spawn();
            }
            _ => {}
        }
    }

    /// Returns `(percent, charging, plugged, minutes)`.
    pub fn get_battery_detail() -> (Option<u8>, bool, bool, Option<u32>) {
        let mut s = SYSTEM_POWER_STATUS::default();
        if unsafe { GetSystemPowerStatus(&mut s) }.is_err() {
            return (None, false, false, None);
        }
        let plugged = s.ACLineStatus == 1;
        // 128 = no battery, 255 = unknown
        if (s.BatteryFlag & 128) != 0 || s.BatteryFlag == 255 || s.BatteryLifePercent > 100 {
            return (None, false, plugged, None);
        }
        let minutes = (s.BatteryLifeTime != u32::MAX).then_some(s.BatteryLifeTime / 60);
        (
            Some(s.BatteryLifePercent),
            (s.BatteryFlag & 8) != 0,
            plugged,
            minutes,
        )
    }

    fn key_input(vk: VIRTUAL_KEY, up: bool) -> INPUT {
        INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: vk,
                    wScan: 0,
                    dwFlags: if up {
                        KEYEVENTF_KEYUP
                    } else {
                        KEYBD_EVENT_FLAGS(0)
                    },
                    time: 0,
                    dwExtraInfo: 0,
                },
            },
        }
    }

    fn send_chord(keys: &[VIRTUAL_KEY]) {
        let mut inputs = Vec::with_capacity(keys.len() * 2);
        for &vk in keys {
            inputs.push(key_input(vk, false));
        }
        for &vk in keys.iter().rev() {
            inputs.push(key_input(vk, true));
        }
        unsafe {
            let _ = SendInput(&inputs, core::mem::size_of::<INPUT>() as i32);
        }
    }

    pub fn send_hotkey(kind: &str) {
        match kind {
            "screenshot" => send_chord(&[VK_LWIN, VK_SHIFT, VK_S]),
            "desktop" => send_chord(&[VK_LWIN, VK_D]),
            "notifications" => send_chord(&[VK_LWIN, VK_N]),
            "action_center" => send_chord(&[VK_LWIN, VK_A]),
            "lock" => lock_pc(),
            _ => {}
        }
    }

    pub fn lock_pc() {
        unsafe {
            let _ = LockWorkStation();
        }
    }

    pub fn query_quick_state() -> QuickState {
        let (volume, muted, has_audio, audio_device_id, audio_device_name, audio_headphones) =
            get_audio_summary();
        let brightness = get_brightness();
        let (online, wifi_name, wifi_on, bluetooth_on) = get_network();
        let power_mode = get_power_mode();
        let power_plan_name = list_power_plans()
            .into_iter()
            .find(|p| p.active)
            .map(|p| p.name)
            .unwrap_or_default();
        let (battery_percent, battery_charging, battery_plugged, battery_minutes) =
            get_battery_detail();

        QuickState {
            volume,
            muted,
            has_audio,
            audio_device_id,
            audio_device_name,
            audio_headphones,
            brightness,
            wifi_on,
            wifi_name,
            online,
            bluetooth_on,
            bt_device_name: String::new(),
            power_mode,
            power_plan_name,
            battery_percent,
            battery_charging,
            battery_plugged,
            battery_minutes,
        }
    }
}

#[cfg(target_os = "windows")]
pub use imp::*;

#[cfg(not(target_os = "windows"))]
mod stub {
    use super::{
        AudioDeviceInfo, BluetoothDeviceInfo, PowerDetails, QuickState, WifiScanResult,
    };
    pub fn set_audio_volume(_percent: u8) {}
    pub fn set_audio_mute(_muted: bool) {}
    pub fn list_audio_devices() -> Vec<AudioDeviceInfo> { Vec::new() }
    pub fn set_audio_device(_id: &str) {}
    pub fn set_brightness(_percent: u8) -> Option<u8> { None }
    pub fn set_radio(_kind: &str, _on: bool) {}
    pub fn list_wifi(_rescan: bool) -> WifiScanResult { WifiScanResult::default() }
    pub fn connect_wifi(_ssid: &str, _password: Option<&str>) -> Result<(), String> { Ok(()) }
    pub fn disconnect_wifi() {}
    pub fn list_bluetooth_devices() -> Vec<BluetoothDeviceInfo> { Vec::new() }
    pub fn set_power_mode(_mode: &str) {}
    pub fn get_power_details() -> PowerDetails { PowerDetails::default() }
    pub fn set_power_plan(_id_hex: &str) {}
    pub fn power_action(_kind: &str) {}
    pub fn send_hotkey(_kind: &str) {}
    pub fn lock_pc() {}
    pub fn query_quick_state() -> QuickState {
        QuickState {
            power_mode: "balanced".into(),
            ..Default::default()
        }
    }
}
#[cfg(not(target_os = "windows"))]
pub use stub::*;
