/**
 * The three modes.
 *
 * Learning, practice and exam are separate products as far as permissions
 * go. A session is created in one mode, the mode is stored on the session by
 * the server, and every action checks this table on the server. Nothing here
 * is a prompt: a voice model is told the same rules, but it is not what
 * enforces them.
 *
 *   learning  Aria teaches. Help is free, nothing is scored.
 *   practice  Real question sets. Help on request (and recorded), a practice
 *             score and feedback after each answer.
 *   exam      The simulation. A locked form, fixed lines read as written, no
 *             help, no retries, no feedback until the end, a clock the server
 *             keeps. No generative voice model takes part at all.
 */
import { forbidden } from "./store.ts";
import type { AssistanceLevel, ContentBank, HelpAction, SessionKind } from "./tables.ts";
import type { SessionMode } from "./types.ts";

export interface ModePolicy {
  mode: SessionMode;
  /** The kinds of session that may be created in this mode. */
  kinds: readonly SessionKind[];
  /** A generative voice model (Aria live) may take part. */
  liveVoice: boolean;
  /** Help the student may ask for. */
  help: readonly HelpAction[];
  /** The written support of a set may be shown. */
  support: boolean;
  /** An answer may be recorded again as a new attempt. */
  retry: boolean;
  /** Answers are assessed against the rubric. */
  assessed: boolean;
  /** When the student sees assessment and feedback. */
  feedback: "none" | "after_answer" | "after_session";
  /** A second, independent evaluation: for every answer, or only when the first one calls for it. */
  secondEvaluation: "always" | "on_trigger";
  /** Content banks a session may draw from. */
  banks: readonly ContentBank[];
  /** The clock is kept and enforced by the server. */
  timed: boolean;
  /** The student picks topic, set or clip freely, or exactly as the exam lets them. */
  choice: "free" | "as_in_exam";
  /**
   * How a question is put to the student. "shown": its wording is on screen
   * (and read aloud). "keywords": it is spoken, can be heard again, and only
   * its keywords stay on screen, as in the exam.
   */
  questionText: "shown" | "keywords";
  /** How much an answer's evidence counts in the learning profile, before help is taken into account (0..1). */
  evidenceWeight: number;
}

export const MODE_POLICIES: Record<SessionMode, ModePolicy> = {
  learning: {
    mode: "learning",
    kinds: ["intro", "part", "focus"],
    liveVoice: true,
    help: ["repeat_question", "explain_question", "help", "retry"],
    support: true,
    retry: true,
    assessed: false,
    feedback: "none",
    secondEvaluation: "on_trigger",
    banks: ["practice"],
    timed: false,
    choice: "free",
    questionText: "shown",
    evidenceWeight: 0.3,
  },
  practice: {
    mode: "practice",
    kinds: ["part", "focus"],
    liveVoice: true,
    help: ["repeat_question", "explain_question", "help", "retry"],
    support: true,
    retry: true,
    assessed: true,
    feedback: "after_answer",
    secondEvaluation: "on_trigger",
    banks: ["practice"],
    timed: false,
    choice: "free",
    questionText: "shown",
    evidenceWeight: 0.7,
  },
  exam: {
    mode: "exam",
    kinds: ["simulation"],
    liveVoice: false,
    help: [],
    support: false,
    retry: false,
    assessed: true,
    feedback: "after_session",
    secondEvaluation: "always",
    banks: ["practice", "confidential"],
    timed: true,
    choice: "as_in_exam",
    questionText: "keywords",
    evidenceWeight: 1,
  },
};

export function modePolicy(mode: SessionMode): ModePolicy {
  return MODE_POLICIES[mode];
}

/** Refuses a session kind the mode does not have (an exam is only ever a simulation, and the other way round). */
export function assertKindAllowed(mode: SessionMode, kind: SessionKind): void {
  if (!MODE_POLICIES[mode].kinds.includes(kind)) throw forbidden("kind_not_in_this_mode");
}

export function assertHelpAllowed(mode: SessionMode, action: HelpAction): void {
  if (!MODE_POLICIES[mode].help.includes(action)) throw forbidden("help_not_in_this_mode");
}

export function assertLiveVoiceAllowed(mode: SessionMode): void {
  if (!MODE_POLICIES[mode].liveVoice) throw forbidden("live_voice_not_in_this_mode");
}

/**
 * How much help an answer received. Hearing the question again is not help.
 * This never changes a score; it only decides how much the answer counts as
 * evidence of what the student can do alone (product decision).
 */
export function assistanceLevel(events: ReadonlyArray<{ action: HelpAction }>): AssistanceLevel {
  const explained = events.filter((e) => e.action === "explain_question").length;
  const helped = events.filter((e) => e.action === "help").length;
  if (helped >= 2 || (helped >= 1 && explained >= 1)) return "significant";
  if (helped >= 1 || explained >= 1) return "light";
  return "independent";
}

/** The weight of an answer in the learning profile: the mode's weight, reduced by help. */
export function evidenceWeight(mode: SessionMode, level: AssistanceLevel): number {
  const base = MODE_POLICIES[mode].evidenceWeight;
  const factor = level === "independent" ? 1 : level === "light" ? 0.6 : 0.3;
  return Math.round(base * factor * 100) / 100;
}
