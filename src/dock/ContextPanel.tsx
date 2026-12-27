import { useState } from "react";
import type { MediaInfo } from "../types";

interface ContextPanelProps {
  media: MediaInfo;
  clipHistory: string[];
  onMediaAction: (action: "prev" | "play_pause" | "next") => void;
  onCopy: (text: string) => void;
  onClearHistory: () => void;
}

export function ContextPanel({
  media,
  clipHistory,
  onMediaAction,
  onCopy,
  onClearHistory,
}: ContextPanelProps) {
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);

  const handleCopyItem = (txt: string, idx: number) => {
    onCopy(txt);
    setCopiedIdx(idx);
    window.setTimeout(() => setCopiedIdx((cur) => (cur === idx ? null : cur)), 1000);
  };

  return (
    <div className="sm-popover sm-ctx-panel">
      <div className="sm-ctx-section">
        <div className="sm-ctx-head">
          <span>Đang phát</span>
          {media.hasSession && (
            <span className="sm-ctx-badge">{media.isPlaying ? "Phát" : "Tạm dừng"}</span>
          )}
        </div>
        <div className="sm-ctx-media">
          <div className="sm-ctx-meta">
            <div className="sm-ctx-song">
              {media.title ? media.title : "Không có media đang phát"}
            </div>
            {media.artist && <div className="sm-ctx-artist">{media.artist}</div>}
          </div>
          <div className="sm-ctx-controls">
            <button
              type="button"
              className="sm-pop-ico-btn"
              aria-label="Bài trước"
              onClick={() => onMediaAction("prev")}
            >
              <svg viewBox="0 0 16 16" width="13" height="13" fill="currentColor">
                <path d="M4 3.5h1.5v9H4zM12 3.8 6.5 8 12 12.2z" />
              </svg>
            </button>
            <button
              type="button"
              className="sm-pop-ico-btn primary"
              aria-label={media.isPlaying ? "Tạm dừng" : "Phát"}
              onClick={() => onMediaAction("play_pause")}
            >
              {media.isPlaying ? (
                <svg viewBox="0 0 16 16" width="13" height="13" fill="currentColor">
                  <rect x="4.2" y="3.5" width="2.6" height="9" rx="0.7" />
                  <rect x="9.2" y="3.5" width="2.6" height="9" rx="0.7" />
                </svg>
              ) : (
                <svg viewBox="0 0 16 16" width="13" height="13" fill="currentColor">
                  <path d="M5 3.3 12.6 8 5 12.7z" />
                </svg>
              )}
            </button>
            <button
              type="button"
              className="sm-pop-ico-btn"
              aria-label="Bài tiếp"
              onClick={() => onMediaAction("next")}
            >
              <svg viewBox="0 0 16 16" width="13" height="13" fill="currentColor">
                <path d="M10.5 3.5H12v9h-1.5zM4 3.8 9.5 8 4 12.2z" />
              </svg>
            </button>
          </div>
        </div>
      </div>

      <div className="sm-ctx-divider" />

      <div className="sm-ctx-section">
        <div className="sm-ctx-head">
          <span>Clipboard gần đây</span>
          {clipHistory.length > 0 && (
            <button type="button" className="sm-foot-link" onClick={onClearHistory}>
              Xóa
            </button>
          )}
        </div>

        {clipHistory.length === 0 ? (
          <div className="sm-ctx-empty">Chưa có nội dung được sao chép</div>
        ) : (
          <div className="sm-clip-list">
            {clipHistory.slice(0, 6).map((item, idx) => (
              <button
                key={`${idx}-${item.slice(0, 12)}`}
                type="button"
                className="sm-clip-row"
                onClick={() => handleCopyItem(item, idx)}
                title={item}
              >
                <span className="sm-clip-txt">{item.replace(/\s+/g, " ")}</span>
                <span className="sm-clip-state">
                  {copiedIdx === idx ? "Đã chép" : "Chép"}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
