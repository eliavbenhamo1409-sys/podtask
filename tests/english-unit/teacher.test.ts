/**
 * A teacher's core actions, through the dispatcher: a class and its join
 * code, the school's consent, the review queue, one answer with what it
 * rests on, a decision, and a new run of the assessment.
 *
 * What these tests hold the server to:
 *  - the school never turns a student's or a guardian's "no" into a "yes";
 *  - a teacher's decision stands through every ordinary evaluation run, and
 *    only a run she asks for replaces it;
 *  - an answer whose assessment never ran, or whose run died, reaches the
 *    teacher's queue and can be started from there;
 *  - every listen is in the audit log before the recording is handed over,
 *    and the log holds no grades.
 *
 * Runs on the in-memory store, and again on Postgres (on-postgres.test.ts).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { call, EuError, type EuActionName, type EuInput, type EuOutput, type SessionView } from "../../supabase/functions/_shared/english-unit/index.ts";
import { EU_REGISTRY } from "../../supabase/functions/_shared/english-unit/api/actions.ts";
import { hashJoinCode } from "../../supabase/functions/_shared/english-unit/classes/code.ts";
import { loadConsent } from "../../supabase/functions/_shared/english-unit/consent.ts";
import { draft, scriptedAssessor, scriptedSpeech, synthRecording, type AssessorScript } from "../../supabase/functions/_shared/english-unit/evaluation/mock-provider.ts";
import { activeRubric } from "../../supabase/functions/_shared/english-unit/rubric-registry.ts";
import type { EuHooks, EvaluationService } from "../../supabase/functions/_shared/english-unit/services.ts";
import { EVALUATION_CLAIM_STALE_MS } from "../../supabase/functions/_shared/english-unit/usecases/evaluation.ts";
import { addContent, makeWorld, PEOPLE, SCHOOL_1, type TestWorld, type WorldOptions } from "../../supabase/functions/_shared/english-unit/testing/world.ts";
import { CRITERION_KEYS } from "../../supabase/functions/_shared/english-unit/types.ts";

const ANSWER =
  "I think students should have less homework. We are at school until three and then we have more work at home. " +
  "For example, last week I had three tests and I also had to finish a project. " +
  "If we had less homework, I could play basketball with my friends and sleep more. " +
  "So in my opinion less homework will make our daily life better.";

const GOOD: AssessorScript = {
  coverage: {
    questions: [
      { addressed: true, evidence: [{ quote: "I think students should have less homework" }], note: "" },
      { addressed: true, evidence: [{ quote: "I could play basketball with my friends and sleep more" }], note: "" },
    ],
    elements_met: [],
    inaccuracies: [],
  },
  criteria: {
    topic_development: draft(84, "For example, last week I had three tests"),
    vocabulary: draft(80, "finish a project"),
    language: draft(66, "less homework will make our daily life better"),
  },
  delivery: draft(82, "", { audio_moments: [{ at: 12, note: "steady pace" }] }),
};

/** Configured providers. Whether a student's voice may reach them is still decided by her consent. */
const PROVIDERS: EvaluationService = {
  speech: scriptedSpeech({ text: ANSWER }),
  assessor: scriptedAssessor(GOOD),
  secondAssessor: scriptedAssessor(GOOD, "second"),
  versions: { engine: "eu-engine-1", prompt: "test-1", models: { assessor: "scripted" } },
};

const RANDOM_ID = "dddddddd-0000-4000-a000-000000000099";
const ASSESSED = { topic_development: 80, delivery: 75, vocabulary: 70, language: 70 };

function go<N extends EuActionName>(w: TestWorld, user: string | null, name: N, input: EuInput<N>): Promise<EuOutput<N>> {
  return call(EU_REGISTRY, w.as(user), name, input);
}

async function refused(promise: Promise<unknown>, code: string): Promise<void> {
  await assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof EuError, `expected a refusal with ${code}, got ${String(error)}`);
    assert.equal(error.code, code);
    return true;
  });
}

function spyHooks(): { hooks: EuHooks; calls: { evaluation: number; review: number } } {
  const calls = { evaluation: 0, review: 0 };
  return {
    calls,
    hooks: {
      afterEvaluation: async () => {
        calls.evaluation += 1;
      },
      afterReview: async () => {
        calls.review += 1;
      },
    },
  };
}

async function auditRows(w: TestWorld, action: string) {
  return (await w.store.find("eu_audit_log", { orderBy: "at" })).filter((row) => row.action === action);
}

/** Records one file and submits the current answer, as the browser does. */
async function answer(w: TestWorld, user: string, view: SessionView, seconds = 70): Promise<{ responseId: string; view: SessionView }> {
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
  return { responseId: step.response_id, view: await go(w, user, "student.answer_submit", { response_id: step.response_id, reason: "done" }) };
}

/** A practice answer to Part B, submitted (and evaluated, unless told not to). */
async function practiceAnswer(w: TestWorld, user: string, options: { evaluate?: boolean; mode?: "practice" | "learning"; part?: "A" | "B" } = {}): Promise<string> {
  const { session_id } = await go(w, user, "student.session_start", { kind: "part", mode: options.mode ?? "practice", part: options.part ?? "B" });
  let view = await go(w, user, "student.session_begin", { session_id });
  // Part A starts with the choice of a topic.
  if (view.step.kind === "choose") view = await go(w, user, "student.set_choose", { session_id, set_id: view.step.options[0].set_id });
  const { responseId } = await answer(w, user, view);
  if (options.evaluate !== false) await go(w, user, "student.evaluate", { response_id: responseId });
  return responseId;
}

async function current(w: TestWorld, responseId: string) {
  const row = await w.store.get("eu_responses", responseId);
  assert.ok(row);
  return row;
}

/* ------------------------------ a class and its code ------------------------------ */

test("a teacher opens a class: the code is shown once, only its hash is kept, and a student joins with it", async () => {
  const w = await makeWorld();
  const made = await go(w, PEOPLE.tamar, "teacher.class_create", { name: "  Yud-Bet 2 ", unit_level: 4, grade: 12 });
  assert.match(made.join_code, /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
  const row = await w.store.get("eu_classes", made.class_id);
  assert.ok(row);
  assert.deepEqual([row.name, row.unit_level, row.grade, row.status, row.teacher_id, row.institution_id], ["Yud-Bet 2", 4, 12, "active", PEOPLE.tamar, SCHOOL_1]);
  assert.equal(row.join_code_hash, await hashJoinCode(w.services, made.join_code));
  assert.equal(JSON.stringify(row).includes(made.join_code.replace("-", "")), false, "the code itself is stored nowhere");
  assert.equal((await auditRows(w, "class.create")).length, 1);

  // Dana has no class and no school; the code as she might type it.
  const joined = await go(w, PEOPLE.dana, "student.class_join", { code: ` ${made.join_code.toLowerCase().replace("-", " ")} ` });
  assert.deepEqual(joined, { joined: true, problem: null, class: { id: made.class_id, name: "Yud-Bet 2" } });
  assert.equal((await w.store.get("eu_students", PEOPLE.dana))?.institution_id, SCHOOL_1);

  await refused(go(w, PEOPLE.tamar, "teacher.class_create", { name: " ", unit_level: 4, grade: 12 }), "name_too_short");
  await refused(go(w, PEOPLE.tamar, "teacher.class_create", { name: "A", unit_level: 3 as never, grade: 12 }), "unit_level_not_allowed");
  await refused(go(w, PEOPLE.tamar, "teacher.class_create", { name: "A", unit_level: 4, grade: 9 as never }), "grade_not_allowed");

  const lone = "bbbbbbbb-0000-4000-a000-0000000000ee";
  w.store.setActor({ userId: lone, roles: ["teacher", "student"], institutionId: null, displayName: "No School" });
  await refused(go(w, lone, "teacher.class_create", { name: "A", unit_level: 5, grade: null }), "teacher_has_no_school");
});

test("a new code ends the old one; a class of someone else is not found and an archived class takes no code", async () => {
  const w = await makeWorld();
  const klass = w.classes.tamar.id;
  const first = await go(w, PEOPLE.tamar, "teacher.class_code_reset", { class_id: klass });
  const second = await go(w, PEOPLE.tamar, "teacher.class_code_reset", { class_id: klass });
  assert.notEqual(first.join_code, second.join_code);
  assert.equal((await go(w, PEOPLE.dana, "student.class_join", { code: first.join_code })).problem, "not_found");
  assert.equal((await go(w, PEOPLE.dana, "student.class_join", { code: second.join_code })).joined, true);
  assert.equal((await auditRows(w, "class.code_reset")).length, 2);

  await refused(go(w, PEOPLE.yael, "teacher.class_code_reset", { class_id: klass }), "class_not_found");
  await refused(go(w, PEOPLE.tamar, "teacher.class_code_reset", { class_id: RANDOM_ID }), "class_not_found");
  await w.store.update("eu_classes", klass, { status: "archived" });
  await refused(go(w, PEOPLE.tamar, "teacher.class_code_reset", { class_id: klass }), "class_archived");
});

test("a code another class holds is never given twice: the next one is drawn, and after three clashes nothing is written", async () => {
  const tokens: string[] = [];
  let fallback = 0;
  const w = await makeWorld({
    services: {
      randomToken: (bytes: number) => tokens.shift() ?? (++fallback).toString(16).padStart(bytes * 2, "0"),
    },
  });
  const zeros = "0".repeat(16);
  tokens.push(zeros);
  const a = await go(w, PEOPLE.tamar, "teacher.class_create", { name: "A", unit_level: 5, grade: 11 });
  tokens.push(zeros, "01".repeat(8));
  const b = await go(w, PEOPLE.tamar, "teacher.class_create", { name: "B", unit_level: 5, grade: 11 });
  assert.deepEqual([a.join_code, b.join_code], ["AAAA-AAAA", "BBBB-BBBB"]);
  assert.equal((await go(w, PEOPLE.dana, "student.class_join", { code: "BBBBBBBB" })).class?.id, b.class_id);

  const classes = await w.store.count("eu_classes");
  const audits = await w.store.count("eu_audit_log");
  tokens.push(zeros, zeros, zeros);
  await assert.rejects(go(w, PEOPLE.tamar, "teacher.class_create", { name: "C", unit_level: 5, grade: 11 }), /duplicate eu_classes_join_code/);
  assert.equal(await w.store.count("eu_classes"), classes);
  assert.equal(await w.store.count("eu_audit_log"), audits);
});

/* ------------------------------ the school's consent ------------------------------ */

test("the school records AI consent for students of the class, once; a student's or a guardian's no stands", async () => {
  const w = await makeWorld();
  const klass = w.classes.tamar.id;
  // Lior's guardian says no through her link; Noa has nothing on record yet.
  const link = await go(w, PEOPLE.lior, "student.guardian_link", {});
  await go(w, null, "guardian.decide", { token: link.token, guardian_name: "Ruth Cohen", relation: "mother", decision: "declined" });

  const first = await go(w, PEOPLE.tamar, "teacher.consent_record", { class_id: klass, student_ids: [PEOPLE.noa, PEOPLE.lior, PEOPLE.noa], reference: "Forms signed 1.9.2026" });
  assert.deepEqual(first, { recorded: 1 });
  const noa = await loadConsent(w.store, PEOPLE.noa);
  assert.deepEqual([noa.ai, noa.aiBasis], ["granted", "school"]);
  assert.equal((await loadConsent(w.store, PEOPLE.lior)).ai, "withdrawn", "the guardian's no stands");
  const row = (await w.store.find("eu_consents", { where: { student_id: PEOPLE.noa, scope: "ai_processing" } }))[0];
  assert.deepEqual([row.recorded_by, row.evidence], [PEOPLE.tamar, { reference: "Forms signed 1.9.2026" }]);

  assert.deepEqual(await go(w, PEOPLE.tamar, "teacher.consent_record", { class_id: klass, student_ids: [PEOPLE.noa], reference: "again" }), { recorded: 0 }, "a yes needs nothing more");

  // Noa says no herself: the school cannot undo it.
  await go(w, PEOPLE.noa, "student.ai_consent_withdraw", {});
  assert.deepEqual(await go(w, PEOPLE.tamar, "teacher.consent_record", { class_id: klass, student_ids: [PEOPLE.noa, PEOPLE.lior], reference: "Forms signed 1.9.2026" }), { recorded: 0 });
  assert.equal((await loadConsent(w.store, PEOPLE.noa)).ai, "withdrawn");
  const records = await auditRows(w, "consent.record");
  assert.equal(records.filter((r) => r.actor_role === "teacher").length, 1);
});

test("the school can undo only its own withdrawal, and a teacher's withdrawal takes effect at once", async () => {
  const w = await makeWorld({ aiConsent: true });
  await go(w, PEOPLE.tamar, "teacher.consent_withdraw", { student_id: PEOPLE.noa });
  const withdrawn = await loadConsent(w.store, PEOPLE.noa);
  assert.deepEqual([withdrawn.ai, withdrawn.aiNoBy], ["withdrawn", "school"], "she is told it was the school");
  const rows = await w.store.count("eu_consents");
  await go(w, PEOPLE.tamar, "teacher.consent_withdraw", { student_id: PEOPLE.noa });
  assert.equal(await w.store.count("eu_consents"), rows, "withdrawn already: nothing more is written");
  assert.deepEqual((await auditRows(w, "consent.withdraw")).map((r) => r.details), [{ scope: "ai_processing", basis: "school", was: "granted" }]);

  assert.deepEqual(await go(w, PEOPLE.tamar, "teacher.consent_record", { class_id: w.classes.tamar.id, student_ids: [PEOPLE.noa], reference: "New form, 2.12.2026" }), { recorded: 1 });
  assert.equal((await loadConsent(w.store, PEOPLE.noa)).ai, "granted");
});

test("consent for a student who is not in the class is refused before anything is written", async () => {
  const w = await makeWorld();
  const klass = w.classes.tamar.id;
  const before = await w.store.count("eu_consents");
  for (const stranger of [PEOPLE.maya, PEOPLE.dana, RANDOM_ID]) {
    await refused(go(w, PEOPLE.tamar, "teacher.consent_record", { class_id: klass, student_ids: [PEOPLE.noa, stranger], reference: "Forms signed" }), "student_not_found");
  }
  // A student who left the class is no longer hers.
  const [membership] = await w.store.find("eu_class_members", { where: { student_id: PEOPLE.lior } });
  await w.store.update("eu_class_members", membership.id, { status: "removed", removed_at: w.store.peek() });
  await refused(go(w, PEOPLE.tamar, "teacher.consent_record", { class_id: klass, student_ids: [PEOPLE.lior], reference: "Forms signed" }), "student_not_found");
  await refused(go(w, PEOPLE.yael, "teacher.consent_record", { class_id: klass, student_ids: [PEOPLE.noa], reference: "Forms signed" }), "class_not_found");
  await refused(go(w, PEOPLE.tamar, "teacher.consent_record", { class_id: klass, student_ids: [], reference: "Forms signed" }), "student_ids_too_short");
  await refused(go(w, PEOPLE.tamar, "teacher.consent_record", { class_id: klass, student_ids: [PEOPLE.noa], reference: "x" }), "reference_too_short");
  await w.store.update("eu_classes", klass, { status: "archived" });
  await refused(go(w, PEOPLE.tamar, "teacher.consent_record", { class_id: klass, student_ids: [PEOPLE.noa], reference: "Forms signed" }), "class_archived");
  assert.equal(await w.store.count("eu_consents"), before);
  await refused(go(w, PEOPLE.yael, "teacher.consent_withdraw", { student_id: PEOPLE.noa }), "student_not_found");
});

/* ------------------------------ the queue, one answer, a decision ------------------------------ */

test("without AI consent an answer waits for its teacher: the queue, the evidence, and an assessment scored by the engine", async () => {
  const spy = spyHooks();
  const w = await makeWorld({ hooks: spy.hooks });
  const content = await addContent(w.store);
  const responseId = await practiceAnswer(w, PEOPLE.noa);
  assert.equal((await current(w, responseId)).status, "needs_review");

  const queue = await go(w, PEOPLE.tamar, "teacher.review_queue", {});
  assert.equal(queue.items.length, 1);
  const [item] = queue.items;
  assert.deepEqual(
    [item.response_id, item.student_id, item.student_name, item.class_name, item.session_kind, item.response, item.reasons],
    [responseId, PEOPLE.noa, "Noa Levi", "Yud-Alef 3", "part", "B", ["needs_review"]],
  );
  for (const other of [PEOPLE.yael, PEOPLE.rami]) assert.deepEqual(await go(w, other, "teacher.review_queue", {}), { items: [] });

  const view = await go(w, PEOPLE.tamar, "teacher.response_view", { response_id: responseId });
  assert.equal(view.student.name, "Noa Levi");
  assert.equal(view.recordings.length, 1);
  assert.equal(typeof view.recordings[0].url, "string");
  assert.equal(view.recordings[0].duration_ms, 70_000);
  assert.ok(view.evaluation);
  assert.deepEqual(view.evaluation.review_flags.includes("awaiting_teacher_assessment"), true);
  assert.equal(view.can_rerun, false, "nothing new would come of a run without AI consent");
  const answered = content.partB.find((set) => set.id === view.set.set_id);
  assert.ok(answered, "the set of her answer");
  assert.equal((await current(w, responseId)).question_set_id, answered.id);
  assert.deepEqual(view.set.questions, answered.questions);
  assert.deepEqual(view.set.answer_key, answered.answer_key);
  const rubric = activeRubric(5);
  assert.deepEqual(view.rubric.criteria.map((c) => [c.key, c.weight]), CRITERION_KEYS.map((key) => [key, rubric.criteria[key].weightPercent]));
  assert.equal(view.rubric.criteria.reduce((sum, c) => sum + c.weight, 0), 100);
  assert.deepEqual(view.rubric.criteria[0].bands.map((b) => [b.band, b.min, b.max]), [["band_1", 76, 100], ["band_2", 55, 75], ["band_3", 26, 54], ["band_4", 0, 25]]);
  assert.deepEqual(view.rubric.zero_conditions, [...rubric.deductions.zeroConditions], "the conditions she may confirm are the rubric's own");
  const listens = await auditRows(w, "recording.access");
  assert.equal(listens.length, 1);
  assert.deepEqual([listens[0].actor_id, listens[0].target_id, listens[0].details], [PEOPLE.tamar, responseId, { student_id: PEOPLE.noa, files: 1, transcript: false }]);

  const decided = await go(w, PEOPLE.tamar, "teacher.review_decide", {
    response_id: responseId,
    evaluation_id: view.evaluation.id,
    decision: "assessed",
    criteria: ASSESSED,
    facts: { questions_answered: 2 },
  });
  assert.ok(decided.in_force?.score);
  assert.deepEqual([decided.in_force.source, decided.in_force.reviewed, decided.in_force.score.status], ["teacher", true, "scored"]);
  assert.equal(typeof decided.in_force.display, "number");
  assert.deepEqual(await go(w, PEOPLE.tamar, "teacher.review_queue", {}), { items: [] });
  assert.deepEqual(spy.calls, { evaluation: 1, review: 1 });

  const [logged] = await auditRows(w, "review.decide");
  assert.deepEqual(Object.keys(logged.details).sort(), ["decision", "evaluation_id", "review_id"], "the log holds no grades");
  assert.equal(logged.details.decision, "assessed");

  // The student sees the teacher's score as the one in force.
  const results = await go(w, PEOPLE.noa, "student.results_view", { session_id: view.session.id });
  assert.equal(results.responses[0].display, decided.in_force.display);
});

test("a teacher's decision stands through every ordinary run; only a run she asks for replaces it", async () => {
  const spy = spyHooks();
  const w = await makeWorld({ hooks: spy.hooks, services: { evaluation: PROVIDERS } });
  await addContent(w.store);
  const responseId = await practiceAnswer(w, PEOPLE.noa);
  const first = await go(w, PEOPLE.tamar, "teacher.response_view", { response_id: responseId });
  assert.ok(first.evaluation);
  await go(w, PEOPLE.tamar, "teacher.review_decide", { response_id: responseId, evaluation_id: first.evaluation.id, decision: "assessed", criteria: ASSESSED, facts: { questions_answered: 2 } });

  // Consent arrives later. Her voice may now reach the providers, and the input of a run changes with it.
  await go(w, PEOPLE.tamar, "teacher.consent_record", { class_id: w.classes.tamar.id, student_ids: [PEOPLE.noa], reference: "Forms signed" });
  assert.deepEqual(await go(w, PEOPLE.noa, "student.evaluate", { response_id: responseId }), { status: "evaluated" });
  assert.equal(await w.store.count("eu_evaluations"), 1, "the ordinary call ran nothing");
  const held = await go(w, PEOPLE.tamar, "teacher.response_view", { response_id: responseId });
  assert.equal(held.evaluation?.id, first.evaluation.id);
  assert.equal(held.in_force?.source, "teacher");
  assert.equal(held.can_rerun, true, "with consent and providers a new automatic run is possible");

  // The teacher asks for one: it replaces what was in force, her own decision included.
  assert.deepEqual(await go(w, PEOPLE.tamar, "teacher.evaluation_rerun", { response_id: responseId }), { status: "evaluated" });
  assert.equal(await w.store.count("eu_evaluations"), 2);
  const rerun = await go(w, PEOPLE.tamar, "teacher.response_view", { response_id: responseId });
  assert.notEqual(rerun.evaluation?.id, first.evaluation.id);
  assert.deepEqual([rerun.in_force?.source, rerun.in_force?.score?.status, rerun.in_force?.reviewed], ["evaluation", "scored", false]);
  assert.deepEqual((await auditRows(w, "evaluation.rerun")).map((r) => r.details), [{ status: "evaluated", new_run: true }]);
  assert.deepEqual(spy.calls, { evaluation: 2, review: 1 });

  assert.deepEqual(await go(w, PEOPLE.noa, "student.evaluate", { response_id: responseId }), { status: "evaluated" });
  assert.equal(await w.store.count("eu_evaluations"), 2, "and the new run is reused, not run again");
});

test("an answer whose assessment never ran reaches the queue after a while, and the teacher starts it", async () => {
  const w = await makeWorld();
  await addContent(w.store);
  const responseId = await practiceAnswer(w, PEOPLE.noa, { evaluate: false });
  await practiceAnswer(w, PEOPLE.noa, { evaluate: false, mode: "learning", part: "A" });
  assert.equal((await current(w, responseId)).status, "submitted");
  assert.deepEqual(await go(w, PEOPLE.tamar, "teacher.review_queue", {}), { items: [] }, "its results page may still be asking for it");

  w.store.advance(EVALUATION_CLAIM_STALE_MS);
  const queue = await go(w, PEOPLE.tamar, "teacher.review_queue", {});
  assert.deepEqual(queue.items.map((item) => [item.response_id, item.reasons]), [[responseId, ["not_evaluated"]]], "a learning answer is never assessed, so it never waits");
  const view = await go(w, PEOPLE.tamar, "teacher.response_view", { response_id: responseId });
  assert.deepEqual([view.evaluation, view.can_rerun, view.in_force?.status], [null, true, "pending"]);

  assert.deepEqual(await go(w, PEOPLE.tamar, "teacher.evaluation_rerun", { response_id: responseId }), { status: "evaluated" });
  assert.deepEqual((await go(w, PEOPLE.tamar, "teacher.review_queue", {})).items.map((item) => item.reasons), [["needs_review"]]);
});

test("a run that died leaves no dead end: the claim is released and the answer can be decided again", async () => {
  const w = await makeWorld();
  await addContent(w.store);
  const responseId = await practiceAnswer(w, PEOPLE.noa);
  const before = await current(w, responseId);
  // A run claimed the answer and its worker died.
  await w.store.update("eu_responses", responseId, { status: "evaluating", claimed_at: w.store.peek() });

  const view = await go(w, PEOPLE.tamar, "teacher.response_view", { response_id: responseId });
  assert.equal(view.can_rerun, false, "a fresh claim: a run is under way");
  assert.ok(view.evaluation);
  await refused(go(w, PEOPLE.tamar, "teacher.review_decide", { response_id: responseId, evaluation_id: view.evaluation.id, decision: "assessed", criteria: ASSESSED, facts: { questions_answered: 2 } }), "evaluation_running");
  assert.deepEqual(await go(w, PEOPLE.tamar, "teacher.evaluation_rerun", { response_id: responseId }), { status: "busy" });

  w.store.advance(EVALUATION_CLAIM_STALE_MS);
  assert.deepEqual((await go(w, PEOPLE.tamar, "teacher.review_queue", {})).items.map((item) => item.reasons), [["not_evaluated"]]);
  assert.equal((await go(w, PEOPLE.tamar, "teacher.response_view", { response_id: responseId })).can_rerun, true);
  assert.deepEqual(await go(w, PEOPLE.tamar, "teacher.evaluation_rerun", { response_id: responseId }), { status: "evaluated" });
  const after = await current(w, responseId);
  assert.deepEqual([after.status, after.claimed_at, after.current_evaluation_id], ["needs_review", null, before.current_evaluation_id]);
  assert.equal(await w.store.count("eu_evaluations"), 1, "the same input: the evaluation is reused, the claim released");
  await go(w, PEOPLE.tamar, "teacher.review_decide", { response_id: responseId, evaluation_id: view.evaluation.id, decision: "assessed", criteria: ASSESSED, facts: { questions_answered: 2 } });
});

test("a completed simulation waits for its teacher answer by answer; a student's request is shown beside it", async () => {
  const w = await makeWorld({ aiConsent: true, services: { evaluation: PROVIDERS } });
  await addContent(w.store, "approved");
  const { session_id } = await go(w, PEOPLE.noa, "student.session_start", { kind: "simulation", mode: "exam" });
  const begun = await go(w, PEOPLE.noa, "student.session_begin", { session_id });
  assert.equal(begun.step.kind, "choose");
  let view = await go(w, PEOPLE.noa, "student.set_choose", { session_id, set_id: begun.step.kind === "choose" ? begun.step.options[0].set_id : "" });
  for (let i = 0; i < 4; i++) view = (await answer(w, PEOPLE.noa, view)).view;
  assert.equal(view.status, "completed");
  const rows = await w.store.find("eu_responses", { where: { session_id }, orderBy: "created_at" });
  for (const row of rows) await go(w, PEOPLE.noa, "student.evaluate", { response_id: row.id });

  const queue = await go(w, PEOPLE.tamar, "teacher.review_queue", {});
  assert.deepEqual(queue.items.map((item) => [item.response, item.session_kind, item.reasons]).sort(), [
    ["A", "simulation", ["simulation_awaiting_approval"]],
    ["B", "simulation", ["simulation_awaiting_approval"]],
    ["C1", "simulation", ["simulation_awaiting_approval"]],
    ["C2", "simulation", ["simulation_awaiting_approval"]],
  ]);

  const [a, b] = rows;
  const approved = await go(w, PEOPLE.tamar, "teacher.review_decide", { response_id: a.id, evaluation_id: (await current(w, a.id)).current_evaluation_id ?? "", decision: "approved" });
  assert.deepEqual([approved.in_force?.reviewed, approved.in_force?.source], [true, "evaluation"]);

  await go(w, PEOPLE.noa, "student.review_request", { response_id: b.id, reason: "I answered both questions" });
  const waiting = await go(w, PEOPLE.tamar, "teacher.review_queue", {});
  assert.deepEqual(waiting.items.find((item) => item.response === "B")?.reasons, ["student_requested", "simulation_awaiting_approval"]);
  assert.equal(waiting.items.some((item) => item.response === "A"), false);

  await refused(
    go(w, PEOPLE.tamar, "teacher.review_decide", { response_id: b.id, evaluation_id: (await current(w, b.id)).current_evaluation_id ?? "", decision: "adjusted", criteria: ASSESSED, reason: "short" }),
    "reason_too_short",
  );
  const adjusted = await go(w, PEOPLE.tamar, "teacher.review_decide", {
    response_id: b.id,
    evaluation_id: (await current(w, b.id)).current_evaluation_id ?? "",
    decision: "adjusted",
    criteria: ASSESSED,
    reason: "Delivery was clearer than the draft says.",
  });
  assert.deepEqual([adjusted.in_force?.source, adjusted.in_force?.reviewed], ["teacher", true]);
  assert.deepEqual((await go(w, PEOPLE.tamar, "teacher.review_queue", {})).items.map((item) => item.response).sort(), ["C1", "C2"]);
});

test("a decision speaks about the attempt that counts and the evaluation in force, and never about a learning answer", async () => {
  const w = await makeWorld();
  await addContent(w.store);
  const { session_id } = await go(w, PEOPLE.noa, "student.session_start", { kind: "part", mode: "practice", part: "B" });
  const first = await answer(w, PEOPLE.noa, await go(w, PEOPLE.noa, "student.session_begin", { session_id }));
  await go(w, PEOPLE.noa, "student.evaluate", { response_id: first.responseId });
  const evaluationId = (await current(w, first.responseId)).current_evaluation_id ?? "";
  await refused(go(w, PEOPLE.tamar, "teacher.review_decide", { response_id: first.responseId, evaluation_id: RANDOM_ID, decision: "assessed", criteria: ASSESSED, facts: { questions_answered: 2 } }), "evaluation_changed");
  await refused(go(w, PEOPLE.tamar, "teacher.review_decide", { response_id: first.responseId, evaluation_id: evaluationId, decision: "returned" }), "reason_too_short");

  // She tries again: the first attempt is history.
  await go(w, PEOPLE.noa, "student.help", { response_id: first.responseId, action: "retry" });
  await refused(go(w, PEOPLE.tamar, "teacher.review_decide", { response_id: first.responseId, evaluation_id: evaluationId, decision: "assessed", criteria: ASSESSED, facts: { questions_answered: 2 } }), "attempt_superseded");
  await refused(go(w, PEOPLE.tamar, "teacher.evaluation_rerun", { response_id: first.responseId }), "attempt_superseded");
  assert.equal((await go(w, PEOPLE.tamar, "teacher.response_view", { response_id: first.responseId })).can_rerun, false);

  const learning = await practiceAnswer(w, PEOPLE.noa, { mode: "learning", part: "A" });
  await refused(go(w, PEOPLE.tamar, "teacher.review_decide", { response_id: learning, evaluation_id: RANDOM_ID, decision: "approved" }), "learning_is_never_scored");
  assert.deepEqual(await go(w, PEOPLE.tamar, "teacher.evaluation_rerun", { response_id: learning }), { status: "skipped" });
  assert.equal(await w.store.count("eu_reviews"), 0);
});

test("a teacher sees the set her student answered even after it moved to the confidential bank", async () => {
  const w = await makeWorld();
  const content = await addContent(w.store);
  const responseId = await practiceAnswer(w, PEOPLE.noa);
  const setId = (await current(w, responseId)).question_set_id;
  const answered = content.partB.find((set) => set.id === setId);
  assert.ok(answered);
  await w.store.update("eu_question_sets", setId, { bank: "confidential" });
  const view = await go(w, PEOPLE.tamar, "teacher.response_view", { response_id: responseId });
  assert.deepEqual(view.set.questions, answered.questions);
});

test("a listen is logged before the recording is handed over, even when handing it over fails", async () => {
  const w = await makeWorld();
  await addContent(w.store);
  const responseId = await practiceAnswer(w, PEOPLE.noa);
  const row = await current(w, responseId);
  await w.services.recordings.remove(row.files.map((file) => file.path));
  await assert.rejects(go(w, PEOPLE.tamar, "teacher.response_view", { response_id: responseId }), /object not found/);
  assert.equal((await auditRows(w, "recording.access")).length, 1);
});

test("acceptance 20 (teacher layer): she listens, changes the grades twice, and every decision stays, in the order it was made", async () => {
  const w = await makeWorld({ aiConsent: true, services: { evaluation: PROVIDERS } });
  await addContent(w.store);
  const responseId = await practiceAnswer(w, PEOPLE.noa);

  // She listens: the recording and the transcript are handed over, and the log said who asked first.
  const opened = await go(w, PEOPLE.tamar, "teacher.response_view", { response_id: responseId });
  assert.ok(opened.evaluation);
  assert.equal(opened.evaluation.score.status, "scored");
  assert.ok(opened.evaluation.transcript.length > 0);
  assert.equal(opened.recordings.length, 1);
  assert.match(opened.recordings[0].url, /ttl=/);
  assert.deepEqual(opened.reviews, []);
  assert.deepEqual([opened.in_force?.source, opened.in_force?.reviewed], ["evaluation", false]);
  assert.equal((await auditRows(w, "recording.access")).length, 1);

  const evaluationId = opened.evaluation.id;
  const first = { topic_development: 70, delivery: 75, vocabulary: 70, language: 60 };
  const second = { topic_development: 88, delivery: 80, vocabulary: 78, language: 70 };
  const reasons = ["The examples were not about the question.", "Listened again: both questions were answered well."];
  await go(w, PEOPLE.tamar, "teacher.review_decide", { response_id: responseId, evaluation_id: evaluationId, decision: "adjusted", criteria: first, reason: reasons[0] });
  const afterFirst = await go(w, PEOPLE.tamar, "teacher.response_view", { response_id: responseId });
  await go(w, PEOPLE.tamar, "teacher.review_decide", { response_id: responseId, evaluation_id: evaluationId, decision: "adjusted", criteria: second, reason: reasons[1] });
  const afterSecond = await go(w, PEOPLE.tamar, "teacher.response_view", { response_id: responseId });

  // Her latest decision is in force; the evaluation it judged is untouched.
  assert.equal(afterSecond.evaluation?.id, evaluationId);
  assert.deepEqual(afterSecond.evaluation?.score, opened.evaluation.score);
  assert.deepEqual([afterSecond.in_force?.source, afterSecond.in_force?.reviewed], ["teacher", true]);
  assert.notEqual(afterFirst.in_force?.display, afterSecond.in_force?.display);
  assert.deepEqual(afterSecond.in_force?.score, afterSecond.reviews[1].score);

  // The history: both decisions, oldest first, each with who made it, the grades, the reason and the score it gave.
  assert.deepEqual(
    afterSecond.reviews.map((review) => [review.decision, review.criteria, review.reason, review.reviewer_name]),
    [
      ["adjusted", first, reasons[0], "Tamar Golan"],
      ["adjusted", second, reasons[1], "Tamar Golan"],
    ],
  );
  assert.deepEqual(afterSecond.reviews[0], afterFirst.reviews[0], "a later decision leaves the earlier one as it was");
  await assert.rejects(() => w.store.update("eu_reviews", afterSecond.reviews[0].id, { reason: "changed" }), /append-only/);

  // Every listen and every decision is in the log, the decisions without a grade.
  assert.equal((await auditRows(w, "recording.access")).length, 3);
  const decisions = await auditRows(w, "review.decide");
  assert.deepEqual(
    decisions.map((row) => row.details.review_id),
    afterSecond.reviews.map((review) => review.id),
  );
  for (const row of decisions) assert.deepEqual(Object.keys(row.details).sort(), ["decision", "evaluation_id", "review_id"]);
});
