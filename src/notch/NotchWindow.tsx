import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getTagMeta, saveTasksRemote } from "../tasks";
import type { HoverPayload, Settings, ShelfItem, TaskItem, TelemetryPayload } from "../types";
import { AppsLookTab } from "./AppsLookTab";
import { DropShelfWidget } from "./DropShelfWidget";
import { MediaWidget } from "./MediaWidget";
import { TaskFocusTab } from "./TaskFocusTab";
import { WeekAheadTab } from "./WeekAheadTab";

type NotchTab = "pomo" | "week" | "music" | "stash" | "apps";

const INITIAL_TELEMETRY: TelemetryPayload = {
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
};

const INITIAL_SETTINGS: Settings = {
  catColor: "black",
  catMode: "follow",
  catScale: 1,
  catEnabled: false,
  notchVisible: true,
  dockVisible: true,
  replaceTaskbar: true,
  notchTheme: "classic",
  notchShape: "notch",
};

function fmtMmSs(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function CpuRing({ pct }: { pct: number }) {
  const r = 7;
  const c = 2 * Math.PI * r;
  const offset = c * (1 - Math.min(100, Math.max(0, pct)) / 100);
  const col = pct >= 85 ? "#E5484D" : pct >= 68 ? "#E5A00D" : "#34C759";
  return (
    <svg width="16" height="16" viewBox="0 0 18 18" aria-hidden="true">
      <circle cx="9" cy="9" r={r} fill="none" stroke="currentColor" strokeOpacity="0.18" strokeWidth="2" />
      <circle
        cx="9"
        cy="9"
        r={r}
        fill="none"
        stroke={col}
        strokeWidth="2"
        strokeDasharray={c}
        strokeDashoffset={offset}
        strokeLinecap="round"
        transform="rotate(-90 9 9)"
      />
    </svg>
  );
}

function EarSvg() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M24 0H0C13.25 0 24 10.75 24 24V0Z" fill="currentColor" />
    </svg>
  );
}

export function NotchWindow() {
  const [hovered, setHovered] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [tab, setTab] = useState<NotchTab>("pomo");
  const [stashMode, setStashMode] = useState<"shelf" | "clip">("shelf");

  const [settings, setSettings] = useState<Settings>(INITIAL_SETTINGS);
  const [telemetry, setTelemetry] = useState<TelemetryPayload>(INITIAL_TELEMETRY);
  const [cpuHistory, setCpuHistory] = useState<number[]>(() => Array(18).fill(0));
  const [shelfItems, setShelfItems] = useState<ShelfItem[]>([]);
  const [clipHistory, setClipHistory] = useState<string[]>([]);
  const [copiedClipIdx, setCopiedClipIdx] = useState<number | null>(null);

  const [pomoSec, setPomoSec] = useState(25 * 60);
  const [pomoPreset, setPomoPreset] = useState(25);
  const [pomoRunning, setPomoRunning] = useState(false);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [nowDate, setNowDate] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setNowDate(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!pomoRunning) return;
    const id = window.setInterval(() => {
      setPomoSec((prev) => {
        if (prev <= 1) {
          setPomoRunning(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [pomoRunning]);

  useEffect(() => {
    let disposed = false;
    const unlisteners: UnlistenFn[] = [];
    const on = <T,>(name: string, cb: (p: T) => void) => {
      listen<T>(name, (e) => !disposed && cb(e.payload))
        .then((u) => (disposed ? u() : unlisteners.push(u)))
        .catch(() => {});
    };

    invoke<Settings>("get_settings")
      .then((s) => !disposed && setSettings(s))
      .catch(() => {});

    invoke<TaskItem[]>("get_tasks")
      .then((list) => !disposed && setTasks(list))
      .catch(() => {});

    on<Settings>("settings-changed", setSettings);
    on<TaskItem[]>("tasks-changed", setTasks);
    on<string>("notch-open-tab", (targetTab) => {
      if (targetTab === "pomo" || targetTab === "week" || targetTab === "music" || targetTab === "stash" || targetTab === "apps") {
        setTab(targetTab);
      }
      setPinned(true);
      setHovered(true);
    });
    on<HoverPayload>("notch-hover", (p) => {
      setHovered(p.hovered);
      setDragging(p.dragging);
    });
    on<TelemetryPayload>("system-telemetry", (p) => {
      setTelemetry(p);
      setCpuHistory((prev) => [...prev.slice(-17), p.cpuPercent]);
    });
    on<string>("clipboard-changed", (txt) => {
      const clean = txt.trim();
      if (!clean) return;
      setClipHistory((prev) => [clean, ...prev.filter((x) => x !== clean)].slice(0, 14));
    });

    return () => {
      disposed = true;
      unlisteners.forEach((u) => u());
    };
  }, []);

  const togglePin = () => {
    const next = !pinned;
    setPinned(next);
    invoke("set_notch_pinned", { pinned: next }).catch(() => {});
  };

  const addShelfItems = (newItems: ShelfItem[]) => {
    setShelfItems((prev) => [...newItems, ...prev].slice(0, 12));
  };

  const removeShelfItem = (id: string) => {
    setShelfItems((prev) => {
      const target = prev.find((i) => i.id === id);
      if (target?.objectUrl) URL.revokeObjectURL(target.objectUrl);
      return prev.filter((i) => i.id !== id);
    });
  };

  const clearShelf = () => {
    setShelfItems((prev) => {
      for (const item of prev) if (item.objectUrl) URL.revokeObjectURL(item.objectUrl);
      return [];
    });
  };

  const copyClipItem = (text: string, idx: number) => {
    invoke("set_clipboard", { text }).catch(() => {
      navigator.clipboard.writeText(text).catch(() => {});
    });
    setCopiedClipIdx(idx);
    window.setTimeout(() => setCopiedClipIdx((c) => (c === idx ? null : c)), 1100);
  };

  const handleSaveTasks = (next: TaskItem[]) => {
    setTasks(next);
    saveTasksRemote(next);
  };

  const expanded = hovered || pinned;
  const clockText = `${String(nowDate.getHours()).padStart(2, "0")}:${String(
    nowDate.getMinutes()
  ).padStart(2, "0")}`;
  const dateText = nowDate.toLocaleDateString("vi-VN", {
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
  });
  const isPlaying = telemetry.media.isPlaying;
  const pinnedTask = tasks.find((t) => t.pinned && !t.done) ?? null;
  const pinnedDot = pinnedTask ? getTagMeta(pinnedTask.tag).dot : "#C4B5FD";
  const doneTaskCount = tasks.filter((t) => t.done).length;
  const centerLabel =
    pomoRunning && pinnedTask
      ? `${fmtMmSs(pomoSec)} · ${pinnedTask.title}`
      : pomoRunning
        ? `Tập trung · ${fmtMmSs(pomoSec)}`
        : pinnedTask
          ? `${pinnedTask.title}${pinnedTask.dueTime ? ` · ${pinnedTask.dueTime}` : ""}`
          : isPlaying && telemetry.media.title
            ? telemetry.media.title
            : `${clockText} · ${dateText}`;

  const dockTabs: { key: NotchTab; label: string; icon: JSX.Element }[] = [
    {
      key: "pomo",
      label: "Nhiệm vụ",
      icon: (
        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <rect x="4" y="4" width="16" height="16" rx="3" />
          <path d="m8.5 12.2 2.3 2.3 4.8-5" />
        </svg>
      ),
    },
    {
      key: "week",
      label: "Tuần này",
      icon: (
        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="5" width="18" height="16" rx="3" />
          <path d="M8 3v4M16 3v4M3 10h18" />
          <circle cx="8" cy="15" r="1" fill="currentColor" stroke="none" />
          <circle cx="12" cy="15" r="1" fill="currentColor" stroke="none" />
          <circle cx="16" cy="15" r="1" fill="currentColor" stroke="none" />
        </svg>
      ),
    },
    {
      key: "music",
      label: "Media",
      icon: (
        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M9 18V5l12-2v13" />
          <circle cx="6" cy="18" r="3" />
          <circle cx="18" cy="16" r="3" />
        </svg>
      ),
    },
    {
      key: "stash",
      label: "Kệ",
      icon: (
        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <rect x="4" y="4" width="16" height="16" rx="3" />
          <path d="M4 13h4l2 2h4l2-2h4" />
        </svg>
      ),
    },
    {
      key: "apps",
      label: "Cài đặt",
      icon: (
        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <rect x="4" y="4" width="6" height="6" rx="1.5" />
          <rect x="14" y="4" width="6" height="6" rx="1.5" />
          <rect x="4" y="14" width="6" height="6" rx="1.5" />
          <rect x="14" y="14" width="6" height="6" rx="1.5" />
        </svg>
      ),
    },
  ];

  return (
    <div className="nn-stage">
      <div className={`nn-assembly shape-${settings.notchShape}`}>
        <div
          className={`nn-shell shape-${settings.notchShape} look-${settings.notchTheme} ${
            expanded ? "is-expanded" : isPlaying ? "is-closed has-media" : "is-closed"
          } ${dragging && expanded ? "drag-glow" : ""}`}
          onMouseEnter={() => setHovered(true)}
        >
          <span className="nn-ear ear-left" aria-hidden="true">
            <EarSvg />
          </span>
          <span className="nn-ear ear-right" aria-hidden="true">
            <EarSvg />
          </span>

          {/* Closed Bar */}
          <div className="nn-closed-bar" aria-hidden={expanded}>
            <div className="nn-slot-left">
              {pomoRunning || pinnedTask ? (
                <span className="nn-pomo-dot" style={{ backgroundColor: pinnedDot }} />
              ) : (
                <CpuRing pct={telemetry.cpuPercent} />
              )}
            </div>

            <div className="nn-closed-center" title={centerLabel}>
              {centerLabel}
            </div>

            <div className="nn-slot-right">
              {isPlaying ? (
                <div className="nn-eq5 mini playing" aria-hidden="true">
                  <i /><i /><i /><i />
                </div>
              ) : tasks.length > 0 && pinnedTask ? (
                <span className="nn-closed-count">
                  {doneTaskCount}/{tasks.length}
                </span>
              ) : (
                <div className="nn-mini-eyes" aria-hidden="true">
                  <span />
                  <span />
                </div>
              )}
            </div>
          </div>

          {/* Expanded Panel */}
          <div className="nn-expanded-panel" aria-hidden={!expanded}>
            <div className="nn-status-bar">
              <div className="nn-status-left">
                <CpuRing pct={telemetry.cpuPercent} />
                <span>{Math.round(telemetry.cpuPercent)}%</span>
              </div>

              <div className="nn-status-center">
                <span className="nn-date">{dateText}</span>
                <span className="nn-time">{clockText}</span>
              </div>

              <button
                type="button"
                className="nn-icon-action"
                onClick={() => setTab(tab === "apps" ? "pomo" : "apps")}
                title="Cài đặt"
                aria-label="Cài đặt"
              >
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="3" />
                  <path d="M12 2v3M12 19v3M4.9 4.9 7 7M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1 7 17M17 7l2.1-2.1" />
                </svg>
              </button>
            </div>

            <div className="nn-body">
              {tab === "pomo" && (
                <TaskFocusTab
                  tasks={tasks}
                  onSaveTasks={handleSaveTasks}
                  pomoSec={pomoSec}
                  pomoPreset={pomoPreset}
                  pomoRunning={pomoRunning}
                  onTogglePomo={() => {
                    if (pomoSec <= 0) setPomoSec(pomoPreset * 60);
                    setPomoRunning((r) => !r);
                  }}
                  onSelectPreset={(m) => {
                    setPomoRunning(false);
                    setPomoPreset(m);
                    setPomoSec(m * 60);
                  }}
                  onResetPomo={() => {
                    setPomoRunning(false);
                    setPomoSec(pomoPreset * 60);
                  }}
                />
              )}

              {tab === "week" && (
                <WeekAheadTab tasks={tasks} onSaveTasks={handleSaveTasks} />
              )}

              {tab === "music" && (
                <MediaWidget
                  media={telemetry.media}
                  cpuPercent={telemetry.cpuPercent}
                  ramPercent={telemetry.ramPercent}
                  ramUsedGb={telemetry.ramUsedGb}
                  ramTotalGb={telemetry.ramTotalGb}
                  cpuHistory={cpuHistory}
                />
              )}

              {tab === "stash" && (
                <div className="nn-stash-page">
                  <div className="nn-stash-hdr">
                    <div className="nn-seg">
                      <button
                        type="button"
                        className={`nn-seg-btn ${stashMode === "shelf" ? "active" : ""}`}
                        onClick={() => setStashMode("shelf")}
                      >
                        Kệ tệp {shelfItems.length > 0 ? `(${shelfItems.length})` : ""}
                      </button>
                      <button
                        type="button"
                        className={`nn-seg-btn ${stashMode === "clip" ? "active" : ""}`}
                        onClick={() => setStashMode("clip")}
                      >
                        Clipboard {clipHistory.length > 0 ? `(${clipHistory.length})` : ""}
                      </button>
                    </div>
                    {stashMode === "clip" && clipHistory.length > 0 && (
                      <button
                        type="button"
                        className="nn-pill sm"
                        onClick={() => setClipHistory([])}
                      >
                        Xóa
                      </button>
                    )}
                  </div>

                  {stashMode === "shelf" ? (
                    <DropShelfWidget
                      items={shelfItems}
                      externalDragging={dragging && expanded}
                      onAddItems={addShelfItems}
                      onRemoveItem={removeShelfItem}
                      onClearAll={clearShelf}
                    />
                  ) : clipHistory.length === 0 ? (
                    <div className="nn-clip-empty">
                      Chưa có nội dung đã sao chép
                    </div>
                  ) : (
                    <div className="nn-clip-list">
                      {clipHistory.map((txt, idx) => (
                        <button
                          key={`${idx}-${txt.slice(0, 12)}`}
                          type="button"
                          className="nn-clip-row"
                          onClick={() => copyClipItem(txt, idx)}
                          title={txt}
                        >
                          <span className="nn-clip-txt">{txt}</span>
                          <span className="nn-clip-tag">
                            {copiedClipIdx === idx ? "Đã chép" : "Chép"}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {tab === "apps" && <AppsLookTab settings={settings} />}
            </div>

            <div className="nn-grab-handle" aria-hidden="true" />
          </div>
        </div>

        {/* Detached Bottom Tab Pill */}
        <div className={`nn-detached-row ${expanded ? "visible" : ""}`}>
          <div className="nn-dock-pill" role="tablist">
            {dockTabs.map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={tab === t.key}
                className={`nn-dock-tab ${tab === t.key ? "active" : ""}`}
                onClick={() => setTab(t.key)}
                title={t.label}
              >
                <span className="nn-dock-ico">{t.icon}</span>
                {tab === t.key && <span>{t.label}</span>}
              </button>
            ))}
          </div>

          <button
            type="button"
            className={`nn-dock-circle ${pinned ? "pinned" : ""}`}
            onClick={togglePin}
            title={pinned ? "Bỏ ghim" : "Ghim mở Notch"}
            aria-label={pinned ? "Bỏ ghim" : "Ghim mở Notch"}
          >
            <svg viewBox="0 0 24 24" width="14" height="14" fill={pinned ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 17v5" />
              <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1Z" />
            </svg>
          </button>
        </div>
      </div>
    </div>
  );
}
