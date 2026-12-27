import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { NotchTheme, QuickState, Settings, TaskItem, TelemetryPayload, WinEntry } from "../types";
import { saveTasksRemote } from "../tasks";
import { ContextPanel } from "./ContextPanel";
import { QuickPanel, type QuickTab } from "./QuickPanel";
import { TaskPanel } from "./TaskPanel";

type OpenPanel = "tasks" | "quick" | "calendar" | "context" | null;

interface DockPin {
  name: string;
  target: string;
  iconPath: string;
  fallback: string;
  matchExes: string[];
}

const PINNED_APPS: DockPin[] = [
  { name: "Explorer", target: "explorer.exe", iconPath: "C:\\Windows\\explorer.exe", fallback: "EX", matchExes: ["explorer"] },
  { name: "Notepad", target: "notepad.exe", iconPath: "C:\\Windows\\System32\\notepad.exe", fallback: "NP", matchExes: ["notepad"] },
  { name: "Máy tính", target: "calc.exe", iconPath: "C:\\Windows\\System32\\calc.exe", fallback: "CA", matchExes: ["calculatorapp", "calc"] },
  { name: "Terminal", target: "cmd.exe", iconPath: "C:\\Windows\\System32\\cmd.exe", fallback: ">_", matchExes: ["windowsterminal", "cmd", "powershell", "pwsh"] },
  { name: "Cài đặt", target: "ms-settings:", iconPath: "", fallback: "ST", matchExes: ["systemsettings"] },
];

const TODAY_KEY = () => {
  const d = new Date();
  return `wnc_activity_${d.getFullYear()}_${d.getMonth() + 1}_${d.getDate()}`;
};

const EMPTY_QUICK: QuickState = {
  volume: 50,
  muted: false,
  hasAudio: true,
  audioDeviceId: "",
  audioDeviceName: "",
  audioHeadphones: false,
  brightness: null,
  wifiOn: null,
  wifiName: "",
  online: true,
  bluetoothOn: null,
  btDeviceName: "",
  powerMode: "balanced",
  powerPlanName: "",
  batteryPercent: null,
  batteryCharging: false,
  batteryPlugged: false,
  batteryMinutes: null,
};

function basename(path: string): string {
  const parts = path.split(/[/\\]/);
  return (parts[parts.length - 1] || "").replace(/\.exe$/i, "");
}

function monogram(title: string, exe: string): string {
  return (basename(exe) || title || "A").trim().slice(0, 2).toUpperCase();
}

function isOtpLike(text: string): boolean {
  return /^\d{4,8}$/.test(text.replace(/\s+/g, ""));
}

function formatSnippet(text: string): string {
  const clean = text.trim().replace(/\s+/g, " ");
  if (isOtpLike(clean)) {
    const d = clean.replace(/\s+/g, "");
    return d.length === 6 ? `${d.slice(0, 3)} ${d.slice(3)}` : d;
  }
  return clean.length > 20 ? `${clean.slice(0, 20)}…` : clean;
}

function Waveform({ data }: { data: number[] }) {
  const pts = data.length >= 2 ? data : [0, 0];
  const w = 44;
  const h = 16;
  const d = pts
    .map((v, i) => {
      const x = (i / Math.max(1, pts.length - 1)) * w;
      const y = h - 2 - (Math.min(100, Math.max(0, v)) / 100) * (h - 4);
      return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="sm-wave" aria-hidden="true">
      <path d={d} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function ProgressRing({ pct, tone, icon }: { pct: number; tone: string; icon: JSX.Element }) {
  const r = 8.5;
  const c = 2 * Math.PI * r;
  const offset = c * (1 - Math.min(100, Math.max(0, pct)) / 100);
  return (
    <span className="sm-ring-wrap" aria-hidden="true">
      <svg width="22" height="22" viewBox="0 0 22 22">
        <circle cx="11" cy="11" r={r} fill="none" stroke="currentColor" strokeOpacity="0.14" strokeWidth="2.2" />
        <circle
          cx="11"
          cy="11"
          r={r}
          fill="none"
          stroke={tone}
          strokeWidth="2.2"
          strokeDasharray={c}
          strokeDashoffset={offset}
          strokeLinecap="round"
          transform="rotate(-90 11 11)"
        />
      </svg>
      <span className="sm-ring-ico">{icon}</span>
    </span>
  );
}

export function DockWindow() {
  const barRef = useRef<HTMLDivElement | null>(null);
  const taskRef = useRef<HTMLButtonElement | null>(null);
  const statusRef = useRef<HTMLDivElement | null>(null);
  const contextRef = useRef<HTMLDivElement | null>(null);
  const popRef = useRef<HTMLDivElement | null>(null);

  const [windows, setWindows] = useState<WinEntry[]>([]);
  const [pinIcons, setPinIcons] = useState<Record<string, string | null>>({});
  const [tooltip, setTooltip] = useState<string | null>(null);

  const [telemetry, setTelemetry] = useState<TelemetryPayload>({
    cpuPercent: 0,
    ramPercent: 0,
    ramUsedGb: 0,
    ramTotalGb: 0,
    diskFreeGb: 0,
    diskTotalGb: 0,
    diskUsedPercent: 0,
    batteryPercent: null,
    batteryCharging: false,
    media: { title: "", artist: "", isPlaying: false, hasSession: false },
  });
  const [cpuHist, setCpuHist] = useState<number[]>(() => Array(14).fill(0));
  const [clipHistory, setClipHistory] = useState<string[]>([]);
  const [copiedFlash, setCopiedFlash] = useState(false);

  const [theme, setTheme] = useState<NotchTheme>("classic");
  const [catEnabled, setCatEnabled] = useState(true);
  const [todayCount, setTodayCount] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem(TODAY_KEY()));
      return Number.isFinite(saved) && saved > 0 ? saved : 1;
    } catch {
      return 1;
    }
  });
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [nowDate, setNowDate] = useState(() => new Date());

  const [openPanel, setOpenPanel] = useState<OpenPanel>(null);
  const [anchorX, setAnchorX] = useState<number>(740);
  const [quick, setQuick] = useState<QuickState>(EMPTY_QUICK);

  const refreshQuick = useCallback(() => {
    invoke<QuickState>("get_quick_state")
      .then((q) => setQuick(q))
      .catch(() => {});
  }, []);

  const measureAnchor = useCallback((panel: OpenPanel) => {
    const el =
      panel === "tasks"
        ? taskRef.current
        : panel === "context"
          ? contextRef.current
          : statusRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setAnchorX(r.left + r.width / 2);
  }, []);

  const togglePanel = useCallback(
    (target: Exclude<OpenPanel, null>) => {
      setTooltip(null);
      setOpenPanel((cur) => {
        if (cur === target) return null;
        measureAnchor(target);
        if (target === "quick" || target === "calendar") {
          refreshQuick();
        }
        return target;
      });
    },
    [measureAnchor, refreshQuick]
  );

  useEffect(() => {
    const id = window.setInterval(() => setNowDate(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    refreshQuick();
    const id = window.setInterval(refreshQuick, openPanel === "quick" ? 3000 : 10000);
    return () => window.clearInterval(id);
  }, [refreshQuick, openPanel]);

  useEffect(() => {
    for (const p of PINNED_APPS) {
      if (!p.iconPath) continue;
      invoke<string | null>("app_icon", { path: p.iconPath })
        .then((ico) => setPinIcons((prev) => ({ ...prev, [p.name]: ico })))
        .catch(() => {});
    }
  }, []);

  useEffect(() => {
    let disposed = false;
    const unlisteners: UnlistenFn[] = [];
    const on = <T,>(name: string, cb: (p: T) => void) => {
      listen<T>(name, (e) => !disposed && cb(e.payload))
        .then((u) => (disposed ? u() : unlisteners.push(u)))
        .catch(() => {});
    };

    invoke<Settings>("get_settings")
      .then((s) => {
        if (!disposed) {
          setTheme(s.notchTheme);
          setCatEnabled(s.catEnabled);
        }
      })
      .catch(() => {});

    invoke<WinEntry[]>("list_windows")
      .then((list) => !disposed && setWindows(list))
      .catch(() => {});

    invoke<TaskItem[]>("get_tasks")
      .then((list) => !disposed && setTasks(list))
      .catch(() => {});

    on<Settings>("settings-changed", (s) => {
      setTheme(s.notchTheme);
      setCatEnabled(s.catEnabled);
    });
    on<TaskItem[]>("tasks-changed", setTasks);
    on<WinEntry[]>("windows-changed", setWindows);
    on<TelemetryPayload>("system-telemetry", (p) => {
      setTelemetry(p);
      setCpuHist((prev) => [...prev.slice(-13), p.cpuPercent]);
    });
    on<string>("clipboard-changed", (txt) => {
      const clean = txt.trim();
      if (!clean) return;
      setClipHistory((prev) => [clean, ...prev.filter((item) => item !== clean)].slice(0, 10));
    });
    on<{ hovered: boolean }>("dock-hover", (p) => {
      if (!p.hovered) setTooltip(null);
    });
    on("dock-close-panel", () => {
      setOpenPanel(null);
    });

    return () => {
      disposed = true;
      unlisteners.forEach((u) => u());
    };
  }, []);

  // Keep dock bar exact bounding rect in sync with Rust click-through hit-testing
  useEffect(() => {
    const el = barRef.current;
    if (!el) return;
    const push = () => {
      const r = el.getBoundingClientRect();
      invoke("set_dock_bar_rect", {
        rect: [r.left - 8, r.top - 8, r.right + 8, r.bottom + 8],
      }).catch(() => {});
      if (openPanel) measureAnchor(openPanel);
    };
    push();
    const raf = window.requestAnimationFrame(push);
    const ro = new ResizeObserver(push);
    ro.observe(el);
    window.addEventListener("resize", push);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener("resize", push);
      ro.disconnect();
    };
  }, [windows.length, tasks.length, telemetry.batteryPercent, clipHistory.length, telemetry.media.isPlaying, openPanel, measureAnchor]);

  // Keep open popover bounding rect in sync with Rust click-through hit-testing
  useEffect(() => {
    if (!openPanel) {
      invoke("set_dock_panel_rect", { rect: null }).catch(() => {});
      return;
    }
    const pushRect = () => {
      const el = popRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      invoke("set_dock_panel_rect", {
        rect: [r.left - 6, r.top - 6, r.right + 6, r.bottom + 6],
      }).catch(() => {});
    };
    const raf = window.requestAnimationFrame(pushRect);
    const ro = new ResizeObserver(pushRect);
    if (popRef.current) ro.observe(popRef.current);
    return () => {
      window.cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [openPanel, anchorX, quick.brightness, clipHistory.length, tasks.length]);

  const bumpToday = () => {
    setTodayCount((prev) => {
      const next = prev >= 7 ? 1 : prev + 1;
      try {
        localStorage.setItem(TODAY_KEY(), String(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  const handleCopyText = (txt: string) => {
    if (!txt) return;
    invoke("set_clipboard", { text: txt }).catch(() => {});
    setCopiedFlash(true);
    window.setTimeout(() => setCopiedFlash(false), 1100);
  };

  const handleLaunchAndClose = (target: string) => {
    setOpenPanel(null);
    invoke("launch", { target }).catch(() => {});
  };

  const handleShortcut = (kind: "screenshot" | "desktop" | "notifications" | "action_center" | "lock") => {
    setOpenPanel(null);
    invoke("system_shortcut", { kind }).catch(() => {});
  };

  const handleSetVolume = (pct: number) => {
    setQuick((q) => ({ ...q, volume: pct, muted: pct === 0 ? true : false }));
    invoke<QuickState>("set_volume", { percent: pct })
      .then(setQuick)
      .catch(() => {});
  };

  const handleSetMute = (muted: boolean) => {
    setQuick((q) => ({ ...q, muted }));
    invoke<QuickState>("set_mute", { muted })
      .then(setQuick)
      .catch(() => {});
  };

  const handleSetBrightness = (pct: number) => {
    setQuick((q) => ({ ...q, brightness: pct }));
    invoke<QuickState>("set_brightness", { percent: pct })
      .then(setQuick)
      .catch(() => {});
  };

  const handleSetRadio = (kind: "wifi" | "bluetooth", on: boolean) => {
    setQuick((q) =>
      kind === "wifi" ? { ...q, wifiOn: on } : { ...q, bluetoothOn: on }
    );
    invoke<QuickState>("set_radio", { kind, on })
      .then(setQuick)
      .catch(() => {});
  };

  const handleSetPowerMode = (mode: "efficiency" | "balanced" | "performance") => {
    setQuick((q) => ({ ...q, powerMode: mode }));
    invoke<QuickState>("set_power_mode", { mode })
      .then(setQuick)
      .catch(() => {});
  };

  const handleToggleTheme = () => {
    const next: NotchTheme = theme === "light" ? "classic" : "light";
    setTheme(next);
    invoke("set_notch_theme", { theme: next }).catch(() => {});
  };

  const isLight = theme === "light";
  const lastClip = clipHistory[0] ?? "";
  const cpu = Math.round(telemetry.cpuPercent);
  const ram = Math.round(telemetry.ramPercent);
  const diskPct = Math.round(telemetry.diskUsedPercent);
  const diskFree = Math.round(telemetry.diskFreeGb);

  const accent = isLight ? "#5B50D6" : "#7C72F2";
  const ramTone = ram >= 85 ? "#E5484D" : ram >= 70 ? "#E5A00D" : accent;
  const diskTone = diskPct >= 90 ? "#E5484D" : diskPct >= 78 ? "#E5A00D" : accent;

  const clockStr = `${String(nowDate.getHours()).padStart(2, "0")}:${String(
    nowDate.getMinutes()
  ).padStart(2, "0")}`;
  const weekday = nowDate.toLocaleDateString("vi-VN", { weekday: "short" });
  const dayNum = String(nowDate.getDate()).padStart(2, "0");
  const matchedHwnds = new Set<number>();
  const pinMatches = PINNED_APPS.map((pin) => {
    const found = windows.find((w) => {
      const stem = basename(w.exe).toLowerCase();
      return stem && pin.matchExes.includes(stem);
    });
    if (found) matchedHwnds.add(found.hwnd);
    return found ?? null;
  });
  const maxShown = windows.filter((w) => !matchedHwnds.has(w.hwnd)).slice(0, 12);

  const wifiOffline = quick.wifiOn === false || (!quick.online && quick.wifiOn !== true);
  const isMuted = quick.muted || (quick.hasAudio && quick.volume === 0);

  const popWidth = openPanel === "context" ? 284 : openPanel === "tasks" ? 308 : 368;
  const viewW = typeof window !== "undefined" ? window.innerWidth : 1480;
  const popLeft = Math.max(12, Math.min(viewW - popWidth - 12, anchorX - popWidth / 2));

  return (
    <div className={`sm-dock-root ${isLight ? "sm-light" : "sm-dark"}`}>
      {openPanel && (
        <div
          ref={popRef}
          className="sm-popover-slot"
          style={{ left: `${popLeft}px`, width: `${popWidth}px` }}
        >
          {openPanel === "tasks" ? (
            <TaskPanel
              tasks={tasks}
              onSaveTasks={(next) => {
                setTasks(next);
                saveTasksRemote(next);
              }}
              onOpenNotch={() => {
                setOpenPanel(null);
                invoke("open_notch_tab", { tab: "pomo" }).catch(() => {});
              }}
            />
          ) : openPanel === "context" ? (
            <ContextPanel
              media={telemetry.media}
              clipHistory={clipHistory}
              onMediaAction={(action) => invoke("media_action", { action }).catch(() => {})}
              onCopy={handleCopyText}
              onClearHistory={() => setClipHistory([])}
            />
          ) : (
            <QuickPanel
              tab={openPanel as QuickTab}
              onTabChange={(t) => setOpenPanel(t)}
              quick={quick}
              isLight={isLight}
              nowDate={nowDate}
              todayCount={tasks.length > 0 ? tasks.filter((t) => t.done).length : todayCount}
              onBumpToday={bumpToday}
              onQuickUpdated={setQuick}
              onSetVolume={handleSetVolume}
              onSetMute={handleSetMute}
              onSetBrightness={handleSetBrightness}
              onSetRadio={handleSetRadio}
              onSetPowerMode={handleSetPowerMode}
              onToggleTheme={handleToggleTheme}
              onShortcut={handleShortcut}
              onLaunch={handleLaunchAndClose}
            />
          )}
        </div>
      )}

      {!openPanel && tooltip && <div className="sm-tooltip">{tooltip}</div>}

      <div ref={barRef} className="sm-dock-bar" onMouseLeave={() => setTooltip(null)}>
        {/* Pill 1: NotchOwl-synced Tasks (1 square per task, live completed counter) */}
        {(() => {
          const doneCount = tasks.filter((t) => t.done).length;
          const total = tasks.length;
          const shown = tasks.slice(0, 12);
          const extra = Math.max(0, total - 12);
          return (
            <button
              ref={taskRef}
              type="button"
              className={`sm-island sm-btn-island sm-activity ${openPanel === "tasks" ? "active" : ""}`}
              onMouseEnter={() =>
                setTooltip(
                  total === 0
                    ? "Chưa có nhiệm vụ · Nhấn để thêm"
                    : `Nhiệm vụ: ${doneCount}/${total} hoàn thành · Nhấn để quản lý`
                )
              }
              onClick={() => togglePanel("tasks")}
            >
              <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <rect x="2.2" y="2.2" width="11.6" height="11.6" rx="2.6" />
                <path d="m5.2 8.2 1.9 1.9 3.7-4" />
              </svg>
              <span className="sm-num">{total === 0 ? "0" : `${doneCount}/${total}`}</span>
              <span className="sm-dim">{total === 0 ? "việc" : "xong"}</span>
              {total > 0 && (
                <span className="sm-dots-7" aria-hidden="true">
                  {shown.map((t) => (
                    <i
                      key={t.id}
                      className={t.done ? "on" : ""}
                      title={t.title}
                    />
                  ))}
                  {extra > 0 && <span className="sm-task-more">+{extra}</span>}
                </span>
              )}
            </button>
          );
        })()}

        {/* Pill 2: CPU % + waveform (click -> Task Manager) */}
        <button
          type="button"
          className="sm-island sm-btn-island sm-metric"
          onMouseEnter={() => setTooltip(`CPU ${cpu}% · Nhấn để mở Task Manager`)}
          onClick={() => invoke("launch", { target: "taskmgr.exe" }).catch(() => {})}
        >
          <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeOpacity="0.65" strokeWidth="1.5">
            <rect x="3.5" y="3.5" width="9" height="9" rx="2" />
            <rect x="6" y="6" width="4" height="4" rx="0.6" />
          </svg>
          <span className="sm-num">{cpu}%</span>
          <span className="sm-wave-slot">
            <Waveform data={cpuHist} />
          </span>
        </button>

        {/* Pill 3: RAM ring + used GB (click -> Task Manager) */}
        <button
          type="button"
          className="sm-island sm-btn-island sm-metric"
          onMouseEnter={() =>
            setTooltip(
              telemetry.ramTotalGb > 0
                ? `RAM ${telemetry.ramUsedGb.toFixed(1)} / ${telemetry.ramTotalGb.toFixed(0)} GB · Task Manager`
                : `RAM ${ram}% · Task Manager`
            )
          }
          onClick={() => invoke("launch", { target: "taskmgr.exe" }).catch(() => {})}
        >
          <ProgressRing
            pct={ram}
            tone={ramTone}
            icon={
              <svg viewBox="0 0 12 12" width="9" height="9" fill="none" stroke="currentColor" strokeWidth="1.4">
                <rect x="2" y="2.5" width="8" height="7" rx="1.2" />
                <path d="M4.5 5v2M7.5 5v2" />
              </svg>
            }
          />
          <span className="sm-num">{ram}%</span>
          <span className="sm-dim">{telemetry.ramUsedGb.toFixed(1)} GB</span>
        </button>

        {/* Pill 4: Split Status (Quick Settings) & Date/Clock (Calendar) */}
        <div ref={statusRef} className="sm-island sm-status-split">
          <button
            type="button"
            className={`sm-status-half ${openPanel === "quick" ? "active" : ""}`}
            onMouseEnter={() => setTooltip("Mở điều khiển nhanh (Wi-Fi, Bluetooth, Âm lượng, Pin)")}
            onClick={() => togglePanel("quick")}
            aria-label="Mở điều khiển nhanh"
          >
            <svg
              viewBox="0 0 16 16"
              width="14"
              height="14"
              fill="none"
              stroke="currentColor"
              strokeOpacity={wifiOffline ? 0.4 : 0.85}
              strokeWidth="1.5"
              strokeLinecap="round"
            >
              <path d="M2.2 6.4a8.2 8.2 0 0 1 11.6 0" />
              <path d="M4.6 9a4.8 4.8 0 0 1 6.8 0" />
              <circle cx="8" cy="11.8" r="0.9" fill="currentColor" stroke="none" />
              {wifiOffline && <path d="M2.8 2.8l10.4 10.4" strokeOpacity="0.85" />}
            </svg>

            <svg
              viewBox="0 0 16 16"
              width="14"
              height="14"
              fill="none"
              stroke="currentColor"
              strokeOpacity={isMuted ? 0.5 : 0.85}
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M3 6.2h2.6L9 3.2v9.6L5.6 9.8H3z" />
              {isMuted ? (
                <path d="M11.2 6.2l2.6 3.6M13.8 6.2l-2.6 3.6" />
              ) : (
                <path d="M11.3 5.8a3.2 3.2 0 0 1 0 4.4" />
              )}
            </svg>

            {telemetry.batteryPercent !== null && (
              <span className="sm-batt">
                <svg viewBox="0 0 18 12" width="15" height="10" fill="none" stroke="currentColor" strokeWidth="1.3">
                  <rect x="1" y="1.5" width="13" height="9" rx="1.8" />
                  <path d="M15.8 4.2v3.6" strokeLinecap="round" />
                  <rect
                    x="2.8"
                    y="3.3"
                    width={Math.max(1.2, (telemetry.batteryPercent / 100) * 9.4)}
                    height="5.4"
                    rx="0.8"
                    fill="currentColor"
                    stroke="none"
                  />
                </svg>
                <span className="sm-dim">{telemetry.batteryPercent}%</span>
              </span>
            )}
          </button>

          <span className="sm-split-sep" />

          <button
            type="button"
            className={`sm-status-half ${openPanel === "calendar" ? "active" : ""}`}
            onMouseEnter={() => setTooltip("Mở lịch tháng")}
            onClick={() => togglePanel("calendar")}
            aria-label="Mở lịch tháng"
          >
            <span className="sm-dim sm-date">{weekday} {dayNum}</span>
            <span className="sm-num">{clockStr}</span>
          </button>
        </div>

        {/* Pill 5: Context pill (Active Media OR Latest Clipboard / OTP) */}
        <div
          ref={contextRef}
          className={`sm-island sm-btn-island sm-context-wrap ${openPanel === "context" ? "active" : ""}`}
        >
          <button
            type="button"
            className="sm-context-main"
            onMouseEnter={() =>
              setTooltip(
                telemetry.media.isPlaying && telemetry.media.title
                  ? `Đang phát: ${telemetry.media.title} (nhấn để mở điều khiển)`
                  : lastClip
                    ? "Nhấn để mở lịch sử clipboard & media"
                    : "Mở bảng Media & Clipboard"
              )
            }
            onClick={() => togglePanel("context")}
          >
            {telemetry.media.isPlaying && telemetry.media.title ? (
              <>
                <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M6 12.2V4l7-1.6v8.2" />
                  <circle cx="4.4" cy="12.2" r="1.6" />
                  <circle cx="11.4" cy="10.6" r="1.6" />
                </svg>
                <span className="sm-ctx-txt">{formatSnippet(telemetry.media.title)}</span>
              </>
            ) : (
              <>
                {lastClip && isOtpLike(lastClip) ? (
                  <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeOpacity="0.72" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="5.5" cy="8" r="2.8" />
                    <path d="M8.3 8h5.2M11.6 8v2.2M13.5 8v1.6" />
                  </svg>
                ) : (
                  <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeOpacity="0.72" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="4" y="3.5" width="8" height="10" rx="1.6" />
                    <path d="M6 3.5V2.6h4v.9" />
                  </svg>
                )}
                <span className={`sm-ctx-txt ${lastClip && isOtpLike(lastClip) ? "sm-num" : ""}`}>
                  {copiedFlash ? "Đã chép" : lastClip ? formatSnippet(lastClip) : "Clipboard"}
                </span>
              </>
            )}
          </button>
          {lastClip && !(telemetry.media.isPlaying && telemetry.media.title) && (
            <button
              type="button"
              className="sm-inline-ico"
              title="Sao chép nhanh mục gần nhất"
              aria-label="Sao chép nhanh"
              onClick={(e) => {
                e.stopPropagation();
                handleCopyText(lastClip);
              }}
            >
              <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" strokeOpacity="0.7" strokeWidth="1.5">
                <rect x="5.5" y="5.5" width="7" height="7" rx="1.4" />
                <path d="M3.5 10.5V4.8a1.3 1.3 0 0 1 1.3-1.3h5.7" />
              </svg>
            </button>
          )}
        </div>

        {/* Pill 6: Start + Pinned Apps + Live Open Windows */}
        <div className="sm-island sm-apps">
          <button
            type="button"
            className="sm-app-btn sm-start"
            onMouseEnter={() => setTooltip("Start Menu")}
            onClick={() => invoke("open_start").catch(() => {})}
            aria-label="Start Menu"
          >
            <svg viewBox="0 0 16 16" width="15" height="15" fill="currentColor">
              <rect x="1.5" y="1.5" width="5.8" height="5.8" rx="1.5" />
              <rect x="8.7" y="1.5" width="5.8" height="5.8" rx="1.5" />
              <rect x="1.5" y="8.7" width="5.8" height="5.8" rx="1.5" />
              <rect x="8.7" y="8.7" width="5.8" height="5.8" rx="1.5" />
            </svg>
          </button>

          {PINNED_APPS.map((pin, idx) => {
            const icon = pinIcons[pin.name];
            const running = pinMatches[idx];
            return (
              <button
                key={pin.name}
                type="button"
                className={`sm-app-btn ${running?.active ? "active" : ""} ${running?.minimized ? "minimized" : ""}`}
                onMouseEnter={() =>
                  setTooltip(
                    running ? `${running.title || pin.name} · Giữa: mở cửa sổ mới` : pin.name
                  )
                }
                onClick={() => {
                  if (running) {
                    invoke("activate_window", { hwnd: running.hwnd }).catch(() => {});
                  } else {
                    invoke("launch", { target: pin.target }).catch(() => {});
                  }
                }}
                onAuxClick={(e) => {
                  if (e.button === 1) {
                    e.preventDefault();
                    invoke("launch", { target: pin.target }).catch(() => {});
                  }
                }}
                aria-label={pin.name}
              >
                {icon ? (
                  <img src={icon} alt={pin.name} draggable={false} />
                ) : (
                  <span className="sm-monogram">{pin.fallback}</span>
                )}
                {running && <span className="sm-ind" />}
              </button>
            );
          })}

          {maxShown.length > 0 && <div className="sm-sep" />}

          {maxShown.map((win) => (
            <button
              key={win.hwnd}
              type="button"
              className={`sm-app-btn ${win.active ? "active" : ""} ${win.minimized ? "minimized" : ""}`}
              onMouseEnter={() => setTooltip(win.title || basename(win.exe))}
              onClick={() => invoke("activate_window", { hwnd: win.hwnd }).catch(() => {})}
              onAuxClick={(e) => {
                if (e.button === 1) {
                  e.preventDefault();
                  invoke("close_window", { hwnd: win.hwnd }).catch(() => {});
                }
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                invoke("close_window", { hwnd: win.hwnd }).catch(() => {});
              }}
              aria-label={win.title}
            >
              {win.icon ? (
                <img src={win.icon} alt="" draggable={false} />
              ) : (
                <span className="sm-monogram">{monogram(win.title, win.exe)}</span>
              )}
              <span className="sm-ind" />
            </button>
          ))}
        </div>

        {/* Circular Cat Control Orb */}
        <button
          type="button"
          className={`sm-island sm-orb ${catEnabled ? "on" : ""}`}
          onMouseEnter={() => setTooltip("Trái: bật/tắt mèo · Phải: Loading trên trán")}
          onClick={() => invoke("set_cat_enabled", { enabled: !catEnabled }).catch(() => {})}
          onContextMenu={(e) => {
            e.preventDefault();
            invoke("cat_action", { action: "loading" }).catch(() => {});
          }}
          aria-label="Điều khiển mèo"
        >
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 10V4l4 3h6l4-3v6a7 7 0 0 1-14 0Z" />
            <circle cx="9.5" cy="11.5" r="0.8" fill="currentColor" />
            <circle cx="14.5" cy="11.5" r="0.8" fill="currentColor" />
          </svg>
        </button>

        {/* Pill 7: Disk Free Space Ring (click -> C:\) */}
        <button
          type="button"
          className="sm-island sm-btn-island sm-metric"
          onMouseEnter={() =>
            setTooltip(
              telemetry.diskTotalGb > 0
                ? `Ổ C: còn trống ${diskFree} / ${Math.round(telemetry.diskTotalGb)} GB · Mở ổ C:`
                : "Mở ổ C:"
            )
          }
          onClick={() => invoke("launch", { target: "C:\\" }).catch(() => {})}
        >
          <ProgressRing
            pct={diskPct}
            tone={diskTone}
            icon={
              <svg viewBox="0 0 12 12" width="9" height="9" fill="none" stroke="currentColor" strokeWidth="1.4">
                <rect x="1.8" y="3" width="8.4" height="6" rx="1.2" />
                <circle cx="4" cy="6" r="0.6" fill="currentColor" stroke="none" />
              </svg>
            }
          />
          <span className="sm-num">{diskFree} GB</span>
          <span className="sm-dim">trống</span>
        </button>
      </div>
    </div>
  );
}
