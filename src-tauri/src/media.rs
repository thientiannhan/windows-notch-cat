use serde::Serialize;

#[cfg(target_os = "windows")]
use windows::Media::Control::{
    GlobalSystemMediaTransportControlsSessionManager,
    GlobalSystemMediaTransportControlsSessionPlaybackStatus,
};
#[cfg(target_os = "windows")]
use windows::Win32::UI::Input::KeyboardAndMouse::{
    SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYBD_EVENT_FLAGS, KEYEVENTF_KEYUP,
    VIRTUAL_KEY, VK_MEDIA_NEXT_TRACK, VK_MEDIA_PLAY_PAUSE, VK_MEDIA_PREV_TRACK,
};

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaInfo {
    pub title: String,
    pub artist: String,
    pub is_playing: bool,
    pub has_session: bool,
}

/// Queries the currently active Windows GSMTC media session.
/// IMPORTANT: Only call this from a background worker thread (never on the UI STA thread).
pub fn query_media_info() -> MediaInfo {
    #[cfg(target_os = "windows")]
    {
        let result = (|| -> windows::core::Result<MediaInfo> {
            let manager = GlobalSystemMediaTransportControlsSessionManager::RequestAsync()?.get()?;
            let session = match manager.GetCurrentSession() {
                Ok(s) => s,
                Err(_) => return Ok(MediaInfo::default()),
            };

            let props = session.TryGetMediaPropertiesAsync()?.get()?;
            let title = props.Title().map(|s| s.to_string()).unwrap_or_default();
            let artist = props.Artist().map(|s| s.to_string()).unwrap_or_default();
            let is_playing = session
                .GetPlaybackInfo()
                .and_then(|info| info.PlaybackStatus())
                .map(|status| status == GlobalSystemMediaTransportControlsSessionPlaybackStatus::Playing)
                .unwrap_or(false);

            Ok(MediaInfo {
                title,
                artist,
                is_playing,
                has_session: true,
            })
        })();

        result.unwrap_or_default()
    }

    #[cfg(not(target_os = "windows"))]
    {
        MediaInfo::default()
    }
}

#[cfg(target_os = "windows")]
fn send_media_vk(vk: VIRTUAL_KEY) {
    let inputs = [
        INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: vk,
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
                    wVk: vk,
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

/// Controls media playback via GSMTC session first, falling back to hardware media keys.
/// IMPORTANT: Call from a background thread / `spawn_blocking`.
pub fn control_media(action: &str) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        let fallback_vk = match action {
            "play_pause" => VK_MEDIA_PLAY_PAUSE,
            "next" => VK_MEDIA_NEXT_TRACK,
            "prev" => VK_MEDIA_PREV_TRACK,
            other => return Err(format!("Unsupported media action: {other}")),
        };

        let handled = (|| -> windows::core::Result<bool> {
            let manager = GlobalSystemMediaTransportControlsSessionManager::RequestAsync()?.get()?;
            let session = manager.GetCurrentSession()?;
            let ok = match action {
                "play_pause" => session.TryTogglePlayPauseAsync()?.get()?,
                "next" => session.TrySkipNextAsync()?.get()?,
                "prev" => session.TrySkipPreviousAsync()?.get()?,
                _ => false,
            };
            Ok(ok)
        })()
        .unwrap_or(false);

        if !handled {
            send_media_vk(fallback_vk);
        }
        Ok(())
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = action;
        Ok(())
    }
}
