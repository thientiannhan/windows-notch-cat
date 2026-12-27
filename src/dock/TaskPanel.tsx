import { useState } from "react";
import { createTask, formatDueDateShort, getTagMeta, todayKey } from "../tasks";
import { TASK_TAGS, type TaskItem, type TaskTag } from "../types";

interface TaskPanelProps {
  tasks: TaskItem[];
  onSaveTasks: (next: TaskItem[]) => void;
  onOpenNotch: (tab?: "pomo" | "week") => void;
}

export function TaskPanel({ tasks, onSaveTasks, onOpenNotch }: TaskPanelProps) {
  const [draft, setDraft] = useState("");
  const [tag, setTag] = useState<TaskTag>("work");
  const doneCount = tasks.filter((t) => t.done).length;

  const handleAdd = () => {
    const hasPinned = tasks.some((t) => t.pinned && !t.done);
    const item = createTask(draft, !hasPinned, tag, todayKey());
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
    <div className="sm-popover sm-task-panel">
      <div className="sm-ctx-head">
        <span>Nhiệm vụ hôm nay</span>
        <div className="sm-task-head-right">
          <span className="sm-ctx-badge">
            {doneCount}/{tasks.length}
          </span>
          <button type="button" className="sm-foot-link" onClick={() => onOpenNotch("week")}>
            Xem tuần
          </button>
        </div>
      </div>

      <div className="sm-task-add-row">
        <span className="nn-input-tag-dot" style={{ backgroundColor: getTagMeta(tag).dot }} />
        <input
          type="text"
          className="sm-task-input"
          placeholder="Thêm việc... (vd: Họp mai 14:30)"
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
          className="sm-task-add-btn"
          onClick={handleAdd}
          disabled={!draft.trim()}
          aria-label="Thêm nhiệm vụ"
        >
          +
        </button>
      </div>

      {/* Pastel Tag Dots */}
      <div className="sm-task-tags">
        {TASK_TAGS.map((tg) => (
          <button
            key={tg.key}
            type="button"
            className={`sm-tag-pill ${tag === tg.key ? "active" : ""}`}
            style={{
              backgroundColor: tag === tg.key ? tg.bgDark : "transparent",
              borderColor: tag === tg.key ? tg.borderDark : "transparent",
            }}
            onClick={() => setTag(tg.key)}
          >
            <i style={{ backgroundColor: tg.dot }} />
            <span>{tg.label}</span>
          </button>
        ))}
      </div>

      {tasks.length === 0 ? (
        <div className="sm-ctx-empty">Chưa có nhiệm vụ nào hôm nay</div>
      ) : (
        <div className="sm-task-list">
          {tasks.map((t) => {
            const meta = getTagMeta(t.tag);
            const dateLbl = formatDueDateShort(t.dueDate);
            return (
              <div
                key={t.id}
                className={`sm-task-row pastel-card ${t.done ? "done" : ""} ${t.pinned && !t.done ? "pinned" : ""}`}
                style={{
                  borderLeft: `3px solid ${meta.dot}`,
                  backgroundColor: meta.bgDark,
                  borderColor: meta.borderDark,
                }}
              >
                <button
                  type="button"
                  className={`sm-task-check ${t.done ? "on" : ""}`}
                  style={t.done ? { backgroundColor: meta.dot, borderColor: meta.dot, color: "#14151B" } : { borderColor: meta.dot }}
                  onClick={() => toggleDone(t.id)}
                  aria-label={t.done ? "Bỏ đánh dấu" : "Đánh dấu hoàn thành"}
                >
                  {t.done && (
                    <svg viewBox="0 0 12 12" width="9" height="9" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="m2.2 6.3 2.5 2.5 5.1-5.4" />
                    </svg>
                  )}
                </button>

                <span className="sm-task-title" onClick={() => toggleDone(t.id)} title={t.title}>
                  {t.title}
                </span>

                {(dateLbl || t.dueTime) && (
                  <span className="sm-task-due">{[dateLbl, t.dueTime].filter(Boolean).join(" · ")}</span>
                )}

                <button
                  type="button"
                  className={`sm-task-ico pin ${t.pinned && !t.done ? "on" : ""}`}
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
                  className="sm-task-ico del"
                  onClick={() => removeTask(t.id)}
                  title="Xóa nhiệm vụ"
                  aria-label="Xóa"
                >
                  ×
                </button>
              </div>
            );
          })}
        </div>
      )}

      {doneCount > 0 && (
        <div className="sm-task-foot">
          <span className="sm-dim">{doneCount} đã xong</span>
          <button type="button" className="sm-foot-link" onClick={clearDone}>
            Dọn đã xong
          </button>
        </div>
      )}
    </div>
  );
}
