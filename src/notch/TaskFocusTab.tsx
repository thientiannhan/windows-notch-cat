import { useState } from "react";
import { createTask, formatDueDateShort, getTagMeta, todayKey } from "../tasks";
import { TASK_TAGS, type TaskItem, type TaskTag } from "../types";

interface TaskFocusTabProps {
  tasks: TaskItem[];
  onSaveTasks: (next: TaskItem[]) => void;
  pomoSec: number;
  pomoPreset: number;
  pomoRunning: boolean;
  onTogglePomo: () => void;
  onSelectPreset: (mins: number) => void;
  onResetPomo: () => void;
}

function fmtMmSs(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function TaskFocusTab({
  tasks,
  onSaveTasks,
  pomoSec,
  pomoPreset,
  pomoRunning,
  onTogglePomo,
  onSelectPreset,
  onResetPomo,
}: TaskFocusTabProps) {
  const [draft, setDraft] = useState("");
  const [selectedTag, setSelectedTag] = useState<TaskTag>("work");
  const [filterTag, setFilterTag] = useState<TaskTag | "all">("all");
  const [filter, setFilter] = useState<"all" | "open">("all");

  const doneCount = tasks.filter((t) => t.done).length;
  const visible = tasks.filter((t) => {
    if (filter === "open" && t.done) return false;
    if (filterTag !== "all" && (t.tag ?? "work") !== filterTag) return false;
    return true;
  });

  const handleAdd = () => {
    const hasPinned = tasks.some((t) => t.pinned && !t.done);
    const item = createTask(draft, !hasPinned, selectedTag, todayKey());
    if (!item) return;
    onSaveTasks([item, ...tasks]);
    setDraft("");
  };

  const toggleDone = (id: string) => {
    onSaveTasks(tasks.map((t) => (t.id === id ? { ...t, done: !t.done } : t)));
  };

  const togglePin = (id: string) => {
    const target = tasks.find((t) => t.id === id);
    if (!target) return;
    const willPin = !target.pinned;
    onSaveTasks(
      tasks.map((t) =>
        t.id === id
          ? { ...t, pinned: willPin, done: willPin ? false : t.done }
          : { ...t, pinned: false }
      )
    );
  };

  const removeTask = (id: string) => {
    onSaveTasks(tasks.filter((t) => t.id !== id));
  };

  const clearDone = () => {
    onSaveTasks(tasks.filter((t) => !t.done));
  };

  return (
    <div className="nn-task-page">
      {/* Top row: Quick Task input + compact Pomodoro focus timer */}
      <div className="nn-task-top">
        <div className="nn-task-input-wrap">
          <span
            className="nn-input-tag-dot"
            style={{ backgroundColor: getTagMeta(selectedTag).dot }}
          />
          <input
            type="text"
            className="nn-task-input"
            placeholder="Thêm việc... vd: Họp mai 10:00"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                handleAdd();
              }
            }}
          />
          <button
            type="button"
            className="nn-task-add-btn"
            onClick={handleAdd}
            disabled={!draft.trim()}
            title="Thêm nhiệm vụ"
            aria-label="Thêm nhiệm vụ"
          >
            +
          </button>
        </div>

        <div className="nn-task-pomo">
          <button
            type="button"
            className={`nn-task-pomo-time ${pomoRunning ? "running" : ""}`}
            onClick={onTogglePomo}
            title={pomoRunning ? "Tạm dừng Focus" : "Bắt đầu Focus"}
          >
            <span className={`nn-task-pomo-dot ${pomoRunning ? "on" : ""}`} />
            {fmtMmSs(pomoSec)}
          </button>
          <div className="nn-task-presets">
            {[5, 15, 25].map((m) => (
              <button
                key={m}
                type="button"
                className={`nn-task-preset ${pomoPreset === m ? "active" : ""}`}
                onClick={() => onSelectPreset(m)}
              >
                {m}p
              </button>
            ))}
          </div>
          <button
            type="button"
            className="nn-task-ico-btn"
            onClick={onResetPomo}
            title="Đặt lại đồng hồ"
            aria-label="Đặt lại đồng hồ"
          >
            <svg viewBox="0 0 16 16" width="11" height="11" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M2.5 8a5.5 5.5 0 1 1 1.6 3.9" />
              <path d="M2.5 4.2V8h3.8" />
            </svg>
          </button>
        </div>
      </div>

      {/* Soft Pastel Tag Picker / Quick Filter */}
      <div className="nn-tag-strip">
        {TASK_TAGS.map((tg) => {
          const isSelected = selectedTag === tg.key;
          const isFiltered = filterTag === tg.key;
          return (
            <button
              key={tg.key}
              type="button"
              className={`nn-tag-chip ${isSelected ? "selected" : ""} ${isFiltered ? "filtered" : ""}`}
              style={{
                ["--tag-dot" as string]: tg.dot,
                ["--tag-bg" as string]: tg.bgDark,
                ["--tag-border" as string]: tg.borderDark,
              }}
              onClick={() => {
                setSelectedTag(tg.key);
                setFilterTag((cur) => (cur === tg.key ? "all" : tg.key));
              }}
              title="Chọn màu thẻ & lọc nhanh"
            >
              <i style={{ backgroundColor: tg.dot }} />
              <span>{tg.label}</span>
            </button>
          );
        })}
      </div>

      {/* Task cards */}
      <div className="nn-task-list">
        {visible.length === 0 ? (
          <div className="nn-task-empty">
            {tasks.length === 0
              ? "Nhập việc cần làm (vd: Báo cáo mai 17:00) rồi nhấn Enter"
              : "Không có nhiệm vụ phù hợp bộ lọc"}
          </div>
        ) : (
          visible.map((t) => {
            const meta = getTagMeta(t.tag);
            const dateLbl = formatDueDateShort(t.dueDate);
            return (
              <div
                key={t.id}
                className={`nn-task-row pastel-card ${t.done ? "done" : ""} ${t.pinned && !t.done ? "pinned" : ""}`}
                style={{
                  ["--tag-dot" as string]: meta.dot,
                  ["--tag-bg" as string]: meta.bgDark,
                  ["--tag-border" as string]: meta.borderDark,
                }}
              >
                <span className="nn-pastel-bar" style={{ backgroundColor: meta.dot }} />
                <button
                  type="button"
                  className={`nn-task-check ${t.done ? "on" : ""}`}
                  style={t.done ? { backgroundColor: meta.dot, borderColor: meta.dot, color: "#14151B" } : { borderColor: meta.dot }}
                  onClick={() => toggleDone(t.id)}
                  aria-label={t.done ? "Bỏ đánh dấu hoàn thành" : "Đánh dấu hoàn thành"}
                >
                  {t.done && (
                    <svg viewBox="0 0 12 12" width="9" height="9" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="m2.2 6.3 2.5 2.5 5.1-5.4" />
                    </svg>
                  )}
                </button>

                <span
                  className="nn-task-title"
                  onClick={() => toggleDone(t.id)}
                  title={t.title}
                >
                  {t.title}
                </span>

                {(dateLbl || t.dueTime) && (
                  <span className="nn-task-due" style={{ backgroundColor: meta.bgDark }}>
                    {[dateLbl, t.dueTime].filter(Boolean).join(" · ")}
                  </span>
                )}

                <button
                  type="button"
                  className={`nn-task-ico-btn pin ${t.pinned && !t.done ? "on" : ""}`}
                  onClick={() => togglePin(t.id)}
                  title={t.pinned && !t.done ? "Bỏ ghim khỏi tai thỏ" : "Ghim lên tai thỏ"}
                  aria-label="Ghim"
                >
                  <svg viewBox="0 0 24 24" width="11" height="11" fill={t.pinned && !t.done ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 17v5" />
                    <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1Z" />
                  </svg>
                </button>

                <button
                  type="button"
                  className="nn-task-ico-btn del"
                  onClick={() => removeTask(t.id)}
                  title="Xóa nhiệm vụ"
                  aria-label="Xóa nhiệm vụ"
                >
                  ×
                </button>
              </div>
            );
          })
        )}
      </div>

      {/* Footer summary */}
      <div className="nn-task-foot">
        <span className="nn-task-count">
          {doneCount}/{tasks.length} hoàn thành
        </span>

        <div className="nn-task-foot-actions">
          <div className="nn-seg">
            <button
              type="button"
              className={`nn-seg-btn compact ${filter === "all" ? "active" : ""}`}
              onClick={() => setFilter("all")}
            >
              Tất cả
            </button>
            <button
              type="button"
              className={`nn-seg-btn compact ${filter === "open" ? "active" : ""}`}
              onClick={() => setFilter("open")}
            >
              Còn lại
            </button>
          </div>
          {doneCount > 0 && (
            <button type="button" className="nn-pill sm" onClick={clearDone}>
              Dọn xong
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
