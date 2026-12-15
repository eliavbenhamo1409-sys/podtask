/**
 * A teacher's decision on an evaluation.
 *
 * A review never changes an evaluation: it is a new row next to it
 * (`eu_reviews`, append-only), and it speaks about exactly one evaluation.
 * When a newer evaluation takes its place the review no longer applies, so a
 * decision made on a stale screen is refused (`evaluation_changed`).
 *
 * The four decisions:
 *   approved   the evaluation's score stands
 *   adjusted   the teacher changed grades or facts of a scored evaluation
 *              (a reason is required)
 *   assessed   the evaluation carried no score and the teacher graded the
 *              answer from the recording
 *   returned   sent back; nothing is in force until a new evaluation or a
 *              teacher's assessment (a reason is required)
 *
 * A teacher supplies grades and facts. She never supplies a score: the
 * number is computed by the same engine, from the same rubric version, with
 * the same official weights and deductions as an automatic evaluation.
 * Weights and deduction rules are not part of the input at all; anything of
 * the kind that is sent is dropped by the validator.
 */
import { integer, list, number, object, oneOf, optional, text, uuid } from "../api/validate.ts";
import type { ReviewDecideInput } from "../api/types.ts";
import { buildSessionResult, type ResponseResult } from "../results.ts";
import { getRubric, ZERO_CONDITION_KEYS, type RubricVersion, type ZeroConditionKey } from "../rubric-registry.ts";
import { QUESTIONS_PER_SET, scoreResponse, type ResponseScore } from "../scoring.ts";
import { conflict, invalid, type EuStore } from "../store.ts";
import type { EuEvaluationRow, EuResponseRow, EuReviewRow, EuSessionRow } from "../tables.ts";
import { CRITERION_KEYS, type CriterionKey, type ResponseKey } from "../types.ts";
import { contentApproval } from "../views/shared.ts";

export const REVIEW_DECISIONS = ["approved", "adjusted", "assessed", "returned"] as const satisfies ReadonlyArray<EuReviewRow["decision"]>;

/** A reason has to say something. The same minimum for "adjusted" and "returned". */
export const REVIEW_REASON_MIN = 10;

/** A sanity bound on a length a teacher types, in seconds. Not a rule of the exam. */
const STATED_LENGTH_MAX_SECONDS = 3600;

type ReviewFacts = NonNullable<EuReviewRow["facts"]>;

/* ------------------------------ input ------------------------------ */

function readCriteria(value: unknown): Record<CriterionKey, number> {
  const raw = object(value, "criteria");
  const out = {} as Record<CriterionKey, number>;
  // Exactly the four criteria, as whole grades. Nothing else in the object is read.
  for (const key of CRITERION_KEYS) out[key] = integer(raw[key], `criteria_${key}`, { min: 0, max: 100 });
  return out;
}

function readZeroConditions(value: unknown, field: string): ZeroConditionKey[] {
  return [...new Set(list(value, field, (item) => oneOf(item, field, ZERO_CONDITION_KEYS), { max: 20 }))];
}

function readFacts(value: unknown): ReviewFacts | undefined {
  const raw = object(value, "facts");
  const facts: ReviewFacts = {};
  const length = optional(raw.length_seconds, (v) => number(v, "facts_length_seconds", { min: 0, max: STATED_LENGTH_MAX_SECONDS }));
  if (length !== undefined) facts.length_seconds = length;
  const answered = optional(raw.questions_answered, (v) => integer(v, "facts_questions_answered", { min: 0, max: QUESTIONS_PER_SET }));
  if (answered !== undefined) facts.questions_answered = answered;
  const confirmed = optional(raw.confirmed_zero, (v) => readZeroConditions(v, "facts_confirmed_zero"));
  if (confirmed && confirmed.length > 0) facts.confirmed_zero = confirmed;
  const rejected = optional(raw.rejected_zero, (v) => readZeroConditions(v, "facts_rejected_zero"));
  if (rejected && rejected.length > 0) facts.rejected_zero = rejected;
  return Object.keys(facts).length > 0 ? facts : undefined;
}

/** Raw JSON to a review decision. Checks everything that can be checked without the evaluation. */
export function readReviewInput(value: unknown): ReviewDecideInput {
  const raw = object(value);
  const decision = oneOf(raw.decision, "decision", REVIEW_DECISIONS);
  const input: ReviewDecideInput = { response_id: uuid(raw.response_id, "response_id"), evaluation_id: uuid(raw.evaluation_id, "evaluation_id"), decision };
  const criteria = optional(raw.criteria, readCriteria);
  const facts = optional(raw.facts, readFacts);
  const reason = optional(raw.reason, (v) => text(v, "reason", { max: 2000 }));
  if (criteria) input.criteria = criteria;
  if (facts) input.facts = facts;
  if (reason) input.reason = reason;

  const changes = criteria !== undefined || facts !== undefined;
  // A confirmed zero condition decides the answer on its own: the engine reads no grade after it.
  const confirmsZero = (facts?.confirmed_zero ?? []).length > 0;
  if ((decision === "approved" || decision === "returned") && changes) throw invalid(`${decision}_takes_no_changes`);
  if (decision === "adjusted" && !changes) throw invalid("adjustment_needs_a_change");
  if (decision === "assessed" && !confirmsZero) {
    if (!criteria) throw invalid("criteria_needed");
    if (facts?.questions_answered === undefined) throw invalid("questions_answered_needed");
  }
  if ((decision === "adjusted" || decision === "returned") && (reason ?? "").length < REVIEW_REASON_MIN) throw invalid("reason_too_short");
  return input;
}

/* ------------------------------ the engine, for a teacher ------------------------------ */

/** Why the engine produced no number, as the fact the teacher still has to supply. */
function missingFact(flags: readonly string[]): string {
  if (flags.some((flag) => flag.startsWith("criterion_not_assessed:"))) return "criteria_needed";
  if (flags.includes("coverage_unknown")) return "questions_answered_needed";
  if (flags.includes("length_unknown")) return "length_needed";
  return "review_incomplete";
}

/**
 * The facts a teacher's score rests on: what she stated, else what the
 * evaluation found. The length is the one code measured, never a guess.
 * The learning profile reads the facts of a reviewed answer through this
 * same rule (`memory/evidence.ts`).
 */
export function reviewedFacts(
  evaluation: Pick<EuEvaluationRow, "audio" | "coverage">,
  facts: ReviewFacts | null,
): { lengthSeconds: number | null; questionsAnswered: number | null } {
  return {
    lengthSeconds: facts?.length_seconds ?? evaluation.audio.answer_seconds,
    questionsAnswered: facts?.questions_answered ?? evaluation.coverage?.questions_answered ?? null,
  };
}

/**
 * The engine's output for a teacher's grades and facts on one evaluation.
 *
 * What the teacher did not state comes from the evaluation: the length code
 * measured, the coverage it found, and (for an adjustment) the grades that
 * were in force. Every zero condition the evaluation proposed has to be
 * confirmed or rejected. Throws `invalid(...)` naming the fact that is
 * missing; never returns a result without a number.
 */
export function scoreReview(
  rubric: RubricVersion,
  response: ResponseKey,
  evaluation: Pick<EuEvaluationRow, "audio" | "coverage" | "proposed_zero" | "score">,
  input: Pick<ReviewDecideInput, "criteria" | "facts">,
): ResponseScore {
  const facts: ReviewFacts = input.facts ?? {};
  const confirmed = facts.confirmed_zero ?? [];
  const rejected = facts.rejected_zero ?? [];
  if (confirmed.some((condition) => rejected.includes(condition))) throw invalid("zero_condition_both_ways");
  if (confirmed.some((condition) => !rubric.deductions.zeroConditions.includes(condition))) throw invalid("zero_condition_unknown");
  if (evaluation.proposed_zero.some((condition) => !confirmed.includes(condition) && !rejected.includes(condition))) throw invalid("zero_condition_undecided");

  const { lengthSeconds, questionsAnswered } = reviewedFacts(evaluation, facts);
  if (lengthSeconds === null && confirmed.length === 0) throw invalid("length_needed");

  // The teacher's grades, else the grades the evaluation's score was computed from. A zero has no grades behind it.
  const criteria = {} as Record<CriterionKey, number | null>;
  for (const key of CRITERION_KEYS) {
    criteria[key] = input.criteria ? input.criteria[key] : evaluation.score.status === "scored" ? evaluation.score.criteria[key].score : null;
  }

  const score = scoreResponse(rubric, {
    response,
    // The teacher listened to a recording: what the engine is asked about is that recording.
    availability: "recorded",
    lengthSeconds,
    questionsAnswered,
    criteria,
    confirmedZeroConditions: confirmed,
  });
  if (score.status !== "scored" && score.status !== "zero") throw invalid(missingFact(score.reviewFlags));
  return score;
}

/* ------------------------------ what is in force ------------------------------ */

/** The result of one response on its own, by the one rule every screen uses (`results.ts`). */
function resultOf(session: EuSessionRow, response: EuResponseRow, evaluation: EuEvaluationRow | null, reviews: readonly EuReviewRow[], approved: boolean): ResponseResult | null {
  const result = buildSessionResult({
    session,
    responses: [response],
    evaluations: evaluation ? [evaluation] : [],
    reviews: [...reviews],
    contentApproved: () => approved,
  });
  return result.responses[0] ?? null;
}

/** What is in force for one response right now: the evaluation's score, a teacher's, or nothing. */
export async function responseInForce(store: EuStore, session: EuSessionRow, response: EuResponseRow): Promise<ResponseResult | null> {
  const evaluation = response.current_evaluation_id ? await store.get("eu_evaluations", response.current_evaluation_id) : null;
  const reviews = await store.find("eu_reviews", { where: { response_id: response.id } });
  const approved = (await contentApproval(store, [response])).get(response.id) === true;
  return resultOf(session, response, evaluation, reviews, approved);
}

/* ------------------------------ the decision ------------------------------ */

export interface ReviewOutcome {
  review: EuReviewRow;
  /** The response after the decision. */
  response: EuResponseRow;
  /** The grade in force for the response before and after the decision (0..100), null when none. */
  before: number | null;
  after: number | null;
}

/**
 * Records a teacher's decision. The caller has already proved that the
 * reviewer may reach the response (`teacherResponse`).
 *
 * Writes one review row and the response's status, nothing else. The
 * evaluation row is never touched.
 */
export async function decideReview(
  store: EuStore,
  reviewerId: string,
  target: { response: EuResponseRow; session: EuSessionRow },
  input: ReviewDecideInput,
): Promise<ReviewOutcome> {
  const { response, session } = target;
  if (response.current_evaluation_id !== input.evaluation_id) throw conflict("evaluation_changed");
  // A new evaluation is being produced right now: whatever is decided here would be about the old one.
  if (response.status === "evaluating") throw conflict("evaluation_running");
  const evaluation = await store.get("eu_evaluations", input.evaluation_id);
  if (!evaluation || evaluation.response_id !== response.id) throw conflict("evaluation_changed");

  const hasScore = evaluation.score.status === "scored" || evaluation.score.status === "zero";
  if ((input.decision === "approved" || input.decision === "adjusted") && !hasScore) throw invalid("evaluation_has_no_score");
  if (input.decision === "assessed" && hasScore) throw invalid("evaluation_has_a_score");

  let score: ResponseScore | null = null;
  if (input.decision === "adjusted" || input.decision === "assessed") {
    // A teacher's grades rest on listening. With no recording there is nothing to grade.
    if (response.files.length === 0) throw invalid("no_recording_to_assess");
    score = scoreReview(getRubric(session.rubric_id), response.response_key, evaluation, input);
  }

  const earlier = await store.find("eu_reviews", { where: { response_id: response.id } });
  const before = resultOf(session, response, evaluation, earlier, false)?.score?.final ?? null;

  // The status first, and only if the evaluation is still the one in force: a re-run that got in between wins.
  const status: EuResponseRow["status"] = input.decision === "returned" ? "needs_review" : "evaluated";
  const still = { status: response.status, current_evaluation_id: evaluation.id };
  const updated = await store.update("eu_responses", response.id, { status }, still);
  if (!updated) throw conflict("evaluation_changed");

  let review: EuReviewRow;
  try {
    review = await store.insert("eu_reviews", {
      id: store.newId(),
      response_id: response.id,
      evaluation_id: evaluation.id,
      student_id: response.student_id,
      reviewer_id: reviewerId,
      decision: input.decision,
      // Exactly what the teacher sent. The grades the engine used are in `score`.
      criteria: score ? input.criteria ?? null : null,
      facts: score ? input.facts ?? null : null,
      score,
      reason: input.reason ?? null,
      created_at: store.now(),
    });
  } catch (error) {
    // No review was written: give the response its status back.
    await store.update("eu_responses", response.id, { status: response.status }, { status, current_evaluation_id: evaluation.id });
    throw error;
  }

  const after = resultOf(session, updated, evaluation, [...earlier, review], false)?.score?.final ?? null;
  return { review, response: updated, before, after };
}
