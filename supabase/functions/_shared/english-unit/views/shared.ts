/**
 * Pieces that several screens share: a session's result with everything it
 * rests on, the one-line summary of a session, whether Aria can speak live,
 * and the few definitions every list counts by (which sessions are history,
 * what a practice session is, when a simulation counts as taken). Kept in one
 * place so that the student's history, her teacher's screens and the results
 * page can never disagree about the same session.
 */
import { mayUseAi, type ConsentState } from "../consent.ts";
import { questionSetUsable, videoUsable } from "../content-rules.ts";
import { skillLevel } from "../memory/profile.ts";
import { LEARNER_SKILLS, learnerSkill } from "../memory/skills.ts";
import { modePolicy } from "../modes.ts";
import { buildSessionResult, type SessionResult } from "../results.ts";
import type { EuServices } from "../services.ts";
import { sessionEnded } from "../sessions/rules.ts";
import type { EuStore } from "../store.ts";
import type {
  EuActor,
  EuEvaluationRow,
  EuLearningProfileRow,
  EuQuestionSetRow,
  EuResponseRow,
  EuReviewRow,
  EuSessionRow,
  EuStudentRow,
  EuVideoRow,
  IsoTime,
  SessionGoal,
} from "../tables.ts";
import { PART_OF_RESPONSE, type ExamPart, type SessionMode } from "../types.ts";
import type { LiveVoiceView, ProgressView, SessionSummaryView, StudentSummary } from "../api/types.ts";

/** The part a session is about: the part of its one slot, or null for a whole simulation or an intro. */
export function sessionPart(session: Pick<EuSessionRow, "kind" | "form">): ExamPart | null {
  if (session.kind === "simulation" || session.form.length === 0) return null;
  const parts = new Set(session.form.map((slot) => PART_OF_RESPONSE[slot.response]));
  return parts.size === 1 ? [...parts][0] : null;
}

/* ------------------------------ what lists count ------------------------------ */

/** The sessions in which at least one answer was submitted (an answer still being recorded is not one). */
export function answeredSessions(responses: readonly Pick<EuResponseRow, "session_id" | "status">[]): Set<string> {
  return new Set(responses.filter((response) => response.status !== "open").map((response) => response.session_id));
}

/** A session a history lists: it ended, and at least one of its answers was submitted. */
export function inHistory(session: Pick<EuSessionRow, "id" | "status">, answered: ReadonlySet<string>): boolean {
  return sessionEnded(session) && answered.has(session.id);
}

/** A practice session: one part, or one skill. An intro is a first meeting, and a simulation is counted apart. */
export function isPracticeSession(session: Pick<EuSessionRow, "kind">): boolean {
  return session.kind === "part" || session.kind === "focus";
}

/** A simulation she went through: finished, or cut short by the clock or a lost connection. */
export function simulationTaken(session: Pick<EuSessionRow, "kind" | "status">): boolean {
  return session.kind === "simulation" && (session.status === "completed" || session.status === "interrupted");
}

/** The latest time she did anything in the unit: opened, began or ended a session, or submitted an answer. */
export function lastActivity(
  sessions: readonly Pick<EuSessionRow, "created_at" | "started_at" | "ended_at">[],
  responses: readonly Pick<EuResponseRow, "submitted_at">[],
): IsoTime | null {
  let latest: IsoTime | null = null;
  const consider = (at: IsoTime | null) => {
    if (at !== null && (latest === null || Date.parse(at) > Date.parse(latest))) latest = at;
  };
  for (const session of sessions) {
    consider(session.created_at);
    consider(session.started_at);
    consider(session.ended_at);
  }
  for (const response of responses) consider(response.submitted_at);
  return latest;
}

/** The goal of her next practice, as the learning profile chose it. Null when there is none, or when it names a skill that no longer exists. */
export function goalView(profile: Pick<EuLearningProfileRow, "goal"> | null): SessionGoal | null {
  return profile && profile.goal && learnerSkill(profile.goal.skill) ? profile.goal : null;
}

/** Every learner skill with the level the evidence shows (null until there is enough of it). */
export function skillsView(profile: Pick<EuLearningProfileRow, "skills"> | null): ProgressView["skills"] {
  return LEARNER_SKILLS.map((skill) => ({
    skill: skill.id,
    label: skill.label,
    criterion: skill.criterion,
    level: skillLevel(profile, skill.id),
    sessions: profile?.skills[skill.id]?.sessions ?? 0,
  }));
}

/* ------------------------------ a session's result ------------------------------ */

export interface LoadedSession {
  session: EuSessionRow;
  responses: EuResponseRow[];
  evaluations: EuEvaluationRow[];
  reviews: EuReviewRow[];
  /** Whether the content behind each response was approved by a person, by response id. */
  approved: Map<string, boolean>;
  result: SessionResult;
}

/** Whether a set (and, for Part C, its clip) was approved by a person and may count in a scored simulation. */
function approvedContent(set: EuQuestionSetRow | undefined, videos: ReadonlyMap<string, EuVideoRow>): boolean {
  if (!set || set.review_status !== "approved" || !questionSetUsable(set, "exam")) return false;
  if (set.part !== "C") return true;
  const video = set.video_id ? videos.get(set.video_id) : undefined;
  return !!video && videoUsable(video, "exam");
}

/**
 * Whether the content behind each response (its set and, for Part C, its
 * clip) was approved by a person and may count in a scored simulation.
 * Two reads, however many responses.
 */
export async function contentApproval(store: EuStore, responses: readonly EuResponseRow[]): Promise<Map<string, boolean>> {
  const approved = new Map<string, boolean>();
  if (responses.length === 0) return approved;
  const sets = await store.find("eu_question_sets", { anyOf: { column: "id", values: [...new Set(responses.map((r) => r.question_set_id))] } });
  const videoIds = [...new Set(sets.filter((set) => set.part === "C" && set.video_id).map((set) => set.video_id as string))];
  const videos = videoIds.length === 0 ? [] : await store.find("eu_videos", { anyOf: { column: "id", values: videoIds } });
  const setById = new Map(sets.map((set) => [set.id, set]));
  const videoById = new Map(videos.map((video) => [video.id, video]));
  for (const response of responses) approved.set(response.id, approvedContent(setById.get(response.question_set_id), videoById));
  return approved;
}

/**
 * Everything the results of several sessions rest on, and the results, in
 * the order the sessions were given. A fixed number of reads, however many
 * sessions: a list of sessions never costs a query per session. `responses`,
 * when the caller already read them, must hold every response of these
 * sessions.
 */
export async function loadSessionResults(store: EuStore, sessions: readonly EuSessionRow[], responses?: readonly EuResponseRow[]): Promise<LoadedSession[]> {
  if (sessions.length === 0) return [];
  const sessionIds = new Set(sessions.map((session) => session.id));
  const rows = (responses ?? (await store.find("eu_responses", { anyOf: { column: "session_id", values: [...sessionIds] }, orderBy: "created_at" }))).filter((r) =>
    sessionIds.has(r.session_id),
  );
  const ids = rows.map((r) => r.id);
  const evaluations = ids.length === 0 ? [] : await store.find("eu_evaluations", { anyOf: { column: "response_id", values: ids } });
  // Reviews in the order they were written: `latestReview` breaks a tie of times by it.
  const reviews = ids.length === 0 ? [] : await store.find("eu_reviews", { anyOf: { column: "response_id", values: ids } });
  const approved = await contentApproval(store, rows);
  return sessions.map((session) => {
    const own = rows.filter((r) => r.session_id === session.id);
    const ownIds = new Set(own.map((r) => r.id));
    const ownEvaluations = evaluations.filter((e) => ownIds.has(e.response_id));
    const ownReviews = reviews.filter((r) => ownIds.has(r.response_id));
    const ownApproved = new Map(own.map((r) => [r.id, approved.get(r.id) === true]));
    const result = buildSessionResult({ session, responses: own, evaluations: ownEvaluations, reviews: ownReviews, contentApproved: (response) => ownApproved.get(response.id) === true });
    return { session, responses: own, evaluations: ownEvaluations, reviews: ownReviews, approved: ownApproved, result };
  });
}

/** Everything a session's result rests on, and the result. */
export async function loadSessionResult(store: EuStore, session: EuSessionRow): Promise<LoadedSession> {
  const [loaded] = await loadSessionResults(store, [session]);
  return loaded;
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

/* ------------------------------ the rest ------------------------------ */

/**
 * Whether Aria can speak live: the mode allows it, the student has AI
 * consent on record and read the current notice (which names the voice's
 * provider), and a voice provider is configured.
 */
export function liveVoiceView(mode: SessionMode | null, consent: ConsentState, services: Pick<EuServices, "voice">): LiveVoiceView {
  const engine = services.voice ? services.voice.engine : null;
  if (mode !== null && !modePolicy(mode).liveVoice) return { available: false, reason: "exam_mode", engine: null };
  if (consent.ai !== "granted") return { available: false, reason: "no_ai_consent", engine };
  if (!mayUseAi(consent)) return { available: false, reason: "notice_not_read", engine };
  if (!services.voice) return { available: false, reason: "not_configured", engine };
  return { available: true, reason: null, engine };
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
    clip_captions: !!student && student.accommodations.clip_captions === true,
  };
}
