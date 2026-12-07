/**
 * What a session's results are, for every screen that shows them.
 *
 * The engine knows numbers. This module knows what the numbers may be
 * called. A result is a "full simulation" only when the session was a
 * simulation in exam mode, all four responses have a number, and every
 * piece of content behind them was approved by a person. Anything less is
 * shown part by part, with no exam total.
 *
 * Until the assessment has been calibrated against human raters, nothing
 * here is an official grade: `standing` is a practice score, a preliminary
 * assessment, or a teacher-reviewed assessment, never more.
 */
import { getRubric } from "./rubric-registry.ts";
import { combineExam, displayScore, type ResponseScore, type ResponseStatus } from "./scoring.ts";
import type { AssistanceLevel, EuEvaluationRow, EuResponseRow, EuReviewRow, EuSessionRow } from "./tables.ts";
import { PART_OF_RESPONSE, RESPONSE_KEYS, type ExamPart, type ResponseKey } from "./types.ts";

export type ResultKind = "practice" | "partial_simulation" | "full_simulation" | "not_eligible";
export type ResultStanding = "practice_score" | "preliminary_assessment" | "teacher_reviewed";

export interface ResponseResult {
  response: ResponseKey;
  part: ExamPart;
  responseId: string;
  /** "pending": recorded and waiting for its evaluation. */
  status: ResponseStatus | "pending";
  /** The score in force: a teacher's adjusted score when there is one, the evaluation's otherwise. */
  score: ResponseScore | null;
  source: "evaluation" | "teacher" | null;
  /** A teacher approved, adjusted or assessed this response. */
  reviewed: boolean;
  /** A teacher sent it back: the automatic score is not in force. */
  returned: boolean;
  assistance: AssistanceLevel;
  contentApproved: boolean;
  /** Whole number for display, when there is a score. */
  display: number | null;
}

export interface SessionResult {
  sessionId: string;
  rubricId: string;
  kind: ResultKind;
  standing: ResultStanding;
  /** The exam total, only for a full simulation. */
  total: number | null;
  totalDisplay: number | null;
  /** Why there is no total (codes), empty for a full simulation. */
  withheld: string[];
  responses: ResponseResult[];
  assessedPoints: number;
  assessedOutOf: number;
}

export interface SessionResultInput {
  session: Pick<EuSessionRow, "id" | "mode" | "kind" | "rubric_id" | "form">;
  /** The responses of the session (all attempts). */
  responses: EuResponseRow[];
  /** Evaluations of those responses. */
  evaluations: EuEvaluationRow[];
  /** Reviews of those responses, any order. */
  reviews: EuReviewRow[];
  /** Whether the content behind a response (its set and, for Part C, its clip) was approved by a person. */
  contentApproved: (response: EuResponseRow) => boolean;
}

function latestAttempt(responses: EuResponseRow[]): Map<ResponseKey, EuResponseRow> {
  const out = new Map<ResponseKey, EuResponseRow>();
  for (const response of responses) {
    const current = out.get(response.response_key);
    if (!current || response.attempt > current.attempt) out.set(response.response_key, response);
  }
  return out;
}

/**
 * The latest review of a response, of any evaluation: the one rule for "the
 * teacher's last word". Two reviews with the same time: the one written
 * last (rows come in the order they were written).
 */
export function latestReview(reviews: readonly EuReviewRow[], responseId: string): EuReviewRow | null {
  let latest: EuReviewRow | null = null;
  for (const review of reviews) {
    if (review.response_id !== responseId) continue;
    if (!latest || review.created_at >= latest.created_at) latest = review;
  }
  return latest;
}

export function buildSessionResult(input: SessionResultInput): SessionResult {
  const rubric = getRubric(input.session.rubric_id);
  const attempts = latestAttempt(input.responses);
  const responses: ResponseResult[] = [];
  const inForce: Partial<Record<ResponseKey, ResponseScore>> = {};

  for (const key of RESPONSE_KEYS) {
    const row = attempts.get(key);
    if (!row) continue;
    const evaluation = input.evaluations.find((e) => e.id === row.current_evaluation_id) ?? null;
    const review = latestReview(input.reviews, row.id);
    const reviewApplies = review !== null && evaluation !== null && review.evaluation_id === evaluation.id;
    let score: ResponseScore | null = evaluation ? evaluation.score : null;
    let source: ResponseResult["source"] = evaluation ? "evaluation" : null;
    let reviewed = false;
    let returned = false;
    if (reviewApplies && review) {
      if ((review.decision === "adjusted" || review.decision === "assessed") && review.score) {
        score = review.score;
        source = "teacher";
        reviewed = true;
      } else if (review.decision === "approved") {
        reviewed = true;
      } else if (review.decision === "returned") {
        returned = true;
      }
    }
    // A returned evaluation is not in force: the response waits for a new one or for the teacher's grades.
    const effective = returned ? null : score;
    if (effective) inForce[key] = effective;
    responses.push({
      response: key,
      part: PART_OF_RESPONSE[key],
      responseId: row.id,
      status: returned ? "needs_review" : effective ? effective.status : "pending",
      score: effective,
      source: returned ? null : source,
      reviewed,
      returned,
      assistance: row.assistance.level,
      contentApproved: input.contentApproved(row),
      display: effective && effective.final !== null ? displayScore(effective.final) : null,
    });
  }

  const exam = combineExam(rubric, inForce);
  const isSimulation = input.session.kind === "simulation" && input.session.mode === "exam";
  const withheld: string[] = [];
  let kind: ResultKind = "practice";
  if (isSimulation) {
    if (exam.kind === "not_eligible") {
      kind = "not_eligible";
      withheld.push("part_c_not_answered");
    } else {
      if (exam.kind !== "full") withheld.push("responses_without_a_score");
      if (responses.some((r) => !r.contentApproved)) withheld.push("content_not_approved");
      kind = withheld.length === 0 ? "full_simulation" : "partial_simulation";
    }
  } else {
    withheld.push("not_a_simulation");
  }

  const allReviewed = responses.length > 0 && responses.every((r) => r.reviewed);
  const standing: ResultStanding = allReviewed ? "teacher_reviewed" : isSimulation ? "preliminary_assessment" : "practice_score";
  const total = kind === "full_simulation" ? exam.total : null;

  return {
    sessionId: input.session.id,
    rubricId: rubric.id,
    kind,
    standing,
    total,
    totalDisplay: total === null ? null : displayScore(total),
    withheld,
    responses,
    assessedPoints: exam.assessedPoints,
    assessedOutOf: exam.assessedOutOf,
  };
}
