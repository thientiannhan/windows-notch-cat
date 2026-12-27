import { useMemo, useState } from "react";
import { addDaysKey, createTask, getNext7Days, getTagMeta, todayKey } from "../tasks";
import { TASK_TAGS, type TaskItem, type TaskTag } from "../types";

interface WeekAheadTabProps {
  tasks: TaskItem[];
  onSaveTasks: (next: TaskItem[]) => void;
}

export function WeekAheadTab({ tasks, onSaveTasks }: WeekAheadTabProps) {
  const days = useMemo(() => getNext7Days(), []);
  const [selectedKey, setSelectedKey] = useState<string>(() => todayKey());
  const [draft, setDraft] = useState("");
  const [tag, setTag] = useState<TaskTag>("work");

  const tKey = todayKey();
  const selectedDay = days.find((d) => d.key === selectedKey) ?? days[0];

  const tasksForDay = (dayKey: string) =>
    tasks.filter((t) => {
      const k = t.dueDate || tKey;
      return k === dayKey;
    });

  const dayTasks = tasksForDay(selectedDay.key);
  const pendingCount = dayTasks.filter((t) => !t.done).length;

  const handleAdd = () => {
    const hasPinned = tasks.some((t) => t.pinned && !t.done);
    const item = createTask(draft, !hasPinned && selectedDay.isToday, tag, selectedDay.key);
    if (!item) return;
    onSaveTasks([item, ...tasks]);
    setDraft("");
  };

  const toggleDone = (id: string) => {
    onSaveTasks(tasks.map((t) => (t.id === id ? { ...t, done: !t.done } : t)));
  };

  const pushToNextDay = (id: string) => {
    const nextKey = addDaysKey(selectedDay.key, 1);
    onSaveTasks(tasks.map((t) => (t.id === id ? { ...t, dueDate: nextKey, pinned: false } : t)));
  };

  const rollOverUnfinished = () => {
    const tomorrow = addDaysKey(tKey, 1);
    onSaveTasks(
      tasks.map((t) => {
        const k = t.dueDate || tKey;
        return k === tKey && !t.done ? { ...t, dueDate: tomorrow, pinned: false } : t;
      })
    );
  };

  const removeTask = (id: string) => {
    onSaveTasks(tasks.filter((t) => t.id !== id));
  };

  return (
    <div className="nn-week-page">
      {/* 7-day pastel horizontal strip ("See the week ahead") */}
      <div className="nn-week-strip">
        {days.map((d) => {
          const list = tasksForDay(d.key);
          const openList = list.filter((t) => !t.done);
          const active = d.key === selectedDay.key;
          return (
            <button
              key={d.key}
              type="button"
              className={`nn-week-day ${active ? "active" : ""} ${d.isToday ? "today" : ""}`}
              onClick={() => setSelectedKey(d.key)}
            >
              <span className="nn-week-dow">{d.shortLabel}</span>
              <span className="nn-week-num">{d.dayNum}</span>
              <span className="nn-week-dots">
                {openList.slice(0, 4).map((t) => (
                  <i key={t.id} style={{ backgroundColor: getTagMeta(t.tag).dot }} />
                ))}
                {openList.length === 0 && list.length > 0 && (
                  <i className="done-dot" />
                )}
              </span>
            </button>
          );
        })}
      </div>

      {/* Selected Day Header + Wrap-up rollover */}
      <div className="nn-week-head">
        <div className="nn-week-title-wrap">
          <span className="nn-week-title">{selectedDay.fullLabel}</span>
          <span className="nn-week-sub">
            {dayTasks.length === 0
              ? "Trống lịch"
              : `${dayTasks.length - pendingCount}/${dayTasks.length} xong`}
          </span>
        </div>

        <div className="nn-week-head-right">
          {selectedDay.isToday && pendingCount > 0 && (
            <button
              type="button"
              className="nn-pill sm"
              onClick={rollOverUnfinished}
              title="Đẩy tất cả việc chưa xong hôm nay sang ngày mai"
            >
              Dời sang mai →
            </button>
          )}
          <div className="nn-week-tag-dots">
            {TASK_TAGS.map((tg) => (
              <button
                key={tg.key}
                type="button"
                className={`nn-dot-pick ${tag === tg.key ? "active" : ""}`}
                style={{ backgroundColor: tg.dot }}
                onClick={() => setTag(tg.key)}
                title={tg.label}
                aria-label={tg.label}
              />
            ))}
          </div>
        </div>
      </div>

      {/* Quick add bound directly to selected day */}
      <div className="nn-task-input-wrap compact">
        <span className="nn-input-tag-dot" style={{ backgroundColor: getTagMeta(tag).dot }} />
        <input
          type="text"
          className="nn-task-input"
          placeholder={`Thêm việc cho ${selectedDay.shortLabel}... (vd: 14:30)`}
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
          aria-label="Thêm nhiệm vụ"
        >
          +
        </button>
      </div>

      {/* Selected day pastel task cards */}
      <div className="nn-task-list week">
        {dayTasks.length === 0 ? (
          <div className="nn-task-empty slim">
            Ngày này chưa có việc nào · Thư giãn hoặc thêm kế hoạch bên trên
          </div>
        ) : (
          dayTasks.map((t) => {
            const meta = getTagMeta(t.tag);
            return (
              <div
                key={t.id}
                className={`nn-task-row pastel-card ${t.done ? "done" : ""}`}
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
                  aria-label="Đánh dấu hoàn thành"
                >
                  {t.done && (
                    <svg viewBox="0 0 12 12" width="9" height="9" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="m2.2 6.3 2.5 2.5 5.1-5.4" />
                    </svg>
                  )}
                </button>
                <span className="nn-task-title" onClick={() => toggleDone(t.id)} title={t.title}>
                  {t.title}
                </span>
                {t.dueTime && (
                  <span className="nn-task-due" style={{ backgroundColor: meta.bgDark }}>
                    {t.dueTime}
                  </span>
                )}
                {!t.done && (
                  <button
                    type="button"
                    className="nn-task-ico-btn"
                    onClick={() => pushToNextDay(t.id)}
                    title="Dời sang ngày kế tiếp"
                    aria-label="Dời ngày"
                  >
                    →
                  </button>
                )}
                <button
                  type="button"
                  className="nn-task-ico-btn del"
                  onClick={() => removeTask(t.id)}
                  title="Xóa"
                  aria-label="Xóa"
                >
                  ×
                </button>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
