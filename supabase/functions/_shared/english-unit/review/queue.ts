/**
 * The review queue: which answers wait for a teacher, and why.
 *
 * Four reasons, as codes:
 *   needs_review                  no score stands behind the answer yet: a
 *                                 fact was missing, two evaluations disagreed,
 *                                 a zero was only proposed, no automatic
 *                                 assessment ran, or a teacher sent it back
 *   student_requested             the student asked for a person to look, and
 *                                 nobody has decided on the evaluation in
 *                                 force since she asked
 *   simulation_awaiting_approval  an answer of a completed simulation has a
 *                                 score in force that no teacher has looked at
 *   not_evaluated                 the answer was submitted and its assessment
 *                                 is not on its way: nobody asked for it, or
 *                                 the run died (`evaluationStalled`); the
 *                                 teacher starts it (`teacher.evaluation_rerun`)
 *
 * A scored practice answer with nothing flagged is not in the queue: practice
 * does not wait for anyone.
 *
 * Only the attempt that counts is listed (the latest attempt of a response
 * in its session), the same attempt the results show.
 */
import type { EuStore } from "../store.ts";
import type { EuResponseRow, EuReviewRow, EuSessionRow, IsoTime } from "../tables.ts";
import { evaluationStalled } from "../usecases/evaluation.ts";

export const QUEUE_REASONS = ["needs_review", "student_requested", "simulation_awaiting_approval", "not_evaluated"] as const;
export type QueueReason = (typeof QUEUE_REASONS)[number];

/** The most items one call of the queue returns (newest first). */
export const REVIEW_QUEUE_LIMIT = 200;

export interface QueueEntry {
  response: EuResponseRow;
  session: EuSessionRow;
  reasons: QueueReason[];
}

/** Why one response waits for a teacher. Empty means it does not. `reviews` may hold reviews of other responses. */
export function queueReasons(response: EuResponseRow, session: Pick<EuSessionRow, "kind" | "status" | "mode">, reviews: readonly EuReviewRow[], now: IsoTime): QueueReason[] {
  // A review speaks about one evaluation. Reviews of an earlier evaluation say nothing about the one in force.
  const onCurrent = reviews.filter((review) => review.response_id === response.id && review.evaluation_id === response.current_evaluation_id);
  const reasons: QueueReason[] = [];
  if (response.status === "needs_review") reasons.push("needs_review");
  const asked = response.review_requested;
  if (asked && !onCurrent.some((review) => review.created_at >= asked.at)) reasons.push("student_requested");
  const scoreInForce = response.status === "evaluated" && response.current_evaluation_id !== null;
  if (session.kind === "simulation" && session.status === "completed" && scoreInForce && onCurrent.length === 0) reasons.push("simulation_awaiting_approval");
  if (evaluationStalled(response, session, now)) reasons.push("not_evaluated");
  return reasons;
}

/** The attempt of each response that counts: the latest one in its session. */
function latestAttempts(responses: readonly EuResponseRow[]): EuResponseRow[] {
  const latest = new Map<string, EuResponseRow>();
  for (const response of responses) {
    const slot = `${response.session_id}:${response.response_key}`;
    const current = latest.get(slot);
    if (!current || response.attempt > current.attempt) latest.set(slot, response);
  }
  return [...latest.values()];
}

function waitingSince(entry: QueueEntry): string {
  return entry.response.submitted_at ?? entry.response.created_at;
}

/**
 * Everything that waits for a teacher among the given students' answers,
 * newest first. The caller decides whose students these are (the scope
 * rule lives in `api/scope.ts`) and how many items it shows.
 *
 * A caller that already read every response and every session of these
 * students (a class screen does) passes them as `loaded`, and only the
 * reviews are read here.
 */
export async function loadReviewQueue(
  store: EuStore,
  studentIds: readonly string[],
  now: IsoTime,
  loaded?: { responses: readonly EuResponseRow[]; sessions: readonly EuSessionRow[] },
): Promise<QueueEntry[]> {
  if (studentIds.length === 0) return [];
  const students = { column: "student_id", values: studentIds } as const;
  const responses = latestAttempts(loaded ? loaded.responses : await store.find("eu_responses", { anyOf: students }));
  const sessions = new Map<string, EuSessionRow>();
  if (loaded) {
    for (const session of loaded.sessions) sessions.set(session.id, session);
  } else {
    for (const session of await store.find("eu_sessions", { where: { kind: "simulation", status: "completed" }, anyOf: students })) sessions.set(session.id, session);
  }
  const completedSimulations = new Set([...sessions.values()].filter((session) => session.kind === "simulation" && session.status === "completed").map((session) => session.id));

  const candidates = responses.filter(
    (response) =>
      response.status === "needs_review" ||
      response.status === "submitted" ||
      response.status === "evaluating" ||
      response.review_requested !== null ||
      (response.status === "evaluated" && completedSimulations.has(response.session_id)),
  );
  if (candidates.length === 0) return [];

  const unknown = [...new Set(candidates.map((response) => response.session_id).filter((id) => !sessions.has(id)))];
  if (unknown.length > 0) {
    for (const session of await store.find("eu_sessions", { anyOf: { column: "id", values: unknown } })) sessions.set(session.id, session);
  }
  const reviews = await store.find("eu_reviews", { anyOf: { column: "response_id", values: candidates.map((response) => response.id) } });

  const entries: QueueEntry[] = [];
  for (const response of candidates) {
    const session = sessions.get(response.session_id);
    if (!session) continue;
    const reasons = queueReasons(response, session, reviews, now);
    if (reasons.length > 0) entries.push({ response, session, reasons });
  }
  entries.sort((a, b) => {
    const x = waitingSince(a);
    const y = waitingSince(b);
    if (x !== y) return x < y ? 1 : -1;
    return a.response.id < b.response.id ? 1 : -1;
  });
  return entries;
}
