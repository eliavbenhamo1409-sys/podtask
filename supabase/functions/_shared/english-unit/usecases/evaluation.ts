/**
 * Evaluating a stored response.
 *
 * One response is one unit of work. The caller (the results page, a
 * teacher asking for a re-run, a server job) may call this any number of
 * times: the response is claimed atomically, an evaluation with the same
 * input hash is reused, and a claim left behind by a worker that died is
 * taken over after `staleClaimMs`. There is no queue to operate.
 *
 * A teacher's decision on the evaluation in force (approved, adjusted,
 * assessed) stands until a teacher asks for a new run (`force`). An
 * ordinary call never replaces it, whatever changed since: consent that
 * arrived later, a configured provider, a new prompt version, a service
 * that is back after an outage. A decision to send the evaluation back
 * (`returned`) does not stand in the way: that answer waits for a new run.
 */
import { evaluateResponse, evaluationInputHash, type EvaluationOutcome } from "../evaluation/pipeline.ts";
import type { EvaluationDeps, EvaluationRequest, SetForEvaluation } from "../evaluation/types.ts";
import { projectForModels } from "../project/facts.ts";
import { latestReview } from "../results.ts";
import { getRubric } from "../rubric-registry.ts";
import { notFound, type EuStore } from "../store.ts";
import { modePolicy } from "../modes.ts";
import type { EuEvaluationRow, EuResponseRow, EuReviewRow, EuSessionRow, IsoTime } from "../tables.ts";

export const EVALUATION_CLAIM_STALE_MS = 5 * 60 * 1000;

/**
 * Outcomes that say a service failed, not what the answer is: the file could
 * not be read, the transcription or the assessment did not answer. Such an
 * evaluation is not reused as "the same input was already evaluated": the
 * next ordinary call runs again, up to `EVALUATION_AUTOMATIC_RUNS` runs in
 * all. After that it waits for a teacher, who can still ask for a re-run.
 */
export const TRANSIENT_EVALUATION_FLAGS = ["recording_not_loaded", "transcription_unavailable", "assessment_unavailable"] as const;
export const EVALUATION_AUTOMATIC_RUNS = 3;

export function isTransientOutcome(evaluation: Pick<EuEvaluationRow, "review_flags">): boolean {
  return evaluation.review_flags.some((flag) => (TRANSIENT_EVALUATION_FLAGS as readonly string[]).includes(flag));
}

/**
 * A submitted answer of an assessed mode whose assessment is not on its way:
 * none ever ran (nobody asked: the student left before her results page
 * did), or the run that claimed it died. Either way, after
 * `EVALUATION_CLAIM_STALE_MS` only a new call starts it.
 */
export function evaluationStalled(
  response: Pick<EuResponseRow, "status" | "current_evaluation_id" | "submitted_at" | "claimed_at" | "created_at">,
  session: Pick<EuSessionRow, "mode">,
  now: IsoTime,
): boolean {
  if (!modePolicy(session.mode).assessed) return false;
  const age = (at: IsoTime | null) => (at === null ? Number.POSITIVE_INFINITY : Date.parse(now) - Date.parse(at));
  if (response.status === "submitted" && response.current_evaluation_id === null) return age(response.submitted_at ?? response.created_at) >= EVALUATION_CLAIM_STALE_MS;
  if (response.status === "evaluating") return age(response.claimed_at) >= EVALUATION_CLAIM_STALE_MS;
  return false;
}

/** An ordinary call would run this response's evaluation again (a service failed last time and runs are left). */
export function evaluationRetryable(current: Pick<EuEvaluationRow, "review_flags"> | null, runs: number): boolean {
  return current !== null && isTransientOutcome(current) && runs < EVALUATION_AUTOMATIC_RUNS;
}

export type EvaluateResult =
  | { status: "evaluated"; evaluation: EuEvaluationRow; reused: boolean }
  /** Another worker holds the claim. Ask again later. */
  | { status: "busy" }
  /** Nothing to do: the response is not submitted yet, or belongs to a mode that is never scored. */
  | { status: "skipped"; reason: string };

function responseStatusFor(outcome: Pick<EvaluationOutcome, "score">): EuResponseRow["status"] {
  switch (outcome.score.status) {
    case "scored":
    case "zero":
      return "evaluated";
    case "needs_review":
      return "needs_review";
    case "not_assessed":
      return "not_assessed";
  }
}

/**
 * The teacher's decision that stands on an evaluation: the response's latest
 * review (`latestReview`, the rule the results use), when it speaks about
 * this evaluation and did not send it back.
 */
export function standingDecision(reviews: readonly EuReviewRow[], responseId: string, evaluationId: string): EuReviewRow | null {
  const latest = latestReview(reviews, responseId);
  return latest && latest.evaluation_id === evaluationId && latest.decision !== "returned" ? latest : null;
}

/** Builds what the evaluator may know about the question. Never includes the student or the session's history. */
export async function loadSetForEvaluation(store: EuStore, session: EuSessionRow, response: EuResponseRow): Promise<SetForEvaluation> {
  const set = await store.get("eu_question_sets", response.question_set_id);
  if (!set) throw notFound("question_set_not_found");
  let clip: SetForEvaluation["clip"] = null;
  if (set.part === "C" && set.video_id) {
    const video = await store.get("eu_videos", set.video_id);
    if (!video) throw notFound("video_not_found");
    clip = { main_idea: video.main_idea, key_facts: video.key_facts, events: video.events };
  }
  let project: SetForEvaluation["project"] = null;
  if (set.part === "B") {
    // One project per student (a unique index); read as it is when the evaluation runs.
    const [own] = await store.find("eu_projects", { where: { student_id: session.student_id }, limit: 1 });
    if (own) project = projectForModels(own);
  }
  return { response: response.response_key, intro: set.intro, questions: set.questions, answerKey: set.answer_key, clip, project };
}

export async function evaluateStoredResponse(
  store: EuStore,
  deps: EvaluationDeps,
  responseId: string,
  options: { staleClaimMs?: number; force?: boolean } = {},
): Promise<EvaluateResult> {
  const response = await store.get("eu_responses", responseId);
  if (!response) throw notFound("response_not_found");
  const session = await store.get("eu_sessions", response.session_id);
  if (!session) throw notFound("session_not_found");
  // Learning sessions are never scored.
  if (session.mode === "learning") return { status: "skipped", reason: "learning_is_never_scored" };
  if (response.status === "open") return { status: "skipped", reason: "not_submitted" };

  // A teacher decided on the evaluation in force: only a run she asks for replaces it. (While a run is
  // under way the claim decides; a run a teacher asked for and that died is taken over and finished.)
  if (!options.force && response.current_evaluation_id !== null && response.status !== "evaluating") {
    const current = await store.get("eu_evaluations", response.current_evaluation_id);
    const reviews = current ? await store.find("eu_reviews", { where: { response_id: response.id } }) : [];
    if (current && standingDecision(reviews, response.id, current.id)) return { status: "evaluated", evaluation: current, reused: true };
  }

  const rubric = getRubric(session.rubric_id);
  const set = await loadSetForEvaluation(store, session, response);
  const request: EvaluationRequest = {
    response: { id: response.id, response_key: response.response_key, availability: response.availability, files: response.files },
    rubric,
    set,
    mode: session.mode,
  };
  const hash = await evaluationInputHash(request, deps.versions);
  const earlier = await store.find("eu_evaluations", { where: { response_id: response.id }, orderBy: "run" });

  // The same input was already evaluated: reuse its LATEST run (a re-run is `force`, and its result
  // stays in force afterwards). A run that only says a service failed is not an evaluation to reuse.
  const same = [...earlier].reverse().find((e) => e.input_hash === hash);
  const now = store.now();
  const stale = options.staleClaimMs ?? EVALUATION_CLAIM_STALE_MS;
  const claimAge = response.claimed_at ? Date.parse(now) - Date.parse(response.claimed_at) : Number.POSITIVE_INFINITY;
  if (same && !options.force && !evaluationRetryable(same, earlier.length)) {
    if (response.status === "evaluating") {
      // A run is under way (a re-run someone asked for): its result is the one to wait for.
      if (claimAge < stale) return { status: "busy" };
      // A run that died left its claim behind: release it, unless someone took it over meanwhile.
      await store.update(
        "eu_responses",
        response.id,
        { current_evaluation_id: same.id, status: responseStatusFor(same), claimed_at: null },
        { status: "evaluating", claimed_at: response.claimed_at },
      );
    } else if (response.current_evaluation_id !== same.id || response.status === "submitted") {
      await store.update("eu_responses", response.id, { current_evaluation_id: same.id, status: responseStatusFor(same), claimed_at: null });
    }
    return { status: "evaluated", evaluation: same, reused: true };
  }

  // Claim the response. A fresh claim by someone else means busy; a stale one is taken over.
  let claimed: EuResponseRow | null = null;
  if (response.status === "evaluating") {
    if (claimAge < stale) return { status: "busy" };
    claimed = await store.update("eu_responses", response.id, { claimed_at: now }, { status: "evaluating", claimed_at: response.claimed_at });
  } else {
    claimed = await store.update("eu_responses", response.id, { status: "evaluating", claimed_at: now }, { status: response.status, claimed_at: response.claimed_at });
  }
  if (!claimed) return { status: "busy" };

  try {
    const outcome = await evaluateResponse(deps, request);
    const row: EuEvaluationRow = {
      id: store.newId(),
      response_id: response.id,
      student_id: response.student_id,
      run: earlier.length + 1,
      input_hash: outcome.input_hash,
      versions: outcome.versions,
      audio: outcome.audio,
      transcript: outcome.transcript,
      coverage: outcome.coverage,
      criteria: outcome.criteria,
      proposed_zero: outcome.proposed_zero,
      second_pass: outcome.second_pass,
      score: outcome.score,
      review_flags: outcome.review_flags,
      created_at: store.now(),
    };
    const evaluation = await store.insert("eu_evaluations", row);
    await store.update("eu_responses", response.id, { status: responseStatusFor(outcome), current_evaluation_id: evaluation.id, claimed_at: null });
    return { status: "evaluated", evaluation, reused: false };
  } catch (error) {
    // Give the response back so that the next call can try again.
    await store.update("eu_responses", response.id, { status: response.status === "evaluating" ? "submitted" : response.status, claimed_at: null });
    throw error;
  }
}
