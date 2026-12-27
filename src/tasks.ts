import { invoke } from "@tauri-apps/api/core";
import type { TaskItem } from "./types";

const TIME_RE = /\b(\d{1,2})\s*(?::|h|H)\s*(\d{2})?\s*(am|pm|AM|PM)?\b|\b(\d{1,2})\s*(am|pm|AM|PM)\b/;

/**
 * Lightweight NotchOwl-style natural time parser.
 * Extracts e.g. "17:00", "17h30", "17h", "5pm", "5:30 pm", "9am" from task text.
 */
export function parseTaskInput(raw: string): { title: string; dueTime: string | null } {
  const trimmed = raw.trim();
  if (!trimmed) return { title: "", dueTime: null };

  const m = trimmed.match(TIME_RE);
  if (!m) return { title: trimmed, dueTime: null };

  let h = 0;
  let min = 0;
  let mer = "";

  if (m[1] !== undefined) {
    h = parseInt(m[1], 10);
    min = m[2] ? parseInt(m[2], 10) : 0;
    mer = (m[3] || "").toLowerCase();
  } else if (m[4] !== undefined) {
    h = parseInt(m[4], 10);
    min = 0;
    mer = (m[5] || "").toLowerCase();
  }

  if (mer === "pm" && h >= 1 && h <= 11) h += 12;
  if (mer === "am" && h === 12) h = 0;

  if (h < 0 || h > 23 || min < 0 || min > 59) {
    return { title: trimmed, dueTime: null };
  }

  const dueTime = `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
  const title = trimmed
    .replace(m[0], " ")
    .replace(/\b(lúc|at)\s*$/i, "")
    .replace(/\s+/g, " ")
    .trim();

  return { title: title || trimmed, dueTime };
}

export function createTask(raw: string, autoPinIfFirst = false): TaskItem | null {
  const { title, dueTime } = parseTaskInput(raw);
  if (!title) return null;
  return {
    id: `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    title,
    done: false,
    pinned: autoPinIfFirst,
    dueTime,
    createdAt: Date.now(),
  };
}

export function saveTasksRemote(tasks: TaskItem[]): void {
  invoke("save_tasks", { tasks }).catch(() => {});
}
