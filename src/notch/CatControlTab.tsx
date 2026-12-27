import { useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { emit } from "@tauri-apps/api/event";
import {
  CHIBI_DOGS,
  CUSTOM_DOG_META,
  LUNA_CATS,
  isDogBreed,
  type CatColor,
  type CatMode,
  type Settings,
} from "../types";
import { CUSTOM_SPRITE_STORAGE_KEY, sliceUploaded2x2Sheet } from "../cat/dogSpriteRenderer";

interface CatControlTabProps {
  settings: Settings;
}

const MODES: { key: CatMode; label: string }[] = [
  { key: "follow", label: "Đi theo" },
  { key: "roam", label: "Đi dạo" },
  { key: "sleep", label: "Ngủ" },
];

const SIZES = [0.75, 1.0, 1.25, 1.5];
const DOG_MODE_KEY = "wnc_dog_render_mode";

export function CatControlTab({ settings }: CatControlTabProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [importing, setImporting] = useState(false);
  const [dogMode, setDogMode] = useState<"3d" | "2d">(() => {
    try {
      return localStorage.getItem(DOG_MODE_KEY) === "2d" ? "2d" : "3d";
    } catch {
      return "3d";
    }
  });

  const toggleDogMode = (next: "3d" | "2d") => {
    setDogMode(next);
    try {
      localStorage.setItem(DOG_MODE_KEY, next);
    } catch {
      // ignore storage errors
    }
    emit("dog-render-mode-changed", next).catch(() => {});
  };

  const call = (cmd: string, args?: Record<string, unknown>) => {
    invoke(cmd, args).catch((e) => console.error(cmd, e));
  };

  const handleUpload2x2 = async (file: File) => {
    setImporting(true);
    try {
      const sliced = await sliceUploaded2x2Sheet(file);
      localStorage.setItem(CUSTOM_SPRITE_STORAGE_KEY, JSON.stringify(sliced));
      await emit("custom-sprites-updated", null);
      call("set_cat_color", { color: "custom_dog" });
    } catch (err) {
      console.error("Upload 2x2 failed:", err);
    } finally {
      setImporting(false);
    }
  };

  const isDog = isDogBreed(settings.catColor);
  const hasCustom = (() => {
    try {
      return Boolean(localStorage.getItem(CUSTOM_SPRITE_STORAGE_KEY));
    } catch {
      return false;
    }
  })();

  return (
    <div className="nn-cat-tab">
      <div className="nn-cat-top">
        <button
          type="button"
          className={`nn-switch-chip ${settings.catEnabled ? "on" : ""}`}
          onClick={() => call("set_cat_enabled", { enabled: !settings.catEnabled })}
        >
          <span className="nn-dot" />
          {settings.catEnabled ? "Đang hiện" : "Đang ẩn"}
        </button>

        <div className="nn-seg">
          {MODES.map((m) => (
            <button
              key={m.key}
              type="button"
              className={`nn-seg-btn ${settings.catMode === m.key ? "active" : ""}`}
              onClick={() => call("set_cat_mode", { mode: m.key })}
            >
              {m.label}
            </button>
          ))}
        </div>

        <div className="nn-seg">
          {SIZES.map((s) => (
            <button
              key={s}
              type="button"
              className={`nn-seg-btn compact ${Math.abs((settings.catScale || 1) - s) < 0.06 ? "active" : ""}`}
              onClick={() => call("set_cat_scale", { scale: s })}
            >
              {Math.round(s * 100)}%
            </button>
          ))}
        </div>
      </div>

      {/* All Cat Cursor reactions testable in 1 click */}
      <div className="nn-actions-row">
        <button type="button" className="nn-pill sm accent-primary" onClick={() => call("cat_action", { action: "wave" })}>
          Vẫy / Tap
        </button>
        <button type="button" className="nn-pill sm" onClick={() => call("cat_action", { action: "both" })}>
          Nhảy (Giữa)
        </button>
        <button type="button" className="nn-pill sm" onClick={() => call("cat_action", { action: "meow" })}>
          {isDog ? "Woof!" : "Meow!"}
        </button>
        <button type="button" className="nn-pill sm" onClick={() => call("cat_action", { action: "roll" })}>
          Cuộn
        </button>
        <button type="button" className="nn-pill sm" onClick={() => call("cat_action", { action: "purr" })}>
          Lắc nhẹ
        </button>
        <button type="button" className="nn-pill sm" onClick={() => call("cat_action", { action: "dizzy" })}>
          Ngã quay
        </button>
        <button type="button" className="nn-pill sm" onClick={() => call("cat_action", { action: "loading" })}>
          Loading
        </button>
        {isDog && settings.catColor !== "puppy3d" && settings.catColor !== "custom_dog" && (
          <div className="nn-seg" title="Chuyển kiểu hiển thị cún: 3D đầy đủ chuyển động hoặc 2D sticker">
            <button
              type="button"
              className={`nn-seg-btn compact ${dogMode === "3d" ? "active" : ""}`}
              onClick={() => toggleDogMode("3d")}
            >
              3D
            </button>
            <button
              type="button"
              className={`nn-seg-btn compact ${dogMode === "2d" ? "active" : ""}`}
              onClick={() => toggleDogMode("2d")}
            >
              2D
            </button>
          </div>
        )}
      </div>

      <div className="nn-breeds-wrap">
        <div className="nn-breed-row">
          {LUNA_CATS.map((b) => (
            <button
              key={b.key}
              type="button"
              className={`nn-swatch-btn ${settings.catColor === b.key ? "active" : ""}`}
              onClick={() => call("set_cat_color", { color: b.key as CatColor })}
              title={b.label}
            >
              <span className="nn-swatch sticker" style={{ background: b.swatch }} />
              <span>{b.shortLabel}</span>
            </button>
          ))}
        </div>
        <div className="nn-breed-row">
          {CHIBI_DOGS.map((b) => (
            <button
              key={b.key}
              type="button"
              className={`nn-swatch-btn ${settings.catColor === b.key ? "active" : ""}`}
              onClick={() => call("set_cat_color", { color: b.key as CatColor })}
              title={b.label}
            >
              <span className="nn-swatch" style={{ background: b.swatch }} />
              <span>{b.shortLabel}</span>
            </button>
          ))}
          {hasCustom && (
            <button
              type="button"
              className={`nn-swatch-btn ${settings.catColor === "custom_dog" ? "active" : ""}`}
              onClick={() => call("set_cat_color", { color: "custom_dog" })}
              title={CUSTOM_DOG_META.label}
            >
              <span className="nn-swatch" style={{ background: CUSTOM_DOG_META.swatch }} />
              <span>{CUSTOM_DOG_META.shortLabel}</span>
            </button>
          )}
          <button
            type="button"
            className="nn-swatch-btn"
            disabled={importing}
            title="Tải ảnh sprite 2×2 (Trái-Trên: Ngồi, Phải-Trên: Nằm, Trái-Dưới: Đi, Phải-Dưới: Vẫy)"
            onClick={() => fileRef.current?.click()}
          >
            <span className="nn-swatch" style={{ background: "rgba(124,114,242,0.22)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "11px" }}>
              +
            </span>
            <span>{importing ? "Đang cắt…" : "Ảnh 2×2"}</span>
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            style={{ display: "none" }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleUpload2x2(f);
              e.target.value = "";
            }}
          />
          <button
            type="button"
            className="nn-swatch-btn"
            title="Ném cuộn len"
            onClick={() => call("toss_yarn")}
          >
            <span className="nn-swatch" style={{ background: "radial-gradient(circle at 35% 35%,#F7D977,#C9962B)" }} />
            <span>Ném len</span>
          </button>
        </div>
      </div>
    </div>
  );
}
