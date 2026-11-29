/**
 * Pure helpers for the Ocean dashboard (components/student/ocean/*):
 * which assignment leads the hero, what state the hero is in, and the
 * calm due-date labels on the queue cards. No I/O, no React.
 */
import { isPersonalCourseCode } from "@/lib/integrity/settings";
import type { StudentAssignment, StudentHistoryEntry } from "./types";

export type HeroState =
  | "ready"
  | "inInterview"
  | "micTest"
  | "processing"
  | "upload"
  | "failed"
  | "practice";

export type CardBadge =
  | "next"
  | "upload"
  | "processing"
  | "ready"
  | "micTest"
  | "inInterview"
  | "failed"
  | "done";

/** A self-practice assignment (mock ids, or the institution's personal course). */
export function isPersonalAssignment(a: StudentAssignment): boolean {
  return a.id.startsWith("self-") || isPersonalCourseCode(a.courseCode);
}

const HERO_PRIORITY: Record<StudentAssignment["status"], number> = {
  interview_in_progress: 0,
  ready_for_interview: 1,
  mic_test_required: 2,
  processing: 3,
  failed: 4,
  not_started: 5,
  upload_required: 5,
  completed: 99,
};

function dueTime(a: StudentAssignment): number {
  const t = a.dueAt ? Date.parse(a.dueAt) : NaN;
  return Number.isNaN(t) ? Number.POSITIVE_INFINITY : t;
}

/**
 * The one assignment the hero talks about: the one closest to a
 * conversation (an open one first, then ready, ...), earliest due first.
 */
export function pickHeroAssignment(items: StudentAssignment[]): StudentAssignment | undefined {
  return items
    .filter((a) => a.status !== "completed")
    .sort((a, b) => HERO_PRIORITY[a.status] - HERO_PRIORITY[b.status] || dueTime(a) - dueTime(b))[0];
}

export function heroStateOf(a: StudentAssignment | undefined): HeroState {
  if (!a) return "practice";
  switch (a.status) {
    case "interview_in_progress":
      return "inInterview";
    case "ready_for_interview":
      return "ready";
    case "mic_test_required":
      return "micTest";
    case "processing":
      return "processing";
    case "failed":
      return "failed";
    default:
      return "upload";
  }
}

export function badgeOf(a: StudentAssignment, isNext: boolean): CardBadge {
  if (a.status === "completed") return "done";
  if (isNext) return "next";
  switch (a.status) {
    case "ready_for_interview":
      return "ready";
    case "processing":
      return "processing";
    case "mic_test_required":
      return "micTest";
    case "interview_in_progress":
      return "inInterview";
    case "failed":
      return "failed";
    default:
      return "upload";
  }
}

/** "02.12" from an ISO date (UTC, so server and client agree). */
export function shortDate(iso: string): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  return `${dd}.${mm}`;
}

/** Whole days from today (UTC) to the due date; null without a date. */
export function daysUntil(iso: string, now: Date = new Date()): number | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const a = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const b = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  return Math.round((b - a) / 86_400_000);
}

export type RelLabel =
  | { key: "today" | "tomorrow" | "week" }
  | { key: "days"; count: number }
  | null;

/**
 * A calm, forward-looking label: only upcoming dates within a month get
 * one. Past dates show the date alone (no red, no "overdue").
 */
export function relLabel(iso: string, now: Date = new Date()): RelLabel {
  const n = daysUntil(iso, now);
  if (n === null || n < 0 || n > 30) return null;
  if (n === 0) return { key: "today" };
  if (n === 1) return { key: "tomorrow" };
  if (n === 7) return { key: "week" };
  return { key: "days", count: n };
}

/** The nearest upcoming due date among open assignments. */
export function nextDue(items: StudentAssignment[], now: Date = new Date()): StudentAssignment | undefined {
  return items
    .filter((a) => a.status !== "completed")
    .filter((a) => {
      const n = daysUntil(a.dueAt, now);
      return n !== null && n >= 0;
    })
    .sort((a, b) => dueTime(a) - dueTime(b))[0];
}

export function talkMinutes(history: StudentHistoryEntry[]): number {
  const s = history.reduce((sum, h) => sum + Math.max(0, h.durationSeconds || 0), 0);
  return Math.round(s / 60);
}
