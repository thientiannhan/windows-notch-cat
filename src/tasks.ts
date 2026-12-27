import { invoke } from "@tauri-apps/api/core";
import { TASK_TAGS, type TaskItem, type TaskTag, type TaskTagMeta } from "./types";

const TIME_RE = /\b(\d{1,2})\s*(?::|h|H)\s*(\d{2})?\s*(am|pm|AM|PM)?\b|\b(\d{1,2})\s*(am|pm|AM|PM)\b/;
const DM_RE = /\b(\d{1,2})\/(\d{1,2})\b/;

export function toDateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function todayKey(): string {
  return toDateKey(new Date());
}

export function addDaysKey(baseKey: string, delta: number): string {
  const [y, m, d] = baseKey.split("-").map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  dt.setDate(dt.getDate() + delta);
  return toDateKey(dt);
}

export interface WeekDayInfo {
  key: string;
  shortLabel: string;
  dayNum: number;
  fullLabel: string;
  isToday: boolean;
}

const VI_WEEKDAYS = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];

export function getNext7Days(): WeekDayInfo[] {
  const now = new Date();
  const list: WeekDayInfo[] = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
    const key = toDateKey(d);
    list.push({
      key,
      shortLabel: i === 0 ? "H.nay" : VI_WEEKDAYS[d.getDay()],
      dayNum: d.getDate(),
      fullLabel:
        i === 0
          ? `Hôm nay · ${d.getDate()}/${d.getMonth() + 1}`
          : i === 1
            ? `Ngày mai · ${d.getDate()}/${d.getMonth() + 1}`
            : `${VI_WEEKDAYS[d.getDay()]} · ${d.getDate()}/${d.getMonth() + 1}`,
      isToday: i === 0,
    });
  }
  return list;
}

export function getTagMeta(tag?: TaskTag | string | null): TaskTagMeta {
  return TASK_TAGS.find((t) => t.key === tag) ?? TASK_TAGS[0];
}

export function formatDueDateShort(dateKey?: string | null): string | null {
  if (!dateKey) return null;
  const t = todayKey();
  if (dateKey === t) return "Hôm nay";
  if (dateKey === addDaysKey(t, 1)) return "Mai";
  const parts = dateKey.split("-");
  if (parts.length !== 3) return null;
  return `${Number(parts[2])}/${Number(parts[1])}`;
}

/**
 * NotchOwl-style natural time & date parser (Vietnamese + English).
 * Understands e.g. "17:00", "17h30", "5pm", "hôm nay", "mai", "tomorrow", "T2".."T7", "CN", "29/12".
 */
export function parseTaskInput(
  raw: string,
  fallbackDate: string | null = todayKey()
): { title: string; dueTime: string | null; dueDate: string | null } {
  let working = raw.trim();
  if (!working) return { title: "", dueTime: null, dueDate: fallbackDate };

  let dueTime: string | null = null;
  let dueDate: string | null = fallbackDate;

  const tm = working.match(TIME_RE);
  if (tm) {
    let h = 0;
    let min = 0;
    let mer = "";
    if (tm[1] !== undefined) {
      h = parseInt(tm[1], 10);
      min = tm[2] ? parseInt(tm[2], 10) : 0;
      mer = (tm[3] || "").toLowerCase();
    } else if (tm[4] !== undefined) {
      h = parseInt(tm[4], 10);
      min = 0;
      mer = (tm[5] || "").toLowerCase();
    }
    if (mer === "pm" && h >= 1 && h <= 11) h += 12;
    if (mer === "am" && h === 12) h = 0;
    if (h >= 0 && h <= 23 && min >= 0 && min <= 59) {
      dueTime = `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
      working = working.replace(tm[0], " ");
    }
  }

  const now = new Date();
  const relPatterns: [RegExp, () => string][] = [
    [/\b(ngày mai|mai|tomorrow)\b/i, () => addDaysKey(todayKey(), 1)],
    [/\b(hôm nay|today)\b/i, () => todayKey()],
    [/\b(chủ nhật|cn|sunday)\b/i, () => nextWeekdayKey(now, 0)],
    [/\b(thứ\s*2|t2|monday)\b/i, () => nextWeekdayKey(now, 1)],
    [/\b(thứ\s*3|t3|tuesday)\b/i, () => nextWeekdayKey(now, 2)],
    [/\b(thứ\s*4|t4|wednesday)\b/i, () => nextWeekdayKey(now, 3)],
    [/\b(thứ\s*5|t5|thursday)\b/i, () => nextWeekdayKey(now, 4)],
    [/\b(thứ\s*6|t6|friday)\b/i, () => nextWeekdayKey(now, 5)],
    [/\b(thứ\s*7|t7|saturday)\b/i, () => nextWeekdayKey(now, 6)],
  ];
  for (const [re, calc] of relPatterns) {
    const match = working.match(re);
    if (match) {
      dueDate = calc();
      working = working.replace(match[0], " ");
      break;
    }
  }

  const dm = working.match(DM_RE);
  if (dm) {
    const day = parseInt(dm[1], 10);
    const mon = parseInt(dm[2], 10);
    if (day >= 1 && day <= 31 && mon >= 1 && mon <= 12) {
      let y = now.getFullYear();
      const cand = new Date(y, mon - 1, day);
      if (cand.getTime() < now.getTime() - 86400000 * 30) y += 1;
      dueDate = toDateKey(new Date(y, mon - 1, day));
      working = working.replace(dm[0], " ");
    }
  }

  const title = working
    .replace(/\b(lúc|at|vào|on)\s*$/i, "")
    .replace(/\s+/g, " ")
    .trim();

  return { title: title || raw.trim(), dueTime, dueDate };
}

function nextWeekdayKey(now: Date, targetDay: number): string {
  const cur = now.getDay();
  let diff = (targetDay - cur + 7) % 7;
  if (diff === 0) diff = 7;
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + diff);
  return toDateKey(d);
}

export function createTask(
  raw: string,
  autoPinIfFirst = false,
  tag: TaskTag = "work",
  fallbackDate: string | null = todayKey()
): TaskItem | null {
  const { title, dueTime, dueDate } = parseTaskInput(raw, fallbackDate);
  if (!title) return null;
  return {
    id: `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    title,
    done: false,
    pinned: autoPinIfFirst,
    dueTime,
    dueDate,
    tag,
    createdAt: Date.now(),
  };
}

export function saveTasksRemote(tasks: TaskItem[]): void {
  invoke("save_tasks", { tasks }).catch(() => {});
}
