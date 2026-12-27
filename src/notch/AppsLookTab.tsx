import { useState, type FormEvent } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { NotchShape, NotchTheme, Settings } from "../types";

interface AppsLookTabProps {
  settings: Settings;
}

const QUICK_APPS = [
  { name: "Explorer", target: "explorer.exe", badge: "EX" },
  { name: "Terminal", target: "cmd.exe", badge: ">_" },
  { name: "Notepad", target: "notepad.exe", badge: "NP" },
  { name: "Máy tính", target: "calc.exe", badge: "±=" },
  { name: "Edge", target: "msedge.exe", badge: "Ed" },
  { name: "Cài đặt", target: "ms-settings:", badge: "ST" },
];

const LOOKS: { key: NotchTheme; label: string; dot: string }[] = [
  { key: "classic", label: "Đen", dot: "#0B0C10" },
  { key: "liquid", label: "Kính", dot: "#262833" },
  { key: "frost", label: "Mờ", dot: "#1E2028" },
  { key: "smoke", label: "Khói", dot: "#16181F" },
  { key: "light", label: "Sáng", dot: "#F2F3F7" },
];

const SHAPES: { key: NotchShape; label: string }[] = [
  { key: "notch", label: "Tai thỏ" },
  { key: "pill", label: "Viên thuốc" },
];

export function AppsLookTab({ settings }: AppsLookTabProps) {
  const [cmdInput, setCmdInput] = useState("");

  const launch = (target: string) => {
    invoke("launch", { target }).catch((e) => console.error("launch", e));
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const val = cmdInput.trim();
    if (!val) return;
    launch(val);
    setCmdInput("");
  };

  return (
    <div className="nn-apps-tab">
      <div className="nn-quick-row">
        {QUICK_APPS.map((a) => (
          <button
            key={a.name}
            type="button"
            className="nn-app-tile"
            onClick={() => launch(a.target)}
            title={`Mở ${a.name}`}
          >
            <span className="nn-app-badge">{a.badge}</span>
            <span className="nn-app-name">{a.name}</span>
          </button>
        ))}
      </div>

      <form className="nn-cmd-row" onSubmit={onSubmit}>
        <input
          type="text"
          className="nn-cmd-input"
          value={cmdInput}
          onChange={(e) => setCmdInput(e.target.value)}
          placeholder="Chạy lệnh hoặc mở URL"
        />
        <button type="submit" className="nn-pill sm accent-primary">Mở</button>
      </form>

      <div className="nn-look-row">
        <div className="nn-look-pills">
          {LOOKS.map((l) => (
            <button
              key={l.key}
              type="button"
              className={`nn-look-chip ${settings.notchTheme === l.key ? "active" : ""}`}
              onClick={() => invoke("set_notch_theme", { theme: l.key }).catch(() => {})}
            >
              <span className="nn-look-dot" style={{ background: l.dot }} />
              {l.label}
            </button>
          ))}
        </div>

        <div className="nn-seg">
          {SHAPES.map((sh) => (
            <button
              key={sh.key}
              type="button"
              className={`nn-seg-btn compact ${settings.notchShape === sh.key ? "active" : ""}`}
              onClick={() => invoke("set_notch_shape", { shape: sh.key }).catch(() => {})}
            >
              {sh.label}
            </button>
          ))}
        </div>
      </div>

      <div className="nn-toggle-row">
        <button
          type="button"
          className={`nn-switch-chip ${settings.replaceTaskbar ? "on" : ""}`}
          onClick={() => invoke("set_replace_taskbar", { replace: !settings.replaceTaskbar }).catch(() => {})}
        >
          <span className="nn-dot" />
          Thay Taskbar Windows
        </button>
        <button
          type="button"
          className={`nn-switch-chip ${settings.dockVisible ? "on" : ""}`}
          onClick={() => invoke("set_dock_visible", { visible: !settings.dockVisible }).catch(() => {})}
        >
          <span className="nn-dot" />
          Thanh 7 viên thuốc
        </button>
        <button
          type="button"
          className={`nn-switch-chip ${settings.catEnabled ? "on" : ""}`}
          onClick={() => invoke("set_cat_enabled", { enabled: !settings.catEnabled }).catch(() => {})}
        >
          <span className="nn-dot" />
          Mèo màn hình
        </button>
      </div>
    </div>
  );
}
