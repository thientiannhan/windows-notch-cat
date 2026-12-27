import { useState, type DragEvent } from "react";
import type { ShelfItem } from "../types";

interface DropShelfWidgetProps {
  items: ShelfItem[];
  externalDragging: boolean;
  onAddItems: (newItems: ShelfItem[]) => void;
  onRemoveItem: (id: string) => void;
  onClearAll: () => void;
}

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function DropShelfWidget({
  items,
  externalDragging,
  onAddItems,
  onRemoveItem,
  onClearAll,
}: DropShelfWidgetProps) {
  const [isDragOver, setIsDragOver] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isDragOver) setIsDragOver(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setIsDragOver(false);
  };

  const handleDrop = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);

    const added: ShelfItem[] = [];
    const dt = e.dataTransfer;
    if (!dt) return;

    // 1. Handle OS / browser dropped files
    if (dt.files && dt.files.length > 0) {
      for (const file of Array.from(dt.files)) {
        let previewText: string | undefined;
        if (
          file.size <= 64 * 1024 &&
          (file.type.startsWith("text/") ||
            /\.(txt|md|json|csv|log|ts|tsx|js|rs)$/i.test(file.name))
        ) {
          try {
            previewText = await file.text();
          } catch {
            // Ignore unreadable preview
          }
        }

        added.push({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          kind: "file",
          label: file.name,
          fileSize: file.size,
          mimeType: file.type || "application/octet-stream",
          objectUrl: URL.createObjectURL(file),
          textContent: previewText,
          createdAt: Date.now(),
        });
      }
    }

    // 2. Handle dropped plain text / URLs
    const plain = dt.getData("text/plain")?.trim();
    if (plain && added.length === 0) {
      added.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        kind: "text",
        label: plain.length > 42 ? `${plain.slice(0, 42)}…` : plain,
        textContent: plain,
        createdAt: Date.now(),
      });
    }

    if (added.length > 0) {
      onAddItems(added);
    }
  };

  const handlePasteClipboard = async () => {
    try {
      const text = (await navigator.clipboard.readText())?.trim();
      if (!text) return;
      onAddItems([
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          kind: "text",
          label: text.length > 42 ? `${text.slice(0, 42)}…` : text,
          textContent: text,
          createdAt: Date.now(),
        },
      ]);
    } catch {
      // Clipboard permission may be denied if not focused
    }
  };

  const handleCopyItem = async (item: ShelfItem) => {
    const content = item.textContent ?? item.label;
    try {
      await navigator.clipboard.writeText(content);
      setCopiedId(item.id);
      window.setTimeout(() => {
        setCopiedId((cur) => (cur === item.id ? null : cur));
      }, 1200);
    } catch {
      // Ignore copy failure
    }
  };

  const highlight = isDragOver || externalDragging;

  return (
    <div
      className={`widget-card shelf-widget ${highlight ? "drag-active" : ""}`}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <div className="shelf-header">
        <span className="shelf-title">
          Giữ tạm {items.length > 0 ? `(${items.length})` : ""}
        </span>
        <div className="shelf-actions">
          <button
            type="button"
            className="glass-btn tiny-btn"
            onClick={handlePasteClipboard}
            title="Dán từ clipboard"
          >
            Dán
          </button>
          {items.length > 0 && (
            <button
              type="button"
              className="glass-btn tiny-btn danger-btn"
              onClick={onClearAll}
              title="Xóa tất cả"
            >
              Xóa
            </button>
          )}
        </div>
      </div>

      {items.length === 0 ? (
        <div className="shelf-empty">
          <span>{highlight ? "Thả file hoặc text tại đây" : "Kéo-thả file hoặc text tạm"}</span>
        </div>
      ) : (
        <div className="shelf-list">
          {items.map((item) => (
            <div key={item.id} className="shelf-item">
              <div
                className="shelf-item-info"
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData(
                    "text/plain",
                    item.textContent ?? item.label
                  );
                }}
              >
                <span className="shelf-badge">
                  {item.kind === "file" ? "FILE" : "TXT"}
                </span>
                <span className="shelf-item-label" title={item.textContent ?? item.label}>
                  {item.label}
                </span>
                {item.kind === "file" && (
                  <span className="shelf-item-size">{formatBytes(item.fileSize)}</span>
                )}
              </div>
              <div className="shelf-item-btns">
                <button
                  type="button"
                  className="mini-action"
                  onClick={() => handleCopyItem(item)}
                  title="Sao chép"
                >
                  {copiedId === item.id ? "✓" : "⧉"}
                </button>
                {item.kind === "file" && item.objectUrl && (
                  <a
                    className="mini-action"
                    href={item.objectUrl}
                    download={item.label}
                    title="Tải xuống"
                  >
                    ↓
                  </a>
                )}
                <button
                  type="button"
                  className="mini-action"
                  onClick={() => onRemoveItem(item.id)}
                  title="Gỡ mục này"
                >
                  ×
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
