import { invoke } from "@tauri-apps/api/core";
import type { MediaInfo } from "../types";

interface MediaWidgetProps {
  media: MediaInfo;
  cpuPercent: number;
  ramPercent: number;
  ramUsedGb: number;
  ramTotalGb: number;
  cpuHistory: number[];
}

function metricColor(pct: number): string {
  if (pct >= 85) return "#E5484D";
  if (pct >= 68) return "#E5A00D";
  return "#7C72F2";
}

function Sparkline({ data }: { data: number[] }) {
  const pts = data.length >= 2 ? data : [0, 0];
  const w = 64;
  const h = 16;
  const d = pts
    .map((v, i) => {
      const x = (i / Math.max(1, pts.length - 1)) * w;
      const y = h - 2 - (Math.min(100, Math.max(0, v)) / 100) * (h - 4);
      return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
      <path d={d} fill="none" stroke="currentColor" strokeOpacity="0.65" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function MediaWidget({
  media,
  cpuPercent,
  ramPercent,
  ramUsedGb,
  ramTotalGb,
  cpuHistory,
}: MediaWidgetProps) {
  const sendAction = (action: "prev" | "play_pause" | "next") => {
    invoke("media_action", { action }).catch((err) => {
      console.error("Media control error:", err);
    });
  };

  const title = media.hasSession && media.title ? media.title : "Chưa có media";
  const artist =
    media.hasSession && media.artist
      ? media.artist
      : media.hasSession
        ? "Đang sẵn sàng"
        : "Nhấn Phát để điều khiển";

  const cpu = Math.round(cpuPercent);
  const ram = Math.round(ramPercent);

  return (
    <div className="nn-music-layout">
      <div className="nn-music-main">
        <div className="nn-music-top">
          <div className={`nn-art ${media.isPlaying ? "playing" : "paused"}`}>
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeOpacity={media.isPlaying ? 0.92 : 0.45} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 18V5l12-2v13" />
              <circle cx="6" cy="18" r="3" />
              <circle cx="18" cy="16" r="3" />
            </svg>
          </div>
          <div className="nn-m-meta">
            <div className="nn-m-title" title={title}>{title}</div>
            <div className="nn-m-artist" title={artist}>{artist}</div>
          </div>
        </div>

        <div className="nn-m-controls">
          <button
            type="button"
            className="nn-pill sq"
            onClick={() => sendAction("prev")}
            title="Bài trước"
            aria-label="Bài trước"
          >
            <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor">
              <path d="M6 5h2v14H6V5zm3.5 7 9.5 7V5l-9.5 7z" />
            </svg>
          </button>

          <button
            type="button"
            className="nn-pill play-pill"
            onClick={() => sendAction("play_pause")}
            title={media.isPlaying ? "Tạm dừng" : "Phát"}
            aria-label={media.isPlaying ? "Tạm dừng" : "Phát"}
          >
            {media.isPlaying ? (
              <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor">
                <path d="M6 5h4v14H6V5zm8 0h4v14h-4V5z" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor">
                <path d="M8 5v14l11-7L8 5z" />
              </svg>
            )}
          </button>

          <button
            type="button"
            className="nn-pill sq"
            onClick={() => sendAction("next")}
            title="Bài tiếp"
            aria-label="Bài tiếp"
          >
            <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor">
              <path d="M16 5h2v14h-2V5zM5 5l9.5 7L5 19V5z" />
            </svg>
          </button>
        </div>
      </div>

      <div className="nn-sys-card">
        <div className="nn-sys-hdr">
          <span>Hệ thống</span>
          <Sparkline data={cpuHistory} />
        </div>

        <div className="nn-bar-row">
          <span className="lbl">CPU</span>
          <div className="track">
            <div className="fill" style={{ width: `${Math.max(3, cpu)}%`, background: metricColor(cpu) }} />
          </div>
          <span className="val">{cpu}%</span>
        </div>

        <div className="nn-bar-row">
          <span className="lbl">RAM</span>
          <div className="track">
            <div className="fill" style={{ width: `${Math.max(3, ram)}%`, background: metricColor(ram) }} />
          </div>
          <span className="val">{ram}%</span>
        </div>

        <div className="nn-sys-sub">
          {ramTotalGb > 0 ? `${ramUsedGb.toFixed(1)} / ${ramTotalGb.toFixed(0)} GB` : "Đang đo"}
        </div>
      </div>
    </div>
  );
}
