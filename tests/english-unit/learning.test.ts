/**
 * The learning profile follows the assessments (`memory/hooks.ts`).
 *
 * What these tests hold the server to:
 *  - only measured facts become evidence, and only from an answer whose
 *    result in force is a score;
 *  - a teacher's decision moves the evidence: a corrected fact replaces it,
 *    a returned answer withdraws it, an approval brings it back, and running
 *    the hook again writes nothing;
 *  - evidence is dated when she spoke, so an old answer reviewed today
 *    still counts as old;
 *  - a question she met before (an earlier attempt, an earlier answer to any
 *    version of the set) counts half, and help counts less;
 *  - nothing is concluded from one session, and a skill she shows strong is
 *    never her goal;
 *  - the profile never reaches a score.
 *
 * Every hook call through the dispatcher swallows errors, so each "nothing
 * was written" below is paired with something that was, in the same world.
 *
 * Runs on the in-memory store, and again on Postgres (on-postgres.test.ts).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { call, type EuActionName, type EuInput, type EuOutput, type SessionView } from "../../supabase/functions/_shared/english-unit/index.ts";
import { EU_HOOKS, EU_REGISTRY } from "../../supabase/functions/_shared/english-unit/api/actions.ts";
import { draft, scriptedAssessor, scriptedSpeech, synthRecording, type AssessorScript } from "../../supabase/functions/_shared/english-unit/evaluation/mock-provider.ts";
import type { CoverageDraft } from "../../supabase/functions/_shared/english-unit/evaluation/types.ts";
import { EVIDENCE_WEIGHTS, measuredSkills, measureWeight } from "../../supabase/functions/_shared/english-unit/memory/evidence.ts";
import { LEARNING_HOOKS, refreshProfile, syncAnswerEvidence } from "../../supabase/functions/_shared/english-unit/memory/hooks.ts";
import { chooseGoal, currentEvidence, EVIDENCE_RULES, estimateSkills } from "../../supabase/functions/_shared/english-unit/memory/profile.ts";
import { goalFor } from "../../supabase/functions/_shared/english-unit/memory/skills.ts";
import { NO_HOOKS } from "../../supabase/functions/_shared/english-unit/memory-services.ts";
import type { EuHooks, EvaluationService } from "../../supabase/functions/_shared/english-unit/services.ts";
import type { AudioFindings, CoverageFinding, EuSkillEvidenceRow, SkillEstimate } from "../../supabase/functions/_shared/english-unit/tables.ts";
import { addContent, fixtureSet, makeWorld, PEOPLE, type TestWorld } from "../../supabase/functions/_shared/english-unit/testing/world.ts";

const ANSWER =
  "I think students should have less homework. We are at school until three and then we have more work at home. " +
  "For example, last week I had three tests and I also had to finish a project. " +
  "If we had less homework, I could play basketball with my friends and sleep more. " +
  "So in my opinion less homework will make our daily life better.";

const BOTH: CoverageDraft = {
  questions: [
    { addressed: true, evidence: [{ quote: "I think students should have less homework" }], note: "" },
    { addressed: true, evidence: [{ quote: "I could play basketball with my friends and sleep more" }], note: "" },
  ],
  elements_met: [],
  inaccuracies: [],
};

const ONE: CoverageDraft = {
  questions: [
    { addressed: true, evidence: [{ quote: "I think students should have less homework" }], note: "" },
    { addressed: false, evidence: [], note: "The second question was not answered." },
  ],
  elements_met: [],
  inaccuracies: [],
};

const DAY_MS = 86_400_000;
const ASSESSED = { topic_development: 80, delivery: 75, vocabulary: 70, language: 70 };

/** Providers whose script a test can change between answers (the assessor copies it on every call). */
function providers(): { service: EvaluationService; script: AssessorScript } {
  const script: AssessorScript = {
    coverage: structuredClone(BOTH),
    criteria: {
      topic_development: draft(84, "For example, last week I had three tests"),
      vocabulary: draft(80, "finish a project"),
      language: draft(66, "less homework will make our daily life better"),
    },
    delivery: draft(82, "", { audio_moments: [{ at: 12, note: "steady pace" }] }),
  };
  return {
    script,
    service: {
      speech: scriptedSpeech({ text: ANSWER }),
      assessor: scriptedAssessor(script),
      secondAssessor: scriptedAssessor(script, "second"),
      versions: { engine: "eu-engine-1", prompt: "test-1", models: { assessor: "scripted" } },
    },
  };
}

async function learningWorld(options: { aiConsent?: boolean; hooks?: EuHooks } = {}) {
  const { service, script } = providers();
  const w = await makeWorld({ aiConsent: options.aiConsent ?? true, hooks: options.hooks ?? LEARNING_HOOKS, services: { evaluation: service } });
  const content = await addContent(w.store);
  // A third project set, so that three sessions in a row each meet a new one.
  const third = await w.store.insert("eu_question_sets", fixtureSet(w.store, "B", { topic: "project-learning", skills: ["description", "reflection"] }));
  return { w, script, content, partB: [...content.partB, third] };
}

function go<N extends EuActionName>(w: TestWorld, user: string | null, name: N, input: EuInput<N>): Promise<EuOutput<N>> {
  return call(EU_REGISTRY, w.as(user), name, input);
}

/** Records one file and submits the current answer, as the browser does. */
async function answer(w: TestWorld, user: string, view: SessionView, seconds = 70): Promise<string> {
  assert.equal(view.step.kind, "answer");
  const step = view.step as Extract<SessionView["step"], { kind: "answer" }>;
  const started = await go(w, user, "student.recording_start", { response_id: step.response_id });
  const bytes = synthRecording({ seconds, speech: [[1, seconds - 1]] });
  assert.equal(w.services.recordings.fulfil(started.upload.url.split("/").pop() ?? "", bytes), true);
  await go(w, user, "student.recording_commit", {
    response_id: step.response_id,
    path: started.upload.path,
    bytes: bytes.byteLength,
    duration_ms: seconds * 1000,
    signal: { peak_dbfs: -10, rms_dbfs: -22, clipping_ratio: 0 },
  });
  await go(w, user, "student.answer_submit", { response_id: step.response_id, reason: "done" });
  return step.response_id;
}

/** One answer in a new session of the part, submitted and (unless told not to) evaluated. */
async function practice(w: TestWorld, user: string, options: { part?: "A" | "B"; mode?: "practice" | "learning"; evaluate?: boolean } = {}) {
  const { session_id } = await go(w, user, "student.session_start", { kind: "part", mode: options.mode ?? "practice", part: options.part ?? "B" });
  let view = await go(w, user, "student.session_begin", { session_id });
  if (view.step.kind === "choose") view = await go(w, user, "student.set_choose", { session_id, set_id: view.step.options[0].set_id });
  const responseId = await answer(w, user, view);
  if (options.evaluate !== false) await go(w, user, "student.evaluate", { response_id: responseId });
  return { sessionId: session_id, responseId };
}

async function evidenceOf(w: TestWorld, responseId: string): Promise<EuSkillEvidenceRow[]> {
  return await w.store.find("eu_skill_evidence", { where: { response_id: responseId }, orderBy: "created_at" });
}

const shape = (rows: EuSkillEvidenceRow[]) => rows.map((row) => [row.skill, row.level, row.weight, row.basis.source]);

async function rowsOf(w: TestWorld, sessionId: string, responseId: string) {
  const session = await w.store.get("eu_sessions", sessionId);
  const response = await w.store.get("eu_responses", responseId);
  assert.ok(session && response);
  return { session, response };
}

/* ------------------------------ what an answer measures ------------------------------ */

function audio(answer_seconds: number | null, quality: AudioFindings["quality"] = "ok"): AudioFindings {
  return { quality, quality_reasons: [], recorded_seconds: 70, speech_span: null, voiced_seconds: null, answer_seconds, languages: [], transcript_agreement: null };
}

function coverage(answered: number | null): CoverageFinding {
  return { questions: [], questions_answered: answered, elements_met: [], inaccuracies: [] };
}

test("an answer measures two skills, and only where a fact was measured; help, the mode and poor audio change how much it counts", () => {
  assert.deepEqual(measuredSkills("B", { audio: audio(45), coverage: coverage(1) }, null), [
    { skill: "answer_both_questions", level: 0.5, stated: false },
    { skill: "speak_long_enough", level: 0.75, stated: false },
  ]);
  assert.deepEqual(measuredSkills("A", { audio: audio(45), coverage: coverage(2) }, null), [{ skill: "answer_both_questions", level: 1, stated: false }], "Part A has no speaking time to measure against");
  assert.deepEqual(measuredSkills("C", { audio: audio(null), coverage: null }, null), []);
  assert.deepEqual(measuredSkills("B", { audio: audio(150), coverage: coverage(null) }, null), [{ skill: "speak_long_enough", level: 1, stated: false }], "an undecided count says nothing");
  // A fact a teacher stated replaces the measured one; what she did not state stays measured.
  assert.deepEqual(measuredSkills("B", { audio: audio(45), coverage: coverage(1) }, { facts: { questions_answered: 2 } }), [
    { skill: "answer_both_questions", level: 1, stated: true },
    { skill: "speak_long_enough", level: 0.75, stated: false },
  ]);
  assert.deepEqual(measuredSkills("B", { audio: audio(null), coverage: coverage(2) }, { facts: { length_seconds: 30 } }), [
    { skill: "answer_both_questions", level: 1, stated: false },
    { skill: "speak_long_enough", level: 0.5, stated: true },
  ]);

  // The mode first (a simulation counts most), then help, then the audio a measurement was made on.
  assert.equal(measureWeight({ mode: "exam", assistance: "independent", audio: "ok", stated: false }), 1);
  assert.equal(measureWeight({ mode: "practice", assistance: "independent", audio: "ok", stated: false }), 0.7);
  assert.equal(measureWeight({ mode: "practice", assistance: "light", audio: "ok", stated: false }), 0.42);
  assert.equal(measureWeight({ mode: "practice", assistance: "independent", audio: "poor", stated: false }), 0.7 * EVIDENCE_WEIGHTS.poorAudio);
  assert.equal(measureWeight({ mode: "practice", assistance: "independent", audio: "poor", stated: true }), 0.7, "a teacher listened: her fact is not discounted");
  assert.equal(measureWeight({ mode: "practice", assistance: "independent", audio: "unusable", stated: false }), 0);
});

test("only the latest row of an answer and skill counts, a row of weight 0 withdraws it, and evidence of no answer stands on its own", () => {
  const now = "2026-12-07T00:00:00.000Z";
  const row = (id: string, response: string | null, session: string, level: number, weight = 1): EuSkillEvidenceRow => ({
    id,
    student_id: PEOPLE.noa,
    skill: "develop_ideas",
    session_id: session,
    response_id: response,
    level,
    weight,
    basis: { source: "evaluation", assistance: "independent", new_question: true },
    created_at: now,
  });
  const rows = [row("1", "r1", "s1", 0.2), row("2", "r1", "s1", 0.8), row("3", "r2", "s2", 0.8), row("4", "r3", "s3", 0.8), row("5", "r3", "s3", 0.8, 0), row("6", null, "s4", 0.8), row("7", null, "s4", 0.8)];
  assert.deepEqual(currentEvidence(rows).map((r) => r.id).sort(), ["2", "3", "5", "6", "7"]);
  // r1 counts once (its later row), r3 not at all: sessions s1, s2 and s4.
  assert.deepEqual(estimateSkills(rows, now).develop_ideas, { estimate: 0.8, support: 4, sessions: 3, updated_at: now });
  // A later time wins over the order the rows came in.
  const older = { ...row("8", "r1", "s1", 0.1), created_at: "2026-12-06T00:00:00.000Z" };
  assert.deepEqual(currentEvidence([row("2", "r1", "s1", 0.8), older]).map((r) => r.id), ["2"]);
});

test("a skill she shows strong is never her goal", () => {
  const e = (estimate: number | null): SkillEstimate => ({ estimate, support: 3, sessions: 3, updated_at: null });
  assert.equal(chooseGoal({ answer_both_questions: e(1), speak_long_enough: e(0.9) }, null), null, "all she has shown is strong, and nothing else points anywhere");
  assert.equal(chooseGoal({ answer_both_questions: e(1) }, "give_reasons")?.skill, "give_reasons", "then the latest feedback sets the goal");
  assert.equal(chooseGoal({ answer_both_questions: e(1) }, "answer_both_questions"), null, "unless the evidence shows that skill strong too");
  assert.deepEqual(chooseGoal({ answer_both_questions: e(0.6), speak_long_enough: e(0.9) }, "give_reasons"), goalFor("answer_both_questions"), "a pattern with room to grow comes before one answer's feedback");
  assert.equal(chooseGoal({ answer_both_questions: e(EVIDENCE_RULES.strongFrom - 0.01) }, null)?.skill, "answer_both_questions");
});

/* ------------------------------ the profile, session by session ------------------------------ */

test("three sessions make a pattern, one does not; a strong pattern is no goal, a weaker one is", async () => {
  assert.equal(EU_HOOKS, LEARNING_HOOKS, "the edge function and the development gate run these hooks");
  const { w, script } = await learningWorld();

  // Noa answers both questions, at length.
  const first = await practice(w, PEOPLE.noa);
  const rows = await evidenceOf(w, first.responseId);
  assert.deepEqual(shape(rows), [
    ["answer_both_questions", 1, 0.7, "evaluation"],
    ["speak_long_enough", 1, 0.7, "evaluation"],
  ]);
  const submitted = (await w.store.get("eu_responses", first.responseId))?.submitted_at;
  assert.ok(submitted);
  assert.ok(rows.every((row) => row.created_at === submitted && row.basis.new_question && row.basis.assistance === "independent" && row.session_id === first.sessionId));
  let profile = await w.store.get("eu_learning_profiles", PEOPLE.noa);
  assert.ok(profile);
  assert.deepEqual([profile.skills.answer_both_questions.estimate, profile.skills.answer_both_questions.sessions, profile.goal], [null, 1, null], "one session concludes nothing");
  assert.equal((await go(w, PEOPLE.noa, "student.home", {})).goal, null);

  await practice(w, PEOPLE.noa);
  await practice(w, PEOPLE.noa);
  profile = await w.store.get("eu_learning_profiles", PEOPLE.noa);
  assert.ok(profile);
  assert.deepEqual(profile.skills.answer_both_questions, { estimate: 1, support: 2.1, sessions: 3, updated_at: profile.skills.answer_both_questions.updated_at });
  assert.equal(profile.skills.speak_long_enough.estimate, 1);
  assert.equal(profile.goal, null, "both skills she has shown are strong: nothing there to work on");
  const progress = await go(w, PEOPLE.noa, "student.progress_view", {});
  assert.deepEqual(progress.skills.filter((s) => s.level !== null).map((s) => [s.skill, s.level, s.sessions]), [
    ["answer_both_questions", "strong", 3],
    ["speak_long_enough", "strong", 3],
  ]);
  assert.equal((await go(w, PEOPLE.noa, "student.home", {})).goal, null);
  assert.equal((await go(w, PEOPLE.noa, "student.practice_view", { part: "B" })).goal?.skill, "present_project", "the part's own goal, not a skill she has mastered");

  // Feedback on an answer points somewhere else: with nothing open in the pattern, that is the goal.
  const { response } = await rowsOf(w, first.sessionId, first.responseId);
  await w.store.insert("eu_feedback", {
    id: w.store.newId(),
    response_id: response.id,
    session_id: response.session_id,
    student_id: PEOPLE.noa,
    language: "he",
    strengths: [{ skill: "answer_both_questions", text: "Both questions were answered.", quote: null }],
    focuses: [{ skill: "give_reasons", text: "Say why.", quote: null }],
    example: null,
    next_action: { text: "Give one reason for each opinion.", skill: "give_reasons" },
    versions: { prompt: "test-1", model: "scripted" },
    created_at: w.store.now(),
  });
  assert.equal((await refreshProfile(w.store, PEOPLE.noa))?.goal?.skill, "give_reasons");
  assert.equal((await go(w, PEOPLE.noa, "student.home", {})).goal?.skill, "give_reasons");

  // Lior answers one of the two questions each time: steady, with room to grow, and so his goal.
  script.coverage = structuredClone(ONE);
  const lior = await practice(w, PEOPLE.lior);
  assert.deepEqual(shape(await evidenceOf(w, lior.responseId)), [
    ["answer_both_questions", 0.5, 0.7, "evaluation"],
    ["speak_long_enough", 1, 0.7, "evaluation"],
  ]);
  await practice(w, PEOPLE.lior);
  await practice(w, PEOPLE.lior);
  const his = await w.store.get("eu_learning_profiles", PEOPLE.lior);
  assert.ok(his);
  assert.equal(his.skills.answer_both_questions.estimate, 0.5);
  assert.deepEqual(his.goal, goalFor("answer_both_questions"));
  assert.equal((await go(w, PEOPLE.lior, "student.home", {})).goal?.skill, "answer_both_questions");
  assert.equal(JSON.stringify(await go(w, PEOPLE.lior, "student.progress_view", {})).includes("0.5"), false, "no estimate reaches a screen as a number");
});

/* ------------------------------ a teacher's decision ------------------------------ */

test("a teacher's decision moves the evidence: a corrected fact replaces it, returning withdraws it, approving brings it back", async () => {
  const { w } = await learningWorld();
  const { sessionId, responseId } = await practice(w, PEOPLE.noa);
  const view = await go(w, PEOPLE.tamar, "teacher.response_view", { response_id: responseId });
  assert.ok(view.evaluation);
  const evaluationId = view.evaluation.id;
  assert.equal((await evidenceOf(w, responseId)).length, 2);

  // She listened: one question was answered, not two. Her fact replaces the measured one; the length stands.
  await go(w, PEOPLE.tamar, "teacher.review_decide", { response_id: responseId, evaluation_id: evaluationId, decision: "adjusted", facts: { questions_answered: 1 }, reason: "The second question was not answered." });
  let rows = await evidenceOf(w, responseId);
  assert.deepEqual(shape(rows), [
    ["answer_both_questions", 1, 0.7, "evaluation"],
    ["speak_long_enough", 1, 0.7, "evaluation"],
    ["answer_both_questions", 0.5, 0.7, "teacher_review"],
  ]);
  assert.deepEqual(shape(currentEvidence(rows)).sort(), [
    ["answer_both_questions", 0.5, 0.7, "teacher_review"],
    ["speak_long_enough", 1, 0.7, "evaluation"],
  ]);

  // The same state again: nothing to write, whichever hook runs.
  const { session, response } = await rowsOf(w, sessionId, responseId);
  assert.equal(await syncAnswerEvidence(w.store, session, response), 0);
  await LEARNING_HOOKS.afterReview({ store: w.store, services: w.services, session, response });
  const evaluation = await w.store.get("eu_evaluations", evaluationId);
  assert.ok(evaluation);
  await LEARNING_HOOKS.afterEvaluation({ store: w.store, services: w.services, session, response, evaluation });
  assert.equal((await evidenceOf(w, responseId)).length, 3);

  // Sent back: nothing of this answer counts.
  await go(w, PEOPLE.tamar, "teacher.review_decide", { response_id: responseId, evaluation_id: evaluationId, decision: "returned", reason: "Please record the answer again." });
  rows = await evidenceOf(w, responseId);
  assert.deepEqual(shape(rows.slice(3)), [
    ["answer_both_questions", 0.5, 0, "teacher_review"],
    ["speak_long_enough", 1, 0, "teacher_review"],
  ]);
  let profile = await w.store.get("eu_learning_profiles", PEOPLE.noa);
  assert.deepEqual([profile?.skills.answer_both_questions.sessions, profile?.skills.speak_long_enough.sessions], [0, 0]);

  // Approved after all: the evaluation's own facts are in force again.
  await go(w, PEOPLE.tamar, "teacher.review_decide", { response_id: responseId, evaluation_id: evaluationId, decision: "approved" });
  rows = await evidenceOf(w, responseId);
  assert.deepEqual(shape(currentEvidence(rows)).sort(), [
    ["answer_both_questions", 1, 0.7, "evaluation"],
    ["speak_long_enough", 1, 0.7, "evaluation"],
  ]);
  profile = await w.store.get("eu_learning_profiles", PEOPLE.noa);
  assert.equal(profile?.skills.answer_both_questions.sessions, 1);
});

test("an answer that waits for its teacher gives nothing; once she assesses it, it counts from the day it was spoken", async () => {
  const { w } = await learningWorld({ aiConsent: false });
  const { responseId } = await practice(w, PEOPLE.noa);
  assert.equal((await w.store.get("eu_responses", responseId))?.status, "needs_review");
  assert.deepEqual(await evidenceOf(w, responseId), [], "no score is in force yet");
  assert.equal(await w.store.get("eu_learning_profiles", PEOPLE.noa), null, "and with nothing to say, no profile is stored");

  // The teacher gets to it a half-life later.
  w.store.advance(EVIDENCE_RULES.halfLifeDays * DAY_MS);
  const view = await go(w, PEOPLE.tamar, "teacher.response_view", { response_id: responseId });
  assert.ok(view.evaluation);
  await go(w, PEOPLE.tamar, "teacher.review_decide", { response_id: responseId, evaluation_id: view.evaluation.id, decision: "assessed", criteria: ASSESSED, facts: { questions_answered: 2 } });
  const rows = await evidenceOf(w, responseId);
  assert.deepEqual(shape(rows), [
    ["answer_both_questions", 1, 0.7, "teacher_review"],
    ["speak_long_enough", 1, 0.7, "evaluation"],
  ]);
  const submitted = (await w.store.get("eu_responses", responseId))?.submitted_at;
  assert.ok(rows.every((row) => row.created_at === submitted), "dated when she spoke, not when the teacher listened");
  const profile = await w.store.get("eu_learning_profiles", PEOPLE.noa);
  assert.ok(profile);
  assert.equal(profile.skills.answer_both_questions.support, 0.35, "a half-life old: half of its weight");
});

/* ------------------------------ a question met before ------------------------------ */

test("a question she has met counts half: a new attempt, and the same set in a new version; help counts less", async () => {
  const { w, partB } = await learningWorld();
  const first = await practice(w, PEOPLE.noa);
  assert.ok((await evidenceOf(w, first.responseId)).every((row) => row.basis.new_question && row.basis.assistance === "independent"));

  // She tries again, and asks for help on the new attempt.
  let view = await go(w, PEOPLE.noa, "student.help", { response_id: first.responseId, action: "retry" });
  assert.equal(view.step.kind, "answer");
  const second = (view.step as Extract<SessionView["step"], { kind: "answer" }>).response_id;
  view = await go(w, PEOPLE.noa, "student.help", { response_id: second, action: "help" });
  await answer(w, PEOPLE.noa, view);
  await go(w, PEOPLE.noa, "student.evaluate", { response_id: second });
  const retried = await evidenceOf(w, second);
  assert.deepEqual(shape(retried), [
    ["answer_both_questions", 1, 0.42, "evaluation"],
    ["speak_long_enough", 1, 0.42, "evaluation"],
  ]);
  assert.ok(retried.every((row) => !row.basis.new_question && row.basis.assistance === "light"));

  // An editor publishes a new version of that set and takes every other project set down.
  const answered = (await w.store.get("eu_responses", first.responseId))?.question_set_id;
  const original = partB.find((set) => set.id === answered);
  assert.ok(original);
  for (const set of partB) await w.store.update("eu_question_sets", set.id, { publication_status: "disabled" });
  const next = await w.store.insert("eu_question_sets", fixtureSet(w.store, "B", { key: original.key, content_version: 2, topic: original.topic, skills: original.skills }));
  const later = await practice(w, PEOPLE.noa);
  assert.equal((await w.store.get("eu_responses", later.responseId))?.question_set_id, next.id);
  assert.ok((await evidenceOf(w, later.responseId)).every((row) => !row.basis.new_question), "the same set, in any version, is not new to her");
  // The first answer stays what it was: new when she gave it.
  const { session, response } = await rowsOf(w, first.sessionId, first.responseId);
  assert.equal(await syncAnswerEvidence(w.store, session, response), 0);
});

/* ------------------------------ what never gives evidence, and what evidence never touches ------------------------------ */

test("a learning session gives no evidence and is never assessed", async () => {
  const { w } = await learningWorld();
  const learning = await practice(w, PEOPLE.noa, { mode: "learning", evaluate: false });
  assert.deepEqual(await go(w, PEOPLE.noa, "student.evaluate", { response_id: learning.responseId }), { status: "skipped" });
  const { session, response } = await rowsOf(w, learning.sessionId, learning.responseId);
  assert.equal(await syncAnswerEvidence(w.store, session, response), 0);
  assert.deepEqual(await evidenceOf(w, learning.responseId), []);
  // The same student's practice answer, in the same world, does.
  const practised = await practice(w, PEOPLE.noa);
  assert.equal((await evidenceOf(w, practised.responseId)).length, 2);

  // Even a score that should never exist on a learning answer gives no evidence: the mode decides first.
  const scoredRow = await w.store.get("eu_responses", practised.responseId);
  const scored = scoredRow?.current_evaluation_id ? await w.store.get("eu_evaluations", scoredRow.current_evaluation_id) : null;
  assert.ok(scored);
  const planted = await w.store.insert("eu_evaluations", { ...scored, id: w.store.newId(), response_id: learning.responseId, input_hash: `${scored.input_hash}-planted` });
  const updated = await w.store.update("eu_responses", learning.responseId, { current_evaluation_id: planted.id, status: "evaluated" });
  assert.ok(updated);
  assert.equal(await syncAnswerEvidence(w.store, session, updated), 0);
  assert.deepEqual(await evidenceOf(w, learning.responseId), []);
});

test("the learning profile never reaches a score: the same answers score the same with and without it", async () => {
  const scores: unknown[] = [];
  for (const hooks of [NO_HOOKS, LEARNING_HOOKS]) {
    const { w } = await learningWorld({ hooks });
    const runs = [await practice(w, PEOPLE.noa), await practice(w, PEOPLE.noa)];
    const out: unknown[] = [];
    for (const run of runs) {
      const row = await w.store.get("eu_responses", run.responseId);
      const evaluation = row?.current_evaluation_id ? await w.store.get("eu_evaluations", row.current_evaluation_id) : null;
      out.push(evaluation?.score ?? null);
      out.push((await go(w, PEOPLE.noa, "student.results_view", { session_id: run.sessionId })).responses.map((r) => r.display));
    }
    scores.push(out);
    assert.equal((await w.store.count("eu_skill_evidence")) > 0, hooks === LEARNING_HOOKS);
  }
  assert.deepEqual(scores[0], scores[1]);

  // And by construction: nothing that computes or decides a score imports the learning memory.
  const root = new URL("../../supabase/functions/_shared/english-unit/", import.meta.url);
  const scoring = ["scoring.ts", "results.ts", "rubric-registry.ts", ...readdirSync(new URL("evaluation/", root)).map((f) => `evaluation/${f}`), ...readdirSync(new URL("review/", root)).map((f) => `review/${f}`), "usecases/evaluation.ts"];
  for (const file of scoring) {
    const source = readFileSync(new URL(file, root), "utf8");
    assert.equal(/from\s+"[./]*memory\//.test(source), false, `${file} imports the learning memory`);
  }
});
