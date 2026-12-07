/**
 * Evaluating a stored response.
 *
 * One response is one unit of work. The caller (the results page, a
 * teacher asking for a re-run, a server job) may call this any number of
 * times: the response is claimed atomically, an evaluation with the same
 * input hash is reused, and a claim left behind by a worker that died is
 * taken over after `staleClaimMs`. There is no queue to operate.
 */
import { questionSetUsable } from "../content-rules.ts";
import { evaluateResponse, evaluationInputHash, type EvaluationOutcome } from "../evaluation/pipeline.ts";
import type { EvaluationDeps, EvaluationRequest, SetForEvaluation } from "../evaluation/types.ts";
import { getRubric } from "../rubric-registry.ts";
import { notFound, type EuStore } from "../store.ts";
import type { EuEvaluationRow, EuResponseRow, EuSessionRow } from "../tables.ts";

export const EVALUATION_CLAIM_STALE_MS = 5 * 60 * 1000;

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
    const [own] = await store.find("eu_projects", { where: { student_id: session.student_id }, orderBy: "updated_at", descending: true, limit: 1 });
    if (own) project = { title: own.title, facts: own.facts.filter((f) => f.verified), corrections: own.corrections.map((c) => c.correction) };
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

  // The same input was already evaluated: reuse it (a re-run is `force`).
  const same = earlier.find((e) => e.input_hash === hash);
  if (same && !options.force) {
    if (response.current_evaluation_id !== same.id || response.status === "submitted") {
      await store.update("eu_responses", response.id, { current_evaluation_id: same.id, status: responseStatusFor(same), claimed_at: null });
    }
    return { status: "evaluated", evaluation: same, reused: true };
  }

  // Claim the response. A fresh claim by someone else means busy; a stale one is taken over.
  const now = store.now();
  let claimed: EuResponseRow | null = null;
  if (response.status === "evaluating") {
    const stale = options.staleClaimMs ?? EVALUATION_CLAIM_STALE_MS;
    const age = response.claimed_at ? Date.parse(now) - Date.parse(response.claimed_at) : Number.POSITIVE_INFINITY;
    if (age < stale) return { status: "busy" };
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

/** Whether a response's content was approved by a person (its set and, for Part C, its clip). */
export async function contentApprovalOf(store: EuStore, responses: EuResponseRow[]): Promise<Map<string, boolean>> {
  const out = new Map<string, boolean>();
  for (const response of responses) {
    const set = await store.get("eu_question_sets", response.question_set_id);
    let approved = !!set && set.review_status === "approved" && questionSetUsable(set, "exam");
    if (approved && set && set.video_id) {
      const video = await store.get("eu_videos", set.video_id);
      approved = !!video && video.review_status === "approved";
    }
    out.set(response.id, approved);
  }
  return out;
}
