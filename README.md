# windows-notch-cat

Tauri v2 + React + TypeScript + HTML5 Canvas desktop companion for Windows with three frameless, transparent, always-on-top windows:

- **cat-overlay**: 100% click-through procedural cursor-chasing cat with 12 breeds/coats, 4-legged walk & poses, roaming/sleep modes, yarn ball, and forehead loading wheel.
- **notch-window**: NotchNeik-inspired top dynamic notch with media controls, focus timer, cat studio, drop shelf, and quick launcher (5 themes, notch/pill shapes).
- **dock-window**: Smooth-inspired 7-pill floating taskbar replacing the native Windows taskbar safely (restores automatically on exit or panic), complete with an inline Control Center (Wi-Fi list/connect, Bluetooth paired devices, Sound output switching, Power modes/plans, Brightness & Volume sliders, quick actions, and monthly Calendar) plus Media/Clipboard context popover.

## Development

```powershell
npm install
npm run tauri dev
```

## Build

```powershell
npm run build
cd src-tauri
cargo build
```
