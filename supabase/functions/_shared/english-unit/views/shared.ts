/**
 * Pieces that several screens share: a session's result with everything it
 * rests on, the one-line summary of a session, whether Aria can speak live.
 * Kept in one place so that the student's history, her teacher's list and
 * the results page can never disagree about the same session.
 */
import { mayUseAi, type ConsentState } from "../consent.ts";
import { questionSetUsable, videoUsable } from "../content-rules.ts";
import { modePolicy } from "../modes.ts";
import { buildSessionResult, type SessionResult } from "../results.ts";
import type { EuServices } from "../services.ts";
import type { EuStore } from "../store.ts";
import type { EuActor, EuEvaluationRow, EuResponseRow, EuReviewRow, EuSessionRow, EuStudentRow } from "../tables.ts";
import { PART_OF_RESPONSE, type ExamPart, type SessionMode } from "../types.ts";
import type { LiveVoiceView, SessionSummaryView, StudentSummary } from "../api/types.ts";

/** The part a session is about: the part of its one slot, or null for a whole simulation or an intro. */
export function sessionPart(session: Pick<EuSessionRow, "kind" | "form">): ExamPart | null {
  if (session.kind === "simulation" || session.form.length === 0) return null;
  const parts = new Set(session.form.map((slot) => PART_OF_RESPONSE[slot.response]));
  return parts.size === 1 ? [...parts][0] : null;
}

export interface LoadedSession {
  session: EuSessionRow;
  responses: EuResponseRow[];
  evaluations: EuEvaluationRow[];
  reviews: EuReviewRow[];
  /** Whether the content behind each response was approved by a person, by response id. */
  approved: Map<string, boolean>;
  result: SessionResult;
}

/**
 * Whether the content behind each response (its set and, for Part C, its
 * clip) was approved by a person and may count in a scored simulation.
 */
export async function contentApproval(store: EuStore, responses: readonly EuResponseRow[]): Promise<Map<string, boolean>> {
  const approved = new Map<string, boolean>();
  for (const response of responses) {
    const set = await store.get("eu_question_sets", response.question_set_id);
    let ok = !!set && set.review_status === "approved" && questionSetUsable(set, "exam");
    if (ok && set && set.part === "C") {
      const video = set.video_id ? await store.get("eu_videos", set.video_id) : null;
      ok = !!video && videoUsable(video, "exam");
    }
    approved.set(response.id, ok);
  }
  return approved;
}

/** Everything a session's result rests on, and the result. */
export async function loadSessionResult(store: EuStore, session: EuSessionRow): Promise<LoadedSession> {
  const responses = await store.find("eu_responses", { where: { session_id: session.id }, orderBy: "created_at" });
  const ids = responses.map((r) => r.id);
  const evaluations = ids.length === 0 ? [] : await store.find("eu_evaluations", { anyOf: { column: "response_id", values: ids } });
  const reviews = ids.length === 0 ? [] : await store.find("eu_reviews", { anyOf: { column: "response_id", values: ids } });
  const approved = await contentApproval(store, responses);
  const result = buildSessionResult({ session, responses, evaluations, reviews, contentApproved: (response) => approved.get(response.id) === true });
  return { session, responses, evaluations, reviews, approved, result };
}

/** One line about a session, for lists. A session whose mode is never assessed has no result. */
export function sessionSummary(loaded: LoadedSession): SessionSummaryView {
  const { session, result } = loaded;
  const assessed = modePolicy(session.mode).assessed;
  const scored = result.responses.filter((r) => r.display !== null);
  const waiting = assessed ? result.responses.filter((r) => r.status === "pending" || r.status === "needs_review").length : 0;
  // One number for a list row: the exam total of a full simulation, otherwise the answer's own score when there is exactly one.
  const display = result.totalDisplay !== null ? result.totalDisplay : scored.length === 1 && result.responses.length === 1 ? scored[0].display : null;
  return {
    session_id: session.id,
    at: session.started_at ?? session.created_at,
    kind: session.kind,
    mode: session.mode,
    part: sessionPart(session),
    status: session.status,
    result: assessed && result.responses.length > 0 ? { kind: result.kind, standing: result.standing, display, assessed_points: result.assessedPoints, assessed_out_of: result.assessedOutOf } : null,
    waiting,
  };
}

/** Whether Aria can speak live: the mode allows it, the student has AI consent on record, and a voice provider is configured. */
export function liveVoiceView(mode: SessionMode | null, consent: ConsentState, services: Pick<EuServices, "voice">): LiveVoiceView {
  if (mode !== null && !modePolicy(mode).liveVoice) return { available: false, reason: "exam_mode" };
  if (!mayUseAi(consent)) return { available: false, reason: "no_ai_consent" };
  if (!services.voice) return { available: false, reason: "not_configured" };
  return { available: true, reason: null };
}

export function studentSummary(actor: Pick<EuActor, "displayName">, student: EuStudentRow | null): StudentSummary {
  return {
    name: actor.displayName,
    onboarded: !!student && student.onboarded_at !== null,
    unit_level: student ? student.unit_level : 5,
    grade: student ? student.grade : null,
    ui_language: student ? student.ui_language : "he",
    feedback_language: student ? student.feedback_language : "he",
    extra_time_percent: student && typeof student.accommodations.extra_time_percent === "number" ? student.accommodations.extra_time_percent : null,
    question_text: !!student && student.accommodations.question_text === true,
  };
}
