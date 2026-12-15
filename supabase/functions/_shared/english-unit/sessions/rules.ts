/**
 * The numbers a session runs by.
 *
 * The official ones are read from the exam structure and the rubric in
 * force (how many files an answer may have, the shortest answer that is
 * assessed, the speaking time of Part B, the length of the exam). The few
 * that are ours are named below as product decisions; none of them is an
 * exam rule and none of them changes a score.
 *
 * Time is always the server's: every function here is given `now` from
 * `store.now()` and never looks at a clock of its own.
 */
import type { RecordingRules, SessionView } from "../api/types.ts";
import { COBE_EXAM, COBE_PARTS } from "../cobe-structure.ts";
import type { RubricVersion } from "../rubric-registry.ts";
import type { EuSessionRow, EuStudentRow, IsoTime } from "../tables.ts";
import { PART_OF_RESPONSE, type ResponseKey } from "../types.ts";

export const SESSION_RULES = {
  /**
   * Product decision. An exam answer whose upload was already under way when
   * the clock ran out is still accepted for this long. After it, an exam that
   * nobody closed is treated as a session that disappeared.
   */
  graceSeconds: 30,
  /**
   * Product decision: the longest single recording file. The official
   * documents do not say whether the exam software limits a recording
   * (`COBE_OPEN_QUESTIONS`); three minutes leaves room above the two minutes
   * Part B asks for and keeps a file well under the upload limit.
   */
  maxFileSeconds: 180,
  /** Product decision: how early a browser may report that the time is over (its clock is drawn from ours, a few seconds apart at most). */
  clockToleranceSeconds: 5,
  /** Product decision: how many times one answer may be recorded again in a single learning or practice session. */
  maxAttemptsPerAnswer: 10,
  /** Product decision: how many events one answer's log may hold. Far above anything a real answer produces. */
  maxEventsPerAnswer: 100,
} as const;

/** A WAV file of this size is a header with no sound in it. */
export const WAV_HEADER_BYTES = 44;

/** The extra time a teacher granted, as a percentage. Null when there is none. */
export function extraTimePercent(student: Pick<EuStudentRow, "accommodations">): number | null {
  const value = student.accommodations.extra_time_percent;
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

/** The time allowed for a whole simulation, in seconds: the official length, with the student's extra time. */
export function examLimitSeconds(student: Pick<EuStudentRow, "accommodations">): number {
  const base = COBE_EXAM.totalMinutes * 60;
  return Math.round((base * (100 + (extraTimePercent(student) ?? 0))) / 100);
}

/** What the recorder of one answer has to respect. */
export function recordingRules(rubric: Pick<RubricVersion, "deductions">, response: ResponseKey): RecordingRules {
  const speaking = COBE_PARTS[PART_OF_RESPONSE[response]].speakingSeconds;
  return {
    max_files: COBE_EXAM.maxAudioFilesPerQuestion,
    min_seconds: rubric.deductions.minimumResponseSeconds,
    target_seconds: speaking ? { min: speaking.min, max: speaking.max } : null,
    max_seconds: SESSION_RULES.maxFileSeconds,
  };
}

type Clocked = Pick<EuSessionRow, "time_limit_seconds" | "started_at">;

/** When a timed session runs out, in milliseconds. Null for a session with no limit, or one that has not begun. */
export function deadlineMs(session: Clocked): number | null {
  if (session.time_limit_seconds === null || session.started_at === null) return null;
  return Date.parse(session.started_at) + session.time_limit_seconds * 1000;
}

/** The time of a timed session is over (or will be within `earlySeconds`). Never true for a session without a limit. */
export function clockExpired(session: Clocked, now: IsoTime, earlySeconds = 0): boolean {
  const deadline = deadlineMs(session);
  return deadline !== null && Date.parse(now) >= deadline - earlySeconds * 1000;
}

/** The time ran out more than the grace ago. */
export function pastGrace(session: Clocked, now: IsoTime): boolean {
  const deadline = deadlineMs(session);
  return deadline !== null && Date.parse(now) > deadline + SESSION_RULES.graceSeconds * 1000;
}

export function sessionEnded(session: Pick<EuSessionRow, "status">): boolean {
  return session.status === "completed" || session.status === "abandoned" || session.status === "interrupted";
}

/** The clock as a screen shows it. All of it is null-safe for sessions that have no limit. */
export function clockView(session: Clocked & Pick<EuSessionRow, "status">, now: IsoTime): SessionView["clock"] {
  const limit = session.time_limit_seconds;
  let remaining: number | null = null;
  if (limit !== null) {
    const deadline = deadlineMs(session);
    if (sessionEnded(session)) remaining = 0;
    else if (deadline === null) remaining = limit;
    else remaining = Math.max(0, Math.ceil((deadline - Date.parse(now)) / 1000));
  }
  return { limit_seconds: limit, started_at: session.started_at, now, remaining_seconds: remaining };
}
