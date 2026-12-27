import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type {
  AudioDeviceInfo,
  BluetoothDeviceInfo,
  PowerDetails,
  QuickState,
  WifiNetwork,
  WifiScanResult,
} from "../types";

export type QuickTab = "quick" | "calendar";
type SubView = "main" | "wifi" | "bluetooth" | "sound" | "power";

interface QuickPanelProps {
  tab: QuickTab;
  onTabChange: (tab: QuickTab) => void;
  quick: QuickState;
  isLight: boolean;
  nowDate: Date;
  todayCount: number;
  onBumpToday: () => void;
  onQuickUpdated: (next: QuickState) => void;
  onSetVolume: (pct: number) => void;
  onSetMute: (muted: boolean) => void;
  onSetBrightness: (pct: number) => void;
  onSetRadio: (kind: "wifi" | "bluetooth", on: boolean) => void;
  onSetPowerMode: (mode: "efficiency" | "balanced" | "performance") => void;
  onToggleTheme: () => void;
  onShortcut: (kind: "screenshot" | "desktop" | "notifications" | "action_center" | "lock") => void;
  onLaunch: (target: string) => void;
}

const WEEKDAYS = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];

function formatBatteryMeta(q: QuickState): string {
  if (q.batteryPercent === null) {
    return q.batteryPlugged ? "Nguồn AC" : "Máy bàn";
  }
  if (q.batteryCharging) {
    return `${q.batteryPercent}% · Đang sạc`;
  }
  if (q.batteryPlugged) {
    return `${q.batteryPercent}% · Cắm nguồn`;
  }
  if (q.batteryMinutes !== null && q.batteryMinutes > 0 && q.batteryMinutes < 24 * 60) {
    const h = Math.floor(q.batteryMinutes / 60);
    const m = q.batteryMinutes % 60;
    return h > 0 ? `${q.batteryPercent}% · ${h}g ${m}p` : `${q.batteryPercent}% · ${m}p`;
  }
  return `${q.batteryPercent}% · Dùng pin`;
}

function powerLabel(mode: string): string {
  if (mode === "efficiency") return "Tiết kiệm";
  if (mode === "performance") return "Hiệu năng";
  return "Cân bằng";
}

function SignalIcon({ signal }: { signal: number }) {
  const level = signal >= 75 ? 4 : signal >= 50 ? 3 : signal >= 25 ? 2 : 1;
  return (
    <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
      <path d="M1.8 5.6a9 9 0 0 1 12.4 0" strokeOpacity={level >= 4 ? 0.95 : 0.25} />
      <path d="M4.1 8.1a5.7 5.7 0 0 1 7.8 0" strokeOpacity={level >= 3 ? 0.95 : 0.25} />
      <path d="M6.3 10.6a2.6 2.6 0 0 1 3.4 0" strokeOpacity={level >= 2 ? 0.95 : 0.25} />
      <circle cx="8" cy="12.6" r="0.9" fill="currentColor" stroke="none" />
    </svg>
  );
}

function AudioGlyph({ headphones }: { headphones: boolean }) {
  if (headphones) {
    return (
      <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 9V8a5 5 0 0 1 10 0v1" />
        <rect x="2.2" y="8.8" width="2.8" height="4.2" rx="1.1" />
        <rect x="11" y="8.8" width="2.8" height="4.2" rx="1.1" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 6.2h2.6L9 3.2v9.6L5.6 9.8H3z" />
      <path d="M11.3 5.8a3.2 3.2 0 0 1 0 4.4" />
    </svg>
  );
}

function SwitchControl({ on, disabled, label, onToggle }: { on: boolean; disabled?: boolean; label: string; onToggle: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      className={`sm-switch ${on ? "on" : ""}`}
      onClick={onToggle}
    >
      <span className="sm-switch-knob" />
    </button>
  );
}

export function QuickPanel({
  tab,
  onTabChange,
  quick,
  isLight,
  nowDate,
  todayCount,
  onBumpToday,
  onQuickUpdated,
  onSetVolume,
  onSetMute,
  onSetBrightness,
  onSetRadio,
  onSetPowerMode,
  onToggleTheme,
  onShortcut,
  onLaunch,
}: QuickPanelProps) {
  const [subView, setSubView] = useState<SubView>("main");
  const [showPowerStrip, setShowPowerStrip] = useState(false);

  // Sliders draft state
  const [volDraft, setVolDraft] = useState<number | null>(null);
  const [briDraft, setBriDraft] = useState<number | null>(null);
  const volTimer = useRef<number | null>(null);
  const briTimer = useRef<number | null>(null);

  // Wi-Fi sub-view state
  const [wifiScan, setWifiScan] = useState<WifiScanResult>({ networks: [], blocked: false, wifiOn: Boolean(quick.wifiOn) });
  const [wifiLoading, setWifiLoading] = useState(false);
  const [wifiBusySsid, setWifiBusySsid] = useState<string | null>(null);
  const [wifiError, setWifiError] = useState<string | null>(null);
  const [pwTarget, setPwTarget] = useState<string | null>(null);
  const [pwInput, setPwInput] = useState("");

  // Bluetooth sub-view state
  const [btDevices, setBtDevices] = useState<BluetoothDeviceInfo[]>([]);
  const [btLoading, setBtLoading] = useState(false);

  // Sound sub-view state
  const [audioDevices, setAudioDevices] = useState<AudioDeviceInfo[]>([]);
  const [audioLoading, setAudioLoading] = useState(false);

  // Power sub-view state
  const [powerDetails, setPowerDetails] = useState<PowerDetails>({ mode: quick.powerMode, plans: [] });
  const [powerLoading, setPowerLoading] = useState(false);

  // Calendar state
  const [viewYear, setViewYear] = useState(() => nowDate.getFullYear());
  const [viewMonth, setViewMonth] = useState(() => nowDate.getMonth());

  useEffect(() => {
    return () => {
      if (volTimer.current !== null) window.clearTimeout(volTimer.current);
      if (briTimer.current !== null) window.clearTimeout(briTimer.current);
    };
  }, []);

  useEffect(() => {
    if (tab !== "quick") {
      setSubView("main");
      setShowPowerStrip(false);
    }
  }, [tab]);

  const loadWifi = useCallback((rescan: boolean) => {
    setWifiLoading(true);
    setWifiError(null);
    invoke<WifiScanResult>("list_wifi", { rescan })
      .then((res) => setWifiScan(res))
      .catch(() => setWifiError("Không đọc được danh sách Wi-Fi"))
      .finally(() => setWifiLoading(false));
  }, []);

  const loadBluetooth = useCallback(() => {
    setBtLoading(true);
    invoke<BluetoothDeviceInfo[]>("list_bluetooth")
      .then(setBtDevices)
      .catch(() => setBtDevices([]))
      .finally(() => setBtLoading(false));
  }, []);

  const loadAudioDevices = useCallback(() => {
    setAudioLoading(true);
    invoke<AudioDeviceInfo[]>("list_audio_devices")
      .then(setAudioDevices)
      .catch(() => setAudioDevices([]))
      .finally(() => setAudioLoading(false));
  }, []);

  const loadPowerDetails = useCallback(() => {
    setPowerLoading(true);
    invoke<PowerDetails>("get_power_details")
      .then(setPowerDetails)
      .catch(() => {})
      .finally(() => setPowerLoading(false));
  }, []);

  const openSubView = (view: SubView) => {
    setShowPowerStrip(false);
    setPwTarget(null);
    setPwInput("");
    setWifiError(null);
    setSubView(view);
    if (view === "wifi") loadWifi(false);
    if (view === "bluetooth") loadBluetooth();
    if (view === "sound") loadAudioDevices();
    if (view === "power") loadPowerDetails();
  };

  const handleConnectWifi = (net: WifiNetwork, password?: string) => {
    setWifiBusySsid(net.ssid);
    setWifiError(null);
    invoke<QuickState>("connect_wifi", { ssid: net.ssid, password: password || null })
      .then((q) => {
        onQuickUpdated(q);
        setPwTarget(null);
        setPwInput("");
        loadWifi(false);
      })
      .catch((err) => {
        setWifiError(typeof err === "string" ? err : "Kết nối thất bại");
      })
      .finally(() => setWifiBusySsid(null));
  };

  const handleDisconnectWifi = () => {
    setWifiLoading(true);
    invoke<QuickState>("disconnect_wifi")
      .then((q) => {
        onQuickUpdated(q);
        loadWifi(false);
      })
      .catch(() => {})
      .finally(() => setWifiLoading(false));
  };

  const handleSelectAudioDevice = (id: string) => {
    invoke<QuickState>("set_audio_device", { id })
      .then((q) => {
        onQuickUpdated(q);
        setAudioDevices((prev) => prev.map((d) => ({ ...d, active: d.id === id })));
      })
      .catch(() => {});
  };

  const handleSelectPowerPlan = (id: string) => {
    invoke<QuickState>("set_power_plan", { id })
      .then((q) => {
        onQuickUpdated(q);
        setPowerDetails((prev) => ({
          ...prev,
          plans: prev.plans.map((p) => ({ ...p, active: p.id === id })),
        }));
      })
      .catch(() => {});
  };

  const handlePowerAction = (kind: "sleep" | "restart" | "shutdown") => {
    setShowPowerStrip(false);
    invoke("power_action", { kind }).catch(() => {});
  };

  const displayVol = volDraft ?? (quick.muted ? 0 : quick.volume);
  const displayBri = briDraft ?? quick.brightness ?? 0;

  const handleVolumeInput = (val: number) => {
    setVolDraft(val);
    if (volTimer.current !== null) window.clearTimeout(volTimer.current);
    volTimer.current = window.setTimeout(() => onSetVolume(val), 55);
  };

  const commitVolume = (val: number) => {
    if (volTimer.current !== null) window.clearTimeout(volTimer.current);
    onSetVolume(val);
    window.setTimeout(() => setVolDraft(null), 160);
  };

  const handleBrightnessInput = (val: number) => {
    setBriDraft(val);
    if (briTimer.current !== null) window.clearTimeout(briTimer.current);
    briTimer.current = window.setTimeout(() => onSetBrightness(val), 55);
  };

  const commitBrightness = (val: number) => {
    if (briTimer.current !== null) window.clearTimeout(briTimer.current);
    onSetBrightness(val);
    window.setTimeout(() => setBriDraft(null), 160);
  };

  const calendarCells = useMemo(() => {
    const first = new Date(viewYear, viewMonth, 1);
    const offset = (first.getDay() + 6) % 7;
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const prevDays = new Date(viewYear, viewMonth, 0).getDate();
    const cells: { day: number; inMonth: boolean; isToday: boolean; key: string }[] = [];
    const todayY = nowDate.getFullYear();
    const todayM = nowDate.getMonth();
    const todayD = nowDate.getDate();
    for (let i = offset - 1; i >= 0; i--) {
      cells.push({ day: prevDays - i, inMonth: false, isToday: false, key: `p-${prevDays - i}` });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({
        day: d,
        inMonth: true,
        isToday: viewYear === todayY && viewMonth === todayM && d === todayD,
        key: `c-${d}`,
      });
    }
    const total = cells.length <= 35 ? 35 : 42;
    let nextDay = 1;
    while (cells.length < total) {
      cells.push({ day: nextDay, inMonth: false, isToday: false, key: `n-${nextDay}` });
      nextDay++;
    }
    return cells;
  }, [viewYear, viewMonth, nowDate]);

  const shiftMonth = (delta: number) => {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  };

  const wifiAvailable = quick.wifiOn !== null;
  const wifiActive = wifiAvailable ? Boolean(quick.wifiOn) : quick.online;
  const wifiSub = !wifiAvailable
    ? quick.online
      ? "Ethernet"
      : "Không có"
    : quick.wifiOn
      ? quick.wifiName || (quick.online ? "Đã kết nối" : "Đang bật")
      : "Đang tắt";

  const btAvailable = quick.bluetoothOn !== null;
  const btSub = !btAvailable
    ? "Không có"
    : quick.bluetoothOn
      ? quick.btDeviceName || "Đang bật"
      : "Đang tắt";

  const soundSub = quick.muted
    ? "Đã tắt tiếng"
    : quick.audioDeviceName || "Loa mặc định";

  const monthTitle = `Tháng ${viewMonth + 1}, ${viewYear}`;
  const fullDateTitle = nowDate.toLocaleDateString("vi-VN", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });

  // ---------------------------------------------------------------- Sub-view Header
  const renderSubHead = (title: string, switchNode?: JSX.Element) => (
    <div className="sm-sub-head">
      <button
        type="button"
        className="sm-pop-ico-btn"
        aria-label="Quay lại"
        onClick={() => setSubView("main")}
      >
        <svg viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M7.5 2.5 4 6l3.5 3.5" />
        </svg>
      </button>
      <span className="sm-sub-title">{title}</span>
      {switchNode}
    </div>
  );

  // ---------------------------------------------------------------- Render Calendar Tab
  if (tab === "calendar") {
    return (
      <div className="sm-popover sm-quick-panel">
        <div className="sm-pop-head">
          <div className="sm-pop-seg" role="tablist">
            <button type="button" role="tab" aria-selected={false} className="sm-pop-tab" onClick={() => onTabChange("quick")}>
              Điều khiển
            </button>
            <button type="button" role="tab" aria-selected={true} className="sm-pop-tab active" onClick={() => onTabChange("calendar")}>
              Lịch
            </button>
          </div>
          <button type="button" className="sm-pop-ico-btn" title="Cài đặt giờ" aria-label="Cài đặt giờ" onClick={() => onLaunch("ms-settings:dateandtime")}>
            <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="8" cy="8" r="2.2" />
              <path d="M8 2.2v1.4M8 12.4v1.4M2.2 8h1.4M12.4 8h1.4M3.9 3.9l1 1M11.1 11.1l1 1M12.1 3.9l-1 1M4.9 11.1l-1 1" />
            </svg>
          </button>
        </div>

        <div className="sm-pop-body">
          <div className="sm-cal-head">
            <span className="sm-cal-title">{monthTitle}</span>
            <div className="sm-cal-nav">
              <button type="button" className="sm-pop-ico-btn" aria-label="Tháng trước" onClick={() => shiftMonth(-1)}>
                <svg viewBox="0 0 12 12" width="11" height="11" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M7.5 2.5 4 6l3.5 3.5" />
                </svg>
              </button>
              <button
                type="button"
                className="sm-cal-today-btn"
                onClick={() => {
                  setViewYear(nowDate.getFullYear());
                  setViewMonth(nowDate.getMonth());
                }}
              >
                Hôm nay
              </button>
              <button type="button" className="sm-pop-ico-btn" aria-label="Tháng sau" onClick={() => shiftMonth(1)}>
                <svg viewBox="0 0 12 12" width="11" height="11" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M4.5 2.5 8 6l-3.5 3.5" />
                </svg>
              </button>
            </div>
          </div>

          <div className="sm-cal-grid">
            {WEEKDAYS.map((d) => (
              <span key={d} className="sm-cal-dow">
                {d}
              </span>
            ))}
            {calendarCells.map((cell) => (
              <span key={cell.key} className={`sm-cal-cell ${cell.inMonth ? "" : "muted"} ${cell.isToday ? "today" : ""}`}>
                {cell.day}
              </span>
            ))}
          </div>

          <div className="sm-pop-foot">
            <span className="sm-foot-meta sm-cap">{fullDateTitle}</span>
            <button type="button" className="sm-foot-link" onClick={() => onLaunch("ms-settings:dateandtime")}>
              Giờ hệ thống
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------- Sub-View: Wi-Fi
  if (subView === "wifi") {
    return (
      <div className="sm-popover sm-quick-panel">
        {renderSubHead(
          "Wi-Fi",
          wifiAvailable ? (
            <SwitchControl
              on={Boolean(quick.wifiOn)}
              label="Bật hoặc tắt Wi-Fi"
              onToggle={() => {
                const next = !quick.wifiOn;
                onSetRadio("wifi", next);
                window.setTimeout(() => loadWifi(next), 420);
              }}
            />
          ) : undefined
        )}

        <div className="sm-sub-list">
          {!wifiActive ? (
            <div className="sm-sub-empty">Wi-Fi đang tắt</div>
          ) : wifiScan.blocked ? (
            <div className="sm-sub-empty">
              <div>Windows đang ẩn danh sách Wi-Fi</div>
              <div className="sm-sub-hint">Hãy bật quyền Vị trí cho ứng dụng máy tính</div>
              <button type="button" className="sm-foot-link" onClick={() => onLaunch("ms-settings:privacy-location")}>
                Mở cài đặt vị trí
              </button>
            </div>
          ) : wifiLoading && wifiScan.networks.length === 0 ? (
            <div className="sm-sub-empty">Đang quét mạng…</div>
          ) : wifiScan.networks.length === 0 ? (
            <div className="sm-sub-empty">Không tìm thấy mạng Wi-Fi</div>
          ) : (
            wifiScan.networks.map((net) => {
              const isAsking = pwTarget === net.ssid;
              const isBusy = wifiBusySsid === net.ssid;
              return (
                <div key={net.ssid} className="sm-wifi-item">
                  <button
                    type="button"
                    className={`sm-list-row ${net.connected ? "active" : ""}`}
                    disabled={isBusy}
                    onClick={() => {
                      if (net.connected) {
                        handleDisconnectWifi();
                      } else if (net.known || !net.secure) {
                        handleConnectWifi(net);
                      } else {
                        setPwTarget(isAsking ? null : net.ssid);
                        setPwInput("");
                        setWifiError(null);
                      }
                    }}
                  >
                    <span className="sm-list-ico">
                      <SignalIcon signal={net.signal} />
                    </span>
                    <span className="sm-list-meta">
                      <span className="sm-list-title">{net.ssid}</span>
                      <span className="sm-list-sub">
                        {isBusy
                          ? "Đang kết nối…"
                          : net.connected
                            ? "Đã kết nối · Nhấn để ngắt"
                            : net.known
                              ? "Đã lưu"
                              : net.secure
                                ? "Bảo mật"
                                : "Mạng mở"}
                      </span>
                    </span>
                    <span className="sm-list-right">
                      {net.connected ? (
                        <svg viewBox="0 0 14 14" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M2.8 7.4 5.6 10.2 11.2 4" />
                        </svg>
                      ) : net.secure ? (
                        <svg viewBox="0 0 14 14" width="12" height="12" fill="none" stroke="currentColor" strokeOpacity="0.6" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
                          <rect x="3" y="6.2" width="8" height="5.6" rx="1.2" />
                          <path d="M4.8 6.2V4.7a2.2 2.2 0 0 1 4.4 0v1.5" />
                        </svg>
                      ) : null}
                    </span>
                  </button>

                  {isAsking && (
                    <form
                      className="sm-wifi-pw"
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (pwInput.trim()) handleConnectWifi(net, pwInput);
                      }}
                    >
                      <input
                        type="password"
                        autoFocus
                        placeholder="Nhập mật khẩu Wi-Fi"
                        value={pwInput}
                        onChange={(e) => setPwInput(e.target.value)}
                      />
                      <button type="submit" disabled={!pwInput || isBusy}>
                        Kết nối
                      </button>
                    </form>
                  )}
                </div>
              );
            })
          )}
        </div>

        {wifiError && <div className="sm-sub-error">{wifiError}</div>}

        <div className="sm-sub-foot">
          {wifiActive && (
            <button type="button" className="sm-sub-foot-btn" disabled={wifiLoading} onClick={() => loadWifi(true)}>
              {wifiLoading ? "Đang quét…" : "Làm mới"}
            </button>
          )}
          <button type="button" className="sm-sub-foot-btn primary" onClick={() => onLaunch("ms-settings:network-wifi")}>
            Cài đặt Wi-Fi
          </button>
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------- Sub-View: Bluetooth
  if (subView === "bluetooth") {
    return (
      <div className="sm-popover sm-quick-panel">
        {renderSubHead(
          "Bluetooth",
          btAvailable ? (
            <SwitchControl
              on={Boolean(quick.bluetoothOn)}
              label="Bật hoặc tắt Bluetooth"
              onToggle={() => {
                onSetRadio("bluetooth", !quick.bluetoothOn);
                window.setTimeout(loadBluetooth, 450);
              }}
            />
          ) : undefined
        )}

        <div className="sm-sub-list">
          {!quick.bluetoothOn ? (
            <div className="sm-sub-empty">Bluetooth đang tắt</div>
          ) : btLoading ? (
            <div className="sm-sub-empty">Đang tải thiết bị…</div>
          ) : btDevices.length === 0 ? (
            <div className="sm-sub-empty">Chưa có thiết bị ghép đôi</div>
          ) : (
            btDevices.map((d) => (
              <button
                key={d.name}
                type="button"
                className={`sm-list-row ${d.connected ? "active" : ""}`}
                onClick={() => onLaunch("ms-settings:bluetooth")}
              >
                <span className="sm-list-ico">
                  <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M4.5 5 11.5 11 8 13.8V2.2L11.5 5 4.5 11" />
                  </svg>
                </span>
                <span className="sm-list-meta">
                  <span className="sm-list-title">{d.name}</span>
                  <span className="sm-list-sub">{d.connected ? "Đã kết nối" : "Đã ghép đôi"}</span>
                </span>
              </button>
            ))
          )}
        </div>

        <div className="sm-sub-foot">
          {quick.bluetoothOn && (
            <button type="button" className="sm-sub-foot-btn" disabled={btLoading} onClick={loadBluetooth}>
              Làm mới
            </button>
          )}
          <button type="button" className="sm-sub-foot-btn primary" onClick={() => onLaunch("ms-settings:bluetooth")}>
            Cài đặt Bluetooth
          </button>
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------- Sub-View: Sound Output Devices
  if (subView === "sound") {
    return (
      <div className="sm-popover sm-quick-panel">
        {renderSubHead("Âm thanh")}

        <div className="sm-sub-list">
          {audioLoading ? (
            <div className="sm-sub-empty">Đang tải thiết bị đầu ra…</div>
          ) : audioDevices.length === 0 ? (
            <div className="sm-sub-empty">Không có thiết bị âm thanh</div>
          ) : (
            audioDevices.map((d) => (
              <button
                key={d.id}
                type="button"
                className={`sm-list-row ${d.active ? "active" : ""}`}
                onClick={() => handleSelectAudioDevice(d.id)}
              >
                <span className="sm-list-ico">
                  <AudioGlyph headphones={d.headphones} />
                </span>
                <span className="sm-list-meta">
                  <span className="sm-list-title">{d.name}</span>
                  <span className="sm-list-sub">{d.active ? "Đang dùng" : d.headphones ? "Tai nghe" : "Loa"}</span>
                </span>
                {d.active && (
                  <span className="sm-list-right">
                    <svg viewBox="0 0 14 14" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M2.8 7.4 5.6 10.2 11.2 4" />
                    </svg>
                  </span>
                )}
              </button>
            ))
          )}
        </div>

        <div className="sm-sub-foot">
          <button type="button" className="sm-sub-foot-btn" onClick={() => onSetMute(!quick.muted)}>
            {quick.muted ? "Bật tiếng" : "Tắt tiếng"}
          </button>
          <button type="button" className="sm-sub-foot-btn primary" onClick={() => onLaunch("ms-settings:sound")}>
            Cài đặt âm thanh
          </button>
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------- Sub-View: Power
  if (subView === "power") {
    return (
      <div className="sm-popover sm-quick-panel">
        {renderSubHead("Nguồn & Pin")}

        {quick.batteryPercent !== null && (
          <div className="sm-power-batt">
            <span className="sm-power-pct">{quick.batteryPercent}%</span>
            <span className="sm-list-sub">{formatBatteryMeta(quick)}</span>
          </div>
        )}

        <div className="sm-sub-label">Chế độ hiệu năng</div>
        <div className="sm-mode-seg">
          {(["efficiency", "balanced", "performance"] as const).map((m) => (
            <button
              key={m}
              type="button"
              className={`sm-mode-btn ${quick.powerMode === m ? "active" : ""}`}
              onClick={() => {
                onSetPowerMode(m);
                setPowerDetails((prev) => ({ ...prev, mode: m }));
              }}
            >
              {powerLabel(m)}
            </button>
          ))}
        </div>

        {powerDetails.plans.length > 0 && (
          <>
            <div className="sm-sub-label">Gói nguồn Windows</div>
            <div className="sm-sub-list compact">
              {powerLoading && powerDetails.plans.length === 0 ? (
                <div className="sm-sub-empty">Đang tải…</div>
              ) : (
                powerDetails.plans.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className={`sm-list-row ${p.active ? "active" : ""}`}
                    onClick={() => handleSelectPowerPlan(p.id)}
                  >
                    <span className="sm-list-title">{p.name}</span>
                    {p.active && (
                      <span className="sm-list-right">
                        <svg viewBox="0 0 14 14" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M2.8 7.4 5.6 10.2 11.2 4" />
                        </svg>
                      </span>
                    )}
                  </button>
                ))
              )}
            </div>
          </>
        )}

        <div className="sm-sub-foot">
          <button type="button" className="sm-sub-foot-btn primary" onClick={() => onLaunch("ms-settings:powersleep")}>
            Cài đặt nguồn
          </button>
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------- Main Control Center
  return (
    <div className="sm-popover sm-quick-panel">
      <div className="sm-pop-head">
        <div className="sm-pop-seg" role="tablist">
          <button type="button" role="tab" aria-selected={true} className="sm-pop-tab active" onClick={() => onTabChange("quick")}>
            Điều khiển
          </button>
          <button type="button" role="tab" aria-selected={false} className="sm-pop-tab" onClick={() => onTabChange("calendar")}>
            Lịch
          </button>
        </div>
        <button
          type="button"
          className="sm-foot-link"
          onClick={() => onShortcut("action_center")}
          title="Mở Quick Settings gốc của Windows (Win+A)"
        >
          Win+A
        </button>
      </div>

      {/* 2x2 Wide Pill Cards */}
      <div className="sm-wide-grid">
        {/* Wi-Fi */}
        <div className={`sm-wide-card ${wifiActive ? "on" : ""}`}>
          <button
            type="button"
            className="sm-wide-ico"
            disabled={!wifiAvailable}
            title={wifiAvailable ? "Bật hoặc tắt Wi-Fi" : "Mạng có dây"}
            onClick={(e) => {
              e.stopPropagation();
              if (wifiAvailable) onSetRadio("wifi", !quick.wifiOn);
            }}
          >
            <SignalIcon signal={wifiActive ? 85 : 0} />
          </button>
          <button type="button" className="sm-wide-body" onClick={() => openSubView("wifi")}>
            <span className="sm-wide-meta">
              <span className="sm-wide-title">Wi-Fi</span>
              <span className="sm-wide-sub">{wifiSub}</span>
            </span>
            <svg className="sm-wide-chev" viewBox="0 0 12 12" width="11" height="11" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4.5 2.5 8 6l-3.5 3.5" />
            </svg>
          </button>
        </div>

        {/* Bluetooth */}
        <div className={`sm-wide-card ${quick.bluetoothOn ? "on" : ""}`}>
          <button
            type="button"
            className="sm-wide-ico"
            disabled={!btAvailable}
            title="Bật hoặc tắt Bluetooth"
            onClick={(e) => {
              e.stopPropagation();
              if (btAvailable) onSetRadio("bluetooth", !quick.bluetoothOn);
            }}
          >
            <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4.5 5 11.5 11 8 13.8V2.2L11.5 5 4.5 11" />
            </svg>
          </button>
          <button type="button" className="sm-wide-body" onClick={() => openSubView("bluetooth")}>
            <span className="sm-wide-meta">
              <span className="sm-wide-title">Bluetooth</span>
              <span className="sm-wide-sub">{btSub}</span>
            </span>
            <svg className="sm-wide-chev" viewBox="0 0 12 12" width="11" height="11" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4.5 2.5 8 6l-3.5 3.5" />
            </svg>
          </button>
        </div>

        {/* Sound */}
        <div className={`sm-wide-card ${!quick.muted && quick.hasAudio ? "on" : ""}`}>
          <button
            type="button"
            className="sm-wide-ico"
            title={quick.muted ? "Bật tiếng" : "Tắt tiếng"}
            onClick={(e) => {
              e.stopPropagation();
              onSetMute(!quick.muted);
            }}
          >
            <AudioGlyph headphones={quick.audioHeadphones} />
          </button>
          <button type="button" className="sm-wide-body" onClick={() => openSubView("sound")}>
            <span className="sm-wide-meta">
              <span className="sm-wide-title">Âm thanh</span>
              <span className="sm-wide-sub">{soundSub}</span>
            </span>
            <svg className="sm-wide-chev" viewBox="0 0 12 12" width="11" height="11" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4.5 2.5 8 6l-3.5 3.5" />
            </svg>
          </button>
        </div>

        {/* Power */}
        <div className={`sm-wide-card ${quick.powerMode !== "balanced" ? "on" : ""}`}>
          <button
            type="button"
            className="sm-wide-ico"
            title="Chế độ nguồn"
            onClick={() => openSubView("power")}
          >
            <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 1.8 3.6 9H8l-1 5.2L12.4 7H8z" />
            </svg>
          </button>
          <button type="button" className="sm-wide-body" onClick={() => openSubView("power")}>
            <span className="sm-wide-meta">
              <span className="sm-wide-title">Nguồn</span>
              <span className="sm-wide-sub">{powerLabel(quick.powerMode)}</span>
            </span>
            <svg className="sm-wide-chev" viewBox="0 0 12 12" width="11" height="11" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4.5 2.5 8 6l-3.5 3.5" />
            </svg>
          </button>
        </div>
      </div>

      {/* Thick Pill Fill Sliders */}
      <div className="sm-fill-sliders">
        {quick.brightness !== null && (
          <div className="sm-fill-slider">
            <div className="sm-fill-bar" style={{ width: `${Math.max(8, displayBri)}%` }} />
            <span className={`sm-fill-ico ${displayBri > 12 ? "on-accent" : ""}`}>
              <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
                <circle cx="8" cy="8" r="2.6" />
                <path d="M8 2.2v1.3M8 12.5v1.3M2.2 8h1.3M12.5 8h1.3M3.9 3.9l.9.9M11.2 11.2l.9.9M12.1 3.9l-.9.9M4.8 11.2l-.9.9" />
              </svg>
            </span>
            <input
              type="range"
              min={0}
              max={100}
              value={displayBri}
              aria-label="Độ sáng màn hình"
              className="sm-fill-input"
              onChange={(e) => handleBrightnessInput(Number(e.target.value))}
              onPointerUp={(e) => commitBrightness(Number((e.target as HTMLInputElement).value))}
              onKeyUp={(e) => commitBrightness(Number((e.target as HTMLInputElement).value))}
            />
            <span className="sm-fill-val">{displayBri}%</span>
          </div>
        )}

        <div className="sm-fill-slider">
          <div className="sm-fill-bar" style={{ width: `${displayVol === 0 ? 0 : Math.max(8, displayVol)}%` }} />
          <button
            type="button"
            className={`sm-fill-ico btn ${displayVol > 12 ? "on-accent" : ""}`}
            aria-label={quick.muted ? "Bật tiếng" : "Tắt tiếng"}
            onClick={() => onSetMute(!quick.muted)}
          >
            {quick.muted || displayVol === 0 ? (
              <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 6.2h2.6L9 3.2v9.6L5.6 9.8H3z" />
                <path d="M11 6l3 4M14 6l-3 4" />
              </svg>
            ) : (
              <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 6.2h2.6L9 3.2v9.6L5.6 9.8H3z" />
                <path d="M11.3 5.8a3.2 3.2 0 0 1 0 4.4" />
              </svg>
            )}
          </button>
          <input
            type="range"
            min={0}
            max={100}
            value={displayVol}
            disabled={!quick.hasAudio}
            aria-label="Âm lượng"
            className="sm-fill-input"
            onChange={(e) => handleVolumeInput(Number(e.target.value))}
            onPointerUp={(e) => commitVolume(Number((e.target as HTMLInputElement).value))}
            onKeyUp={(e) => commitVolume(Number((e.target as HTMLInputElement).value))}
          />
          <span className="sm-fill-val">{displayVol}%</span>
        </div>
      </div>

      {/* 2x4 Quick Action Square Tiles */}
      <div className="sm-sq-grid">
        <button type="button" className="sm-sq-tile" onClick={() => onShortcut("notifications")}>
          <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4.2 10.6V7a3.8 3.8 0 0 1 7.6 0v3.6l1.2 1.4H3z" />
            <path d="M6.8 13.2a1.3 1.3 0 0 0 2.4 0" />
          </svg>
          <span>Thông báo</span>
        </button>

        <button type="button" className={`sm-sq-tile ${todayCount > 0 ? "" : ""}`} onClick={onBumpToday}>
          <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="8" cy="8" r="5" />
            <circle cx="8" cy="8" r="2" />
            <circle cx="8" cy="8" r="0.6" fill="currentColor" />
          </svg>
          <span>Tập trung</span>
        </button>

        <button type="button" className={`sm-sq-tile ${!isLight ? "on" : ""}`} onClick={onToggleTheme}>
          {isLight ? (
            <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
              <circle cx="8" cy="8" r="2.8" />
              <path d="M8 2v1.4M8 12.6V14M2 8h1.4M12.6 8H14M3.8 3.8l1 1M11.2 11.2l1 1M12.2 3.8l-1 1M4.8 11.2l-1 1" />
            </svg>
          ) : (
            <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12.8 9.8A5.2 5.2 0 1 1 6.2 3.2a4.2 4.2 0 0 0 6.6 6.6Z" />
            </svg>
          )}
          <span>{isLight ? "Sáng" : "Tối"}</span>
        </button>

        <button type="button" className="sm-sq-tile" onClick={() => onLaunch("ms-screenclip:")}>
          <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 5.5V3.8A1 1 0 0 1 4 2.8h1.7M10.3 2.8H12a1 1 0 0 1 1 1v1.7M13 10.5v1.7a1 1 0 0 1-1 1h-1.7M5.7 13.2H4a1 1 0 0 1-1-1v-1.7" />
            <circle cx="8" cy="8" r="1.8" />
          </svg>
          <span>Chụp ảnh</span>
        </button>

        <button type="button" className="sm-sq-tile" onClick={() => onShortcut("desktop")}>
          <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <rect x="2" y="3" width="12" height="8.5" rx="1.5" />
            <path d="M6 13.5h4" />
          </svg>
          <span>Desktop</span>
        </button>

        <button type="button" className="sm-sq-tile" onClick={() => onLaunch("ms-settings:nightlight")}>
          <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="8" cy="8" r="2.4" />
            <path d="M8 2.2v1.2M8 12.6v1.2M2.2 8h1.2M12.6 8h1.2M3.9 3.9l.8.8M11.3 11.3l.8.8" />
          </svg>
          <span>Đêm</span>
        </button>

        <button type="button" className="sm-sq-tile" onClick={() => onLaunch("ms-settings-connectabledevices:devicediscovery")}>
          <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <rect x="2" y="3.2" width="12" height="8.2" rx="1.5" />
            <path d="M5 13h6" />
          </svg>
          <span>Chiếu màn</span>
        </button>

        <button type="button" className="sm-sq-tile" onClick={() => onLaunch("ms-settings:easeofaccess")}>
          <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="8" cy="3.6" r="1.2" />
            <path d="M3.2 6.2h9.6M8 6.4v3.4M8 9.8l-2 3.4M8 9.8l2 3.4" />
          </svg>
          <span>Trợ năng</span>
        </button>
      </div>

      {/* Inline Power Confirmation Strip */}
      {showPowerStrip && (
        <div className="sm-power-strip">
          <button type="button" onClick={() => handlePowerAction("sleep")}>Ngủ</button>
          <button type="button" onClick={() => handlePowerAction("restart")}>Khởi động lại</button>
          <button type="button" className="danger" onClick={() => handlePowerAction("shutdown")}>Tắt máy</button>
        </div>
      )}

      {/* Footer: Battery + Lock / Settings / Power */}
      <div className="sm-pop-foot">
        <span className="sm-foot-meta">
          <svg viewBox="0 0 18 12" width="15" height="10" fill="none" stroke="currentColor" strokeWidth="1.3">
            <rect x="1" y="1.5" width="13" height="9" rx="1.8" />
            <path d="M15.8 4.2v3.6" strokeLinecap="round" />
            <rect
              x="2.8"
              y="3.3"
              width={Math.max(1.2, ((quick.batteryPercent ?? 100) / 100) * 9.4)}
              height="5.4"
              rx="0.8"
              fill="currentColor"
              stroke="none"
            />
          </svg>
          <span>{formatBatteryMeta(quick)}</span>
        </span>

        <div className="sm-foot-icons">
          <button type="button" className="sm-pop-ico-btn" title="Khóa máy" aria-label="Khóa máy" onClick={() => onShortcut("lock")}>
            <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3.5" y="7" width="9" height="6.5" rx="1.5" />
              <path d="M5.5 7V5.2a2.5 2.5 0 0 1 5 0V7" />
            </svg>
          </button>
          <button type="button" className="sm-pop-ico-btn" title="Cài đặt Windows" aria-label="Cài đặt Windows" onClick={() => onLaunch("ms-settings:")}>
            <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="8" cy="8" r="2.2" />
              <path d="M8 2.2v1.4M8 12.4v1.4M2.2 8h1.4M12.4 8h1.4M3.9 3.9l1 1M11.1 11.1l1 1M12.1 3.9l-1 1M4.9 11.1l-1 1" />
            </svg>
          </button>
          <button
            type="button"
            className={`sm-pop-ico-btn ${showPowerStrip ? "active" : ""}`}
            title="Nguồn (Ngủ / Khởi động lại / Tắt máy)"
            aria-label="Tùy chọn nguồn"
            onClick={() => setShowPowerStrip((v) => !v)}
          >
            <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
              <path d="M8 2.5v4.8" />
              <path d="M4.6 4.6a5 5 0 1 0 6.8 0" />
            </svg>
          </button>
        </div>
      </div>
    </div>
  );
}
