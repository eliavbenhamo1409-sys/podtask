/**
 * The results screen of a session, as a student sees it.
 *
 * Built from `loadSessionResult`, the same reading of a session that the
 * history, the teacher's list and the review screen use, so that they cannot
 * disagree about a score.
 *
 * What is held back:
 *  - An exam that is still running shows nothing at all.
 *  - A learning session is never scored, so it shows no answers: only what
 *    to practise next.
 *  - A number appears only for an answer that has one in force. An answer
 *    that waits for a teacher shows no automatic criterion grades, and a
 *    zero given by an official rule shows the rule, not rubric descriptors.
 *  - Of an evaluation's evidence only quotes that code located in the
 *    student's own words are shown. When a teacher's score is in force the
 *    evaluation's reasons are not shown next to it.
 *  - Feedback only when the mode's policy allows it now.
 * An answer key, the written support and a clip's analysis are never here:
 * the view is built field by field.
 */
import type { CriterionView, DeductionView, FeedbackView, ResponseResultView, ResponseState, ResultsView, SetPromptView } from "../api/types.ts";
import { learnerSkill } from "../memory/skills.ts";
import { modePolicy } from "../modes.ts";
import { buildSessionResult, type ResponseResult, type SessionResult } from "../results.ts";
import { getRubric, type RubricVersion } from "../rubric-registry.ts";
import { RESPONSE_POINTS } from "../scoring.ts";
import type { EuStore } from "../store.ts";
import type { EuEvaluationRow, EuFeedbackRow, EuResponseRow, EuReviewRow, EuSessionRow } from "../tables.ts";
import { CRITERION_KEYS, PART_OF_RESPONSE, type ExamPart, type ResponseKey } from "../types.ts";
import { evaluationRetryable } from "../usecases/evaluation.ts";
import { loadSessionResult, sessionPart } from "../views/shared.ts";
import { isPracticeMaterial, loadFormContent } from "./form.ts";
import { sessionEnded } from "./rules.ts";
import { mayShowPrompt, promptView } from "./view.ts";

/** Results may be shown: always in learning and practice, and for an exam only once it has ended. */
export function resultsVisible(session: Pick<EuSessionRow, "mode" | "status">): boolean {
  return modePolicy(session.mode).feedback !== "after_session" || sessionEnded(session);
}

/** Feedback may be shown now, by the mode's policy. */
function feedbackAllowed(session: Pick<EuSessionRow, "mode" | "status">): boolean {
  const when = modePolicy(session.mode).feedback;
  return when === "after_answer" || (when === "after_session" && sessionEnded(session));
}

function stateOf(status: ResponseResult["status"]): ResponseState {
  switch (status) {
    case "scored":
      return "scored";
    case "zero":
      return "zero";
    case "not_assessed":
      return "not_assessed";
    case "needs_review":
      return "awaiting_teacher";
    case "pending":
      return "pending";
  }
}

function criteriaOf(rubric: RubricVersion, result: ResponseResult, evaluation: EuEvaluationRow | null): CriterionView[] | null {
  const score = result.score;
  if (!score || score.status !== "scored") return null;
  // The reasons belong to the evaluation. Next to a teacher's own grades they would explain a number they did not produce.
  const findings = result.source === "evaluation" && evaluation ? evaluation.criteria : null;
  return CRITERION_KEYS.map((key) => {
    const given = score.criteria[key];
    const finding = findings ? findings[key] : null;
    return {
      key,
      weight: rubric.criteria[key].weightPercent,
      score: given.score,
      band: given.band,
      descriptor: given.band ? [...rubric.criteria[key].descriptors[given.band].points] : [],
      rationale: finding ? finding.rationale : "",
      evidence: finding ? finding.evidence.filter((quote) => quote.verified).map((quote) => quote.quote) : [],
    };
  });
}

function deductionsOf(result: ResponseResult): DeductionView[] {
  if (!result.score) return [];
  return result.score.deductions.map((deduction) => ({ rule: deduction.rule, scope: deduction.scope, percent: deduction.percent, source: deduction.citation }));
}

function feedbackView(row: EuFeedbackRow): FeedbackView {
  return {
    language: row.language,
    strengths: row.strengths.map((point) => ({ skill: point.skill, text: point.text, quote: point.quote })),
    focuses: row.focuses.map((point) => ({ skill: point.skill, text: point.text, quote: point.quote })),
    example: row.example ? { instead_of: row.example.instead_of, try: row.example.try } : null,
    next_action: { text: row.next_action.text, skill: row.next_action.skill },
  };
}

/** The review a score rests on: the latest one of the response, when it is about the evaluation in force. */
function reviewInForce(reviews: readonly EuReviewRow[], row: EuResponseRow): EuReviewRow | null {
  let latest: EuReviewRow | null = null;
  for (const review of reviews) {
    if (review.response_id !== row.id) continue;
    if (!latest || review.created_at > latest.created_at) latest = review;
  }
  return latest && latest.evaluation_id === row.current_evaluation_id ? latest : null;
}

function latestBy<T extends { created_at: string }>(rows: readonly T[]): T | null {
  let latest: T | null = null;
  for (const row of rows) if (!latest || row.created_at > latest.created_at) latest = row;
  return latest;
}

function nothingToShow(session: EuSessionRow): ResultsView {
  return {
    session: header(session),
    visible: false,
    kind: session.kind === "simulation" ? "partial_simulation" : "practice",
    standing: session.kind === "simulation" ? "preliminary_assessment" : "practice_score",
    total: null,
    withheld: [],
    assessed_points: 0,
    assessed_out_of: 0,
    practice_material: false,
    responses: [],
    next: { part: null, skill: null, statement: null },
  };
}

function header(session: EuSessionRow): ResultsView["session"] {
  return {
    id: session.id,
    kind: session.kind,
    mode: session.mode,
    unit_level: session.unit_level,
    part: sessionPart(session),
    ended_at: session.ended_at,
    goal: session.goal,
  };
}

export async function buildResultsView(store: EuStore, session: EuSessionRow): Promise<ResultsView> {
  if (!resultsVisible(session)) return nothingToShow(session);

  const policy = modePolicy(session.mode);
  const loaded = await loadSessionResult(store, session);
  // An answer that is still open (a new attempt being recorded) is not a result yet: the last submitted attempt stands meanwhile.
  const submitted = loaded.responses.filter((row) => row.status !== "open");
  const result: SessionResult =
    submitted.length === loaded.responses.length
      ? loaded.result
      : buildSessionResult({
          session,
          responses: submitted,
          evaluations: loaded.evaluations,
          reviews: loaded.reviews,
          contentApproved: (row) => loaded.approved.get(row.id) === true,
        });

  const content = await loadFormContent(store, session.form);
  const rubric = getRubric(session.rubric_id);
  const showFeedback = feedbackAllowed(session);
  const feedbackRows = showFeedback && policy.assessed ? await store.find("eu_feedback", { where: { session_id: session.id } }) : [];

  const responses: ResponseResultView[] = [];
  let latestFeedback: { row: EuFeedbackRow; response: ResponseKey } | null = null;

  // Learning is never scored: its results screen lists no answers.
  for (const item of policy.assessed ? result.responses : []) {
    const row = submitted.find((r) => r.id === item.responseId);
    if (!row) continue;
    const evaluation = row.current_evaluation_id ? (loaded.evaluations.find((e) => e.id === row.current_evaluation_id) ?? null) : null;
    const review = reviewInForce(loaded.reviews, row);
    // Feedback speaks about one evaluation: shown while that evaluation's own result is in force, never beside a teacher's.
    const feedback = item.source === "evaluation" && row.current_evaluation_id !== null ? latestBy(feedbackRows.filter((f) => f.evaluation_id === row.current_evaluation_id)) : null;
    if (feedback && (!latestFeedback || feedback.created_at > latestFeedback.row.created_at)) latestFeedback = { row: feedback, response: item.response };

    const setRow = content.sets.get(row.question_set_id) ?? (await store.get("eu_question_sets", row.question_set_id));
    // A set that was removed, or withdrawn into the confidential bank, leaves its place without its text.
    const set: SetPromptView =
      setRow && mayShowPrompt(setRow, session.mode)
        ? promptView(setRow, session.mode)
        : { set_id: row.question_set_id, intro: "", questions: ["", ""], keywords: null, topic: null, sensitive: false };

    responses.push({
      response: item.response,
      part: item.part,
      response_id: row.id,
      state: stateOf(item.status),
      display: item.display,
      points: item.score ? item.score.points : null,
      max_points: item.score ? item.score.maxPoints : RESPONSE_POINTS,
      set,
      answer_seconds: evaluation ? evaluation.audio.answer_seconds : null,
      criteria: criteriaOf(rubric, item, evaluation),
      deductions: deductionsOf(item),
      zero_reasons: item.score ? [...item.score.zeroReasons] : [],
      flags: item.score ? [...item.score.reviewFlags] : [],
      feedback: feedback ? feedbackView(feedback) : null,
      transcript:
        evaluation && evaluation.transcript.length > 0
          ? evaluation.transcript.map((segment) => ({ id: segment.id, from: segment.from, to: segment.to, text: segment.text }))
          : null,
      source: item.source,
      teacher: review ? { decision: review.decision, reason: review.reason, at: review.created_at } : null,
      assistance: item.assistance,
      review_requested: row.review_requested !== null,
      can_request_review: row.current_evaluation_id !== null && row.review_requested === null,
      // "evaluating" is included: a claim left behind by a worker that died is taken over when asked again.
      // So is an evaluation that only says a service failed, while automatic runs are left.
      needs_evaluation:
        (row.current_evaluation_id === null && (row.status === "submitted" || row.status === "evaluating")) ||
        evaluationRetryable(evaluation, loaded.evaluations.filter((e) => e.response_id === row.id).length),
    });
  }

  return {
    session: header(session),
    visible: true,
    kind: result.kind,
    standing: result.standing,
    total: result.totalDisplay,
    withheld: [...result.withheld],
    assessed_points: result.assessedPoints,
    assessed_out_of: result.assessedOutOf,
    practice_material: isPracticeMaterial(session.form, content),
    responses,
    next: nextStep(session, latestFeedback),
  };
}

/** What to practise next: the skill the latest feedback points at, else the session's own goal. */
function nextStep(session: EuSessionRow, feedback: { row: EuFeedbackRow; response: ResponseKey } | null): ResultsView["next"] {
  const own = sessionPart(session);
  const fromFeedback = feedback ? learnerSkill(feedback.row.next_action.skill) : null;
  const skill = fromFeedback ?? (session.goal ? learnerSkill(session.goal.skill) : null);
  if (!skill) return { part: own, skill: null, statement: null };
  // The part to practise it in: where the feedback was given, else this session's part, when the skill belongs there.
  const preferred: ExamPart | null = fromFeedback && feedback ? PART_OF_RESPONSE[feedback.response] : own;
  const part = preferred !== null && skill.parts.includes(preferred) ? preferred : skill.parts[0];
  return { part, skill: skill.id, statement: { he: skill.goal.he, en: skill.goal.en } };
}
