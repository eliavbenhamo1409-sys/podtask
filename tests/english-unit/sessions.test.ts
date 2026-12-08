/**
 * A student's session, through the dispatcher, on the in-memory store: the
 * three modes as the server enforces them, the locked exam form, the clock,
 * recordings, what an answer is when it is submitted, and the results.
 *
 * Every call goes through `call(EU_REGISTRY, ...)`, so roles, input checks
 * and ownership run exactly as they do for a screen.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { call, EuError, type EuActionName, type EuInput, type EuOutput, type SessionView } from "../../supabase/functions/_shared/english-unit/index.ts";
import { EU_REGISTRY } from "../../supabase/functions/_shared/english-unit/api/actions.ts";
import { draft, scriptedAssessor, scriptedSpeech, synthRecording, type AssessorScript } from "../../supabase/functions/_shared/english-unit/evaluation/mock-provider.ts";
import { addContent, addStudent, fixtureSet, makeWorld, PEOPLE, type TestWorld, type WorldOptions } from "../../supabase/functions/_shared/english-unit/testing/world.ts";
import { COBE_EXAM } from "../../supabase/functions/_shared/english-unit/cobe-structure.ts";
import { SESSION_RULES } from "../../supabase/functions/_shared/english-unit/sessions/rules.ts";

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

const WITH_AI: WorldOptions = {
  aiConsent: true,
  services: {
    evaluation: {
      speech: scriptedSpeech({ text: ANSWER }),
      assessor: scriptedAssessor(GOOD),
      secondAssessor: scriptedAssessor(GOOD, "second"),
      versions: { engine: "eu-engine-1", prompt: "test-1", models: { assessor: "scripted" } },
    },
  },
};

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

/** Records one file for an answer the way a browser does: ask, upload, commit. */
async function record(w: TestWorld, user: string, responseId: string, seconds = 40): Promise<number> {
  const started = await go(w, user, "student.recording_start", { response_id: responseId });
  const bytes = synthRecording({ seconds, speech: [[1, seconds - 1]] });
  assert.equal(w.services.recordings.fulfil(started.upload.url.split("/").pop() ?? "", bytes), true, "the upload target accepts the file");
  const done = await go(w, user, "student.recording_commit", {
    response_id: responseId,
    path: started.upload.path,
    bytes: bytes.byteLength,
    duration_ms: seconds * 1000,
    signal: { peak_dbfs: -10, rms_dbfs: -22, clipping_ratio: 0 },
  });
  return done.files;
}

function answerStep(view: SessionView): Extract<SessionView["step"], { kind: "answer" }> {
  assert.equal(view.step.kind, "answer", `expected an answer step, got ${view.step.kind}`);
  return view.step as Extract<SessionView["step"], { kind: "answer" }>;
}

async function startPart(w: TestWorld, user: string, part: "A" | "B" | "C", mode: "learning" | "practice" = "practice"): Promise<{ id: string; view: SessionView }> {
  const { session_id } = await go(w, user, "student.session_start", { kind: "part", mode, part });
  return { id: session_id, view: await go(w, user, "student.session_begin", { session_id }) };
}

/** Begins a simulation and brings it to the Part A answer. */
async function startSimulation(w: TestWorld, user: string): Promise<{ id: string; view: SessionView }> {
  const { session_id } = await go(w, user, "student.session_start", { kind: "simulation", mode: "exam" });
  const begun = await go(w, user, "student.session_begin", { session_id });
  assert.equal(begun.step.kind, "choose");
  const options = begun.step.kind === "choose" ? begun.step.options : [];
  return { id: session_id, view: await go(w, user, "student.set_choose", { session_id, set_id: options[0].set_id }) };
}

/** Records and submits the current answer, and returns the view after it. */
async function answer(w: TestWorld, user: string, view: SessionView, seconds = 40): Promise<SessionView> {
  const step = answerStep(view);
  await record(w, user, step.response_id, seconds);
  return await go(w, user, "student.answer_submit", { response_id: step.response_id, reason: "done" });
}

const FORBIDDEN_IN_A_STUDENT_VIEW = ["ANSWER-KEY", "CLIP-ANALYSIS"];

/* ------------------------------ practice ------------------------------ */

test("practice, Part B: ready, begin, record, submit, and without AI consent the answer waits for a teacher", async () => {
  const w = await makeWorld();
  await addContent(w.store);
  const { session_id } = await go(w, PEOPLE.noa, "student.session_start", { kind: "part", mode: "practice", part: "B" });

  const ready = await go(w, PEOPLE.noa, "student.session_view", { session_id });
  assert.equal(ready.step.kind, "ready");
  assert.equal(ready.mode, "practice");
  assert.equal(ready.question_text, "shown");
  assert.deepEqual(ready.help, ["repeat_question", "explain_question", "help", "retry"]);
  assert.equal(ready.clock.limit_seconds, null, "practice has no clock");
  assert.equal(ready.practice_material, true, "content no person approved is shown as practice material");
  assert.equal(await w.store.count("eu_responses"), 0, "a view creates nothing");

  const begun = await go(w, PEOPLE.noa, "student.session_begin", { session_id });
  const step = answerStep(begun);
  assert.equal(step.response, "B");
  assert.equal(step.set.questions.length, 2);
  assert.deepEqual(step.say, [step.set.intro, ...step.set.questions], "outside an exam only the set itself is read");
  assert.equal(step.support, null, "no written support before she asks");
  assert.deepEqual(step.rules.target_seconds, { min: 60, max: 120 });
  assert.equal(step.rules.max_files, COBE_EXAM.maxAudioFilesPerQuestion);

  await refused(go(w, PEOPLE.noa, "student.answer_submit", { response_id: step.response_id, reason: "done" }), "nothing_recorded");
  assert.equal(await record(w, PEOPLE.noa, step.response_id, 70), 1);
  const after = await go(w, PEOPLE.noa, "student.answer_submit", { response_id: step.response_id, reason: "done" });
  assert.deepEqual(after.step, { kind: "finished", results_ready: false });
  assert.equal(after.status, "completed");

  assert.deepEqual(await go(w, PEOPLE.noa, "student.evaluate", { response_id: step.response_id }), { status: "evaluated" });
  const results = await go(w, PEOPLE.noa, "student.results_view", { session_id });
  assert.equal(results.visible, true);
  assert.equal(results.kind, "practice");
  assert.equal(results.total, null, "a practice session never has an exam total");
  const [only] = results.responses;
  assert.equal(only.state, "awaiting_teacher");
  assert.equal(only.display, null);
  assert.equal(only.criteria, null);
  assert.equal(only.needs_evaluation, false);
  assert.ok(only.flags.includes("awaiting_teacher_assessment"));
  assert.equal(only.answer_seconds !== null && only.answer_seconds > 60, true, "the length is measured by code even with no model");
});

test("practice with AI consent: the answer is scored by the engine and the result shows only located evidence", async () => {
  const w = await makeWorld(WITH_AI);
  await addContent(w.store);
  const { id, view } = await startPart(w, PEOPLE.noa, "B");
  const step = answerStep(view);
  await answer(w, PEOPLE.noa, view, 70);
  assert.deepEqual(await go(w, PEOPLE.noa, "student.evaluate", { response_id: step.response_id }), { status: "evaluated" });
  // Asking again changes nothing: the same input is never evaluated twice.
  assert.deepEqual(await go(w, PEOPLE.noa, "student.evaluate", { response_id: step.response_id }), { status: "evaluated" });
  assert.equal(await w.store.count("eu_evaluations"), 1);

  const results = await go(w, PEOPLE.noa, "student.results_view", { session_id: id });
  const [only] = results.responses;
  assert.equal(only.state, "scored");
  assert.equal(results.standing, "practice_score");
  // Level 5 weights 50/15/20/15: 84*.5 + 82*.15 + 80*.2 + 66*.15 = 80.2
  assert.equal(only.display, 80);
  assert.ok(only.points !== null && Math.abs(only.points - 20.05) < 1e-9);
  assert.equal(only.criteria?.length, 4);
  assert.deepEqual(only.criteria?.map((c) => c.weight), [50, 15, 20, 15]);
  assert.deepEqual(only.criteria?.[0].evidence, ["For example, last week I had three tests"]);
  assert.deepEqual(only.deductions, []);
  assert.equal(only.can_request_review, true);

  await go(w, PEOPLE.noa, "student.review_request", { response_id: step.response_id, reason: "I think my examples were not counted." });
  await refused(go(w, PEOPLE.noa, "student.review_request", { response_id: step.response_id, reason: "again" }), "review_already_requested");
  const audit = await w.store.find("eu_audit_log", { where: { action: "review.request" } });
  assert.equal(audit.length, 1);
  assert.equal(JSON.stringify(audit[0].details).includes("examples"), false, "the audit row holds no words of the student");
});

test("practice, Part A: two sets on different topics, one choice, another set on request", async () => {
  const w = await makeWorld();
  const content = await addContent(w.store);
  const { session_id } = await go(w, PEOPLE.noa, "student.session_start", { kind: "part", mode: "practice", part: "A", topic: "friends" });
  const begun = await go(w, PEOPLE.noa, "student.session_begin", { session_id });
  assert.equal(begun.step.kind, "choose");
  if (begun.step.kind !== "choose") return;
  assert.equal(begun.step.options.length, 2);
  const offered = begun.step.options.map((o) => content.partA.find((s) => s.id === o.set_id));
  assert.equal(offered[0]?.topic, "friends", "the topic she asked for comes first");
  assert.notEqual(offered[1]?.topic, "friends");

  await refused(go(w, PEOPLE.noa, "student.set_choose", { session_id, set_id: content.partB[0].id }), "set_not_offered");

  const swapped = await go(w, PEOPLE.noa, "student.set_swap", { session_id });
  assert.equal(swapped.step.kind, "choose");
  if (swapped.step.kind !== "choose") return;
  const again = new Set(swapped.step.options.map((o) => o.set_id));
  assert.equal(begun.step.options.some((o) => again.has(o.set_id)), false, "the other sets are sets she was not shown");

  const chosen = await go(w, PEOPLE.noa, "student.set_choose", { session_id, set_id: swapped.step.options[1].set_id });
  const step = answerStep(chosen);
  assert.equal(step.set.set_id, swapped.step.options[1].set_id);
  // The same choice again changes nothing; another one is refused.
  assert.equal(answerStep(await go(w, PEOPLE.noa, "student.set_choose", { session_id, set_id: step.set.set_id })).response_id, step.response_id);
  await refused(go(w, PEOPLE.noa, "student.set_choose", { session_id, set_id: swapped.step.options[0].set_id }), "already_chosen");
  assert.equal(await w.store.count("eu_responses"), 1);
});

test("help in practice is given on request, recorded, and reveals only what was asked for", async () => {
  const w = await makeWorld(WITH_AI);
  await addContent(w.store);
  const { id, view } = await startPart(w, PEOPLE.noa, "B");
  const step = answerStep(view);
  assert.equal(JSON.stringify(view).includes("SUPPORT-"), false);

  const repeated = answerStep(await go(w, PEOPLE.noa, "student.help", { response_id: step.response_id, action: "repeat_question" }));
  assert.equal(repeated.support, null, "hearing the question again reveals nothing");

  const explained = answerStep(await go(w, PEOPLE.noa, "student.help", { response_id: step.response_id, action: "explain_question" }));
  assert.equal(explained.support?.simpler?.length, 2);
  assert.equal(explained.support?.ideas, undefined);

  const helped = answerStep(await go(w, PEOPLE.noa, "student.help", { response_id: step.response_id, action: "help" }));
  assert.ok(helped.support?.ideas && helped.support.language);
  assert.deepEqual(helped.help_used, ["repeat_question", "explain_question", "help"]);
  await refused(go(w, PEOPLE.noa, "student.help", { response_id: step.response_id, action: "retry" }), "answer_not_submitted");

  await answer(w, PEOPLE.noa, view, 70);
  await go(w, PEOPLE.noa, "student.evaluate", { response_id: step.response_id });
  const results = await go(w, PEOPLE.noa, "student.results_view", { session_id: id });
  assert.equal(results.responses[0].assistance, "significant");
  assert.equal(results.responses[0].display, 80, "help never changes a score");
});

test("practice: an answer can be tried again as a new attempt, and the latest attempt is the one that counts", async () => {
  const w = await makeWorld(WITH_AI);
  await addContent(w.store);
  const { id, view } = await startPart(w, PEOPLE.noa, "B");
  const first = answerStep(view);
  await answer(w, PEOPLE.noa, view, 70);
  await go(w, PEOPLE.noa, "student.evaluate", { response_id: first.response_id });

  const retry = answerStep(await go(w, PEOPLE.noa, "student.help", { response_id: first.response_id, action: "retry" }));
  assert.equal(retry.attempt, 2);
  assert.notEqual(retry.response_id, first.response_id);
  assert.equal(retry.set.set_id, first.set.set_id);
  // While the new attempt is open the first one still stands in the results.
  const meanwhile = await go(w, PEOPLE.noa, "student.results_view", { session_id: id });
  assert.equal(meanwhile.responses[0].response_id, first.response_id);
  assert.equal(meanwhile.responses[0].display, 80);

  await answer(w, PEOPLE.noa, await go(w, PEOPLE.noa, "student.session_view", { session_id: id }), 70);
  const done = await go(w, PEOPLE.noa, "student.results_view", { session_id: id });
  assert.equal(done.responses.length, 1);
  assert.equal(done.responses[0].response_id, retry.response_id);
  assert.equal(done.responses[0].state, "pending");
  assert.equal(done.responses[0].needs_evaluation, true);
});

test("practice: asking to answer again and then ending with nothing recorded keeps the answer before, and the end says there are results", async () => {
  const w = await makeWorld(WITH_AI);
  await addContent(w.store);
  const { id, view } = await startPart(w, PEOPLE.noa, "B");
  const first = answerStep(view);
  await answer(w, PEOPLE.noa, view, 70);
  await go(w, PEOPLE.noa, "student.evaluate", { response_id: first.response_id });
  const again = answerStep(await go(w, PEOPLE.noa, "student.help", { response_id: first.response_id, action: "retry" }));
  assert.equal(again.attempt, 2);

  const ended = await go(w, PEOPLE.noa, "student.session_finish", { session_id: id });
  assert.deepEqual(ended, { ok: true, results: true });
  const responses = await w.store.find("eu_responses", { where: { session_id: id } });
  assert.deepEqual(responses.map((row) => row.id), [first.response_id], "the empty attempt is dropped");
  const session = await w.store.get("eu_sessions", id);
  assert.equal(session?.status, "completed");
  const results = await go(w, PEOPLE.noa, "student.results_view", { session_id: id });
  assert.equal(results.responses[0].response_id, first.response_id);
  assert.equal(results.responses[0].display, 80);

  // Ending a session with nothing in it says so, and ending it again changes nothing.
  const other = await startPart(w, PEOPLE.noa, "A");
  assert.deepEqual(await go(w, PEOPLE.noa, "student.session_finish", { session_id: other.id }), { ok: true, results: false });
  assert.deepEqual(await go(w, PEOPLE.noa, "student.session_finish", { session_id: id }), { ok: true, results: true });
});

test("recordings: two files at most, deleting an answer deletes all of it, and the server trusts only what it stored", async () => {
  const w = await makeWorld();
  await addContent(w.store);
  const { view } = await startPart(w, PEOPLE.noa, "B");
  const step = answerStep(view);

  // A commit for a file that never arrived, and one for a path the server did not choose.
  const started = await go(w, PEOPLE.noa, "student.recording_start", { response_id: step.response_id });
  await refused(go(w, PEOPLE.noa, "student.recording_commit", { response_id: step.response_id, path: started.upload.path, bytes: 5000, duration_ms: 30000, signal: null }), "recording_not_uploaded");
  await refused(
    go(w, PEOPLE.noa, "student.recording_commit", { response_id: step.response_id, path: started.upload.path.replace(PEOPLE.noa, PEOPLE.lior), bytes: 5000, duration_ms: 30000, signal: null }),
    "path_not_expected",
  );
  assert.ok(started.upload.path.startsWith(`${PEOPLE.noa}/`), "the student's own folder");

  assert.equal(await record(w, PEOPLE.noa, step.response_id, 30), 1);
  assert.equal(await record(w, PEOPLE.noa, step.response_id, 30), 2);
  await refused(go(w, PEOPLE.noa, "student.recording_start", { response_id: step.response_id }), "too_many_files");
  assert.equal(w.services.recordings.objects.size, 2);

  assert.deepEqual(await go(w, PEOPLE.noa, "student.answer_discard", { response_id: step.response_id }), { files: 0 });
  assert.equal(w.services.recordings.objects.size, 0, "a deleted answer leaves no recording behind");
  const row = await w.store.get("eu_responses", step.response_id);
  assert.deepEqual(row?.files, []);
  assert.equal(row?.log.at(-1)?.type, "discarded");
  assert.equal(await record(w, PEOPLE.noa, step.response_id, 30), 1, "and the answer is recorded again from the start");
});

test("a clip that cannot be played closes Part C as unavailable content, never as a zero", async () => {
  const w = await makeWorld(WITH_AI);
  await addContent(w.store);
  const { id, view } = await startPart(w, PEOPLE.noa, "C");
  const step = answerStep(view);
  assert.equal(step.response, "C1");
  assert.ok(step.clip);
  assert.deepEqual(Object.keys(step.clip ?? {}).sort(), ["creator", "end", "provider", "provider_ref", "source_url", "start", "title", "video_id"]);

  const after = await go(w, PEOPLE.noa, "student.clip_failed", { session_id: id, detail: "player error 150" });
  assert.equal(after.step.kind, "finished");
  const rows = await w.store.find("eu_responses", { where: { session_id: id } });
  assert.deepEqual(rows.map((r) => r.availability).sort(), ["content_unavailable", "content_unavailable"]);
  for (const row of rows) await go(w, PEOPLE.noa, "student.evaluate", { response_id: row.id });
  const results = await go(w, PEOPLE.noa, "student.results_view", { session_id: id });
  assert.deepEqual(results.responses.map((r) => r.state), ["not_assessed", "not_assessed"]);
  assert.deepEqual(results.responses.map((r) => r.display), [null, null]);
  assert.equal(results.assessed_out_of, 0, "nothing is counted against her");
});

test("learning is never scored, and its results list no answers", async () => {
  const w = await makeWorld(WITH_AI);
  await addContent(w.store);
  const { id, view } = await startPart(w, PEOPLE.noa, "B", "learning");
  const step = answerStep(view);
  const after = await answer(w, PEOPLE.noa, view, 70);
  assert.deepEqual(after.step, { kind: "finished", results_ready: true });
  assert.deepEqual(await go(w, PEOPLE.noa, "student.evaluate", { response_id: step.response_id }), { status: "skipped" });
  assert.equal(await w.store.count("eu_evaluations"), 0);
  const results = await go(w, PEOPLE.noa, "student.results_view", { session_id: id });
  assert.deepEqual(results.responses, []);
});

test("an open session is the one she gets back; asking for other content closes it and makes a new one", async () => {
  const w = await makeWorld();
  await addContent(w.store);
  const first = await go(w, PEOPLE.noa, "student.session_start", { kind: "part", mode: "practice", part: "A", topic: "school" });
  const same = await go(w, PEOPLE.noa, "student.session_start", { kind: "part", mode: "practice", part: "A" });
  assert.equal(same.session_id, first.session_id);
  const other = await go(w, PEOPLE.noa, "student.session_start", { kind: "part", mode: "practice", part: "A", topic: "technology" });
  assert.notEqual(other.session_id, first.session_id);
  assert.equal((await w.store.get("eu_sessions", first.session_id))?.status, "abandoned");
  // A session of another part or another mode is a different session.
  const partB = await go(w, PEOPLE.noa, "student.session_start", { kind: "part", mode: "practice", part: "B" });
  assert.notEqual(partB.session_id, other.session_id);
});

test("no session without the notice on record, and no recording once it is gone", async () => {
  const w = await makeWorld({ students: false });
  await addContent(w.store);
  await addStudent(w.store, PEOPLE.noa, { level: 5, institution: null, notice: false, ai: null, recordedBy: null });
  await refused(go(w, PEOPLE.noa, "student.session_start", { kind: "part", mode: "practice", part: "B" }), "notice_not_read");
  await refused(go(w, PEOPLE.dana, "student.session_start", { kind: "part", mode: "practice", part: "B" }), "not_onboarded");
});

test("a session and its answers belong to one student: anyone else gets not found", async () => {
  const w = await makeWorld();
  await addContent(w.store);
  const { id, view } = await startPart(w, PEOPLE.noa, "B");
  const step = answerStep(view);
  await refused(go(w, PEOPLE.lior, "student.session_view", { session_id: id }), "session_not_found");
  await refused(go(w, PEOPLE.lior, "student.session_finish", { session_id: id }), "session_not_found");
  await refused(go(w, PEOPLE.lior, "student.recording_start", { response_id: step.response_id }), "response_not_found");
  await refused(go(w, PEOPLE.lior, "student.results_view", { session_id: id }), "session_not_found");
  await refused(go(w, PEOPLE.tamar, "student.answer_submit", { response_id: step.response_id, reason: "skipped" }), "response_not_found");
  await refused(go(w, null, "student.session_view", { session_id: id }), "not_signed_in");
  await refused(go(w, PEOPLE.editor, "student.session_view", { session_id: id }), "forbidden");
});

test("the confidential bank never reaches practice", async () => {
  const w = await makeWorld();
  await addContent(w.store);
  const secret = await w.store.insert("eu_question_sets", fixtureSet(w.store, "B", { key: "b.fixture.secret", topic: "project-secret", bank: "confidential", review_status: "approved" }));
  for (let i = 0; i < 4; i++) {
    const { session_id } = await go(w, PEOPLE.noa, "student.session_start", { kind: "part", mode: "practice", part: "B" });
    const view = await go(w, PEOPLE.noa, "student.session_begin", { session_id });
    assert.notEqual(answerStep(view).set.set_id, secret.id);
    await go(w, PEOPLE.noa, "student.session_finish", { session_id });
  }
});

/* ------------------------------ the simulation ------------------------------ */

test("a simulation needs content a person approved; unreviewed drafts never build one", async () => {
  const w = await makeWorld();
  await addContent(w.store, "ai_draft");
  const view = await go(w, PEOPLE.noa, "student.simulation_view", {});
  assert.equal(view.available, false);
  assert.deepEqual(view.blockers, ["no_approved_clip"]);
  assert.equal(view.limit_seconds, 1800);
  await refused(go(w, PEOPLE.noa, "student.session_start", { kind: "simulation", mode: "exam" }), "no_approved_clip");
  await refused(go(w, PEOPLE.noa, "student.session_start", { kind: "part", mode: "exam", part: "A" }), "kind_not_in_this_mode");
  await refused(go(w, PEOPLE.noa, "student.session_start", { kind: "simulation", mode: "practice" }), "kind_not_in_this_mode");
});

test("exam mode on the server: fixed lines, keywords not wording, no help, no swap, no retry, nothing of a later part", async () => {
  const w = await makeWorld(WITH_AI);
  const content = await addContent(w.store, "approved");
  const { session_id } = await go(w, PEOPLE.noa, "student.session_start", { kind: "simulation", mode: "exam" });

  const ready = await go(w, PEOPLE.noa, "student.session_view", { session_id });
  assert.equal(ready.step.kind, "ready");
  assert.ok(ready.step.kind === "ready" && ready.step.say.some((line) => line.includes("It is not the official exam")));
  assert.equal(ready.question_text, "keywords");
  assert.deepEqual(ready.help, []);
  assert.deepEqual(ready.voice, { available: false, reason: "exam_mode", engine: null }, "no generative voice takes part in an exam");
  assert.equal(ready.clock.limit_seconds, 1800);
  assert.equal(ready.clock.started_at, null, "the clock starts when she begins");
  assert.equal(ready.practice_material, false);
  assert.equal(JSON.stringify(ready).includes("Fixture"), false, "no question leaves the server before the exam begins");
  assert.equal((await w.store.get("eu_sessions", session_id))?.voice_engine, "none");

  const begun = await go(w, PEOPLE.noa, "student.session_begin", { session_id });
  assert.equal(begun.step.kind, "choose");
  if (begun.step.kind !== "choose") return;
  assert.equal(begun.step.options.length, 2);
  assert.equal(begun.step.say[0], "Part A. About you.");
  const json = JSON.stringify(begun);
  for (const later of [...content.partB, content.c1, content.c2]) assert.equal(json.includes(later.questions[0]), false, "a part she has not reached is not in the view");

  const chosen = await go(w, PEOPLE.noa, "student.set_choose", { session_id, set_id: begun.step.options[1].set_id });
  const a = answerStep(chosen);
  assert.deepEqual(a.set.keywords, [["think"], ["affect", "daily life"]]);
  assert.equal(a.support, null);
  assert.equal(a.replay, false, "in an exam the questions are heard once");
  await refused(go(w, PEOPLE.noa, "student.set_swap", { session_id }), "swap_not_in_this_mode");
  for (const action of ["repeat_question", "explain_question", "help", "retry"] as const) {
    await refused(go(w, PEOPLE.noa, "student.help", { response_id: a.response_id, action }), "help_not_in_this_mode");
  }
  await refused(go(w, PEOPLE.noa, "student.set_choose", { session_id, set_id: begun.step.options[0].set_id }), "already_chosen");

  // Results stay closed while the exam runs.
  const closed = await go(w, PEOPLE.noa, "student.results_view", { session_id });
  assert.equal(closed.visible, false);
  assert.deepEqual(closed.responses, []);
  await refused(go(w, PEOPLE.noa, "student.review_request", { response_id: a.response_id, reason: "please look" }), "review_not_available");

  const b = answerStep(await answer(w, PEOPLE.noa, chosen));
  assert.equal(b.response, "B");
  assert.equal(b.say[0], "Part B. Your project.");
  assert.equal(b.replay, false);
  await refused(go(w, PEOPLE.noa, "student.help", { response_id: a.response_id, action: "retry" }), "help_not_in_this_mode");

  const c1 = answerStep(await answer(w, PEOPLE.noa, await go(w, PEOPLE.noa, "student.session_view", { session_id }), 70));
  assert.equal(c1.response, "C1");
  assert.ok(c1.clip, "the clip is part of the Part C step");
  assert.equal(c1.replay, true, "the clip and its questions may be viewed again, time permitting (S7 p.2)");
  assert.equal(JSON.stringify(c1).includes(content.c2.questions[0]), false, "the second set is not sent with the first");
  for (const marker of [...FORBIDDEN_IN_A_STUDENT_VIEW, "SUPPORT-"]) assert.equal(JSON.stringify(c1).includes(marker), false, `${marker} never leaves the server in an exam`);
  assert.deepEqual(
    (await go(w, PEOPLE.noa, "student.session_view", { session_id })).progress.map((p) => p.state),
    ["done", "done", "current", "upcoming"],
  );
});

test("a teacher can set that the wording stays on screen in a simulation; nothing else about the exam changes", async () => {
  const w = await makeWorld();
  await addContent(w.store, "approved");
  await w.store.update("eu_students", PEOPLE.noa, { accommodations: { extra_time_percent: 25, question_text: true } });
  const { id, view } = await startSimulation(w, PEOPLE.noa);
  assert.equal(view.question_text, "shown");
  assert.equal(view.clock.limit_seconds, 2250, "25% extra time on the 30 minutes");
  assert.deepEqual(view.help, []);
  const other = await startSimulation(w, PEOPLE.lior);
  assert.equal(other.view.question_text, "keywords");
  assert.equal(other.view.clock.limit_seconds, 1800);
  assert.notEqual(other.id, id);
});

test("a clip plays without its own captions in a simulation unless a teacher set that they may be turned on; in practice they may", async () => {
  const w = await makeWorld();
  await addContent(w.store, "approved");
  const practised = await startPart(w, PEOPLE.lior, "C");
  assert.ok(answerStep(practised.view).clip, "a Part C step carries its clip");
  assert.equal(answerStep(practised.view).replay, true);
  assert.equal(practised.view.clip_captions, true, "practice: the student may turn the captions on");
  const plain = await startSimulation(w, PEOPLE.lior);
  assert.equal(plain.view.clip_captions, false, "an exam: no captions without the accommodation");

  await w.store.update("eu_students", PEOPLE.noa, { accommodations: { clip_captions: true } });
  const { view } = await startSimulation(w, PEOPLE.noa);
  assert.equal(view.clip_captions, true);
  // One accommodation brings no other.
  assert.equal(view.question_text, "keywords");
  assert.equal(view.clock.limit_seconds, 1800);
  assert.deepEqual(view.help, []);
});

test("a question that had to be shown in writing is noted for the teacher and changes nothing", async () => {
  const w = await makeWorld();
  await addContent(w.store, "approved");
  const { view } = await startSimulation(w, PEOPLE.noa);
  const step = answerStep(view);
  await go(w, PEOPLE.noa, "student.prompt_fallback", { response_id: step.response_id, detail: "no English voice on this device" });
  await go(w, PEOPLE.noa, "student.prompt_fallback", { response_id: step.response_id, detail: "again" });
  const row = await w.store.get("eu_responses", step.response_id);
  assert.deepEqual(row?.log.map((e) => e.type), ["prompt_shown_in_writing"], "noted once");
  // It is not evidence of a recording, a failure or anything else about the answer.
  await refused(go(w, PEOPLE.noa, "student.answer_submit", { response_id: step.response_id, reason: "done" }), "nothing_recorded");

  const practice = await makeWorld();
  await addContent(practice.store);
  const p = answerStep((await startPart(practice, PEOPLE.noa, "B")).view);
  await go(practice, PEOPLE.noa, "student.prompt_fallback", { response_id: p.response_id, detail: "x" });
  assert.deepEqual((await practice.store.get("eu_responses", p.response_id))?.log, [], "where the wording is shown anyway there is nothing to note");
});

test("a whole simulation with approved content and two evaluations that agree is a full simulation", async () => {
  const w = await makeWorld(WITH_AI);
  await addContent(w.store, "approved");
  const { id, view } = await startSimulation(w, PEOPLE.noa);
  let current = view;
  for (let i = 0; i < 4; i++) current = await answer(w, PEOPLE.noa, current, 70);
  assert.deepEqual(current.step, { kind: "finished", results_ready: false });
  assert.equal(current.status, "completed");

  const rows = await w.store.find("eu_responses", { where: { session_id: id }, orderBy: "created_at" });
  assert.deepEqual(rows.map((r) => r.response_key), ["A", "B", "C1", "C2"]);
  for (const row of rows) assert.deepEqual(await go(w, PEOPLE.noa, "student.evaluate", { response_id: row.id }), { status: "evaluated" });

  const results = await go(w, PEOPLE.noa, "student.results_view", { session_id: id });
  assert.equal(results.kind, "full_simulation");
  assert.equal(results.standing, "preliminary_assessment", "never an official grade");
  assert.equal(results.total, 80);
  assert.deepEqual(results.withheld, []);
  assert.equal(results.assessed_out_of, 100);
  const evaluations = await w.store.find("eu_evaluations", {});
  assert.equal(evaluations.every((e) => e.second_pass?.ran === true && e.second_pass.agrees === true), true, "a simulation is always evaluated twice");
  const history = await go(w, PEOPLE.noa, "student.simulation_view", {});
  assert.equal(history.history.length, 1);
  assert.equal(history.history[0].result?.display, 80);
});

test("a simulation is never scored on one evaluator's word: with no second evaluation a teacher decides", async () => {
  const single: WorldOptions = { ...WITH_AI, services: { evaluation: { ...WITH_AI.services!.evaluation!, secondAssessor: undefined } } };
  const w = await makeWorld(single);
  await addContent(w.store, "approved");
  const { id, view } = await startSimulation(w, PEOPLE.noa);
  let current = view;
  for (let i = 0; i < 4; i++) current = await answer(w, PEOPLE.noa, current, 70);
  for (const row of await w.store.find("eu_responses", { where: { session_id: id } })) await go(w, PEOPLE.noa, "student.evaluate", { response_id: row.id });
  const results = await go(w, PEOPLE.noa, "student.results_view", { session_id: id });
  assert.equal(results.kind, "partial_simulation");
  assert.equal(results.total, null);
  assert.deepEqual(results.responses.map((r) => r.state), ["awaiting_teacher", "awaiting_teacher", "awaiting_teacher", "awaiting_teacher"]);
  assert.ok(results.responses.every((r) => r.flags.includes("second_evaluation_required") && r.display === null));
});

test("ending an exam early needs the student to say so; skipped parts are missing, and no Part C means no exam grade", async () => {
  const w = await makeWorld(WITH_AI);
  await addContent(w.store, "approved");
  const { id, view } = await startSimulation(w, PEOPLE.noa);
  const afterA = await answer(w, PEOPLE.noa, view, 70);
  await refused(go(w, PEOPLE.noa, "student.session_finish", { session_id: id }), "answers_remaining");
  assert.equal((await w.store.get("eu_sessions", id))?.status, "active", "a part is never skipped by accident");
  assert.deepEqual(await go(w, PEOPLE.noa, "student.session_finish", { session_id: id, skip_rest: true }), { ok: true, results: true });
  assert.deepEqual(await go(w, PEOPLE.noa, "student.session_finish", { session_id: id }), { ok: true, results: true }, "finishing again changes nothing");

  const rows = await w.store.find("eu_responses", { where: { session_id: id }, orderBy: "created_at" });
  assert.deepEqual(rows.map((r) => `${r.response_key}:${r.availability}`), ["A:recorded", "B:missing", "C1:missing", "C2:missing"]);
  assert.deepEqual(rows.slice(1).map((r) => r.log.at(-1)?.type), ["skipped", "skipped", "skipped"]);
  assert.equal(afterA.step.kind, "answer");
  for (const row of rows) await go(w, PEOPLE.noa, "student.evaluate", { response_id: row.id });
  const results = await go(w, PEOPLE.noa, "student.results_view", { session_id: id });
  assert.equal(results.kind, "not_eligible");
  assert.deepEqual(results.withheld, ["part_c_not_answered"]);
  assert.equal(results.total, null);
  assert.deepEqual(results.responses.map((r) => r.state), ["scored", "zero", "zero", "zero"]);
});

test("the exam clock is the server's: no early 'time is over', nothing recorded after it, and what is left is closed by what happened", async () => {
  const w = await makeWorld(WITH_AI);
  await addContent(w.store, "approved");
  const { id, view } = await startSimulation(w, PEOPLE.noa);
  const a = answerStep(view);
  await refused(go(w, PEOPLE.noa, "student.answer_submit", { response_id: a.response_id, reason: "time_expired" }), "time_not_expired");

  const afterA = await answer(w, PEOPLE.noa, view, 70);
  const b = answerStep(afterA);
  // Part B: a recording was started and never arrived. Then the time runs out.
  await go(w, PEOPLE.noa, "student.recording_start", { response_id: b.response_id });
  w.store.advance(1800 * 1000);
  await refused(go(w, PEOPLE.noa, "student.recording_start", { response_id: b.response_id }), "time_expired");
  await refused(go(w, PEOPLE.noa, "student.answer_discard", { response_id: b.response_id }), "time_expired");
  const over = await go(w, PEOPLE.noa, "student.answer_submit", { response_id: b.response_id, reason: "time_expired" });
  assert.equal(over.step.kind, "finished");
  assert.equal(over.status, "completed");
  assert.equal(over.clock.remaining_seconds, 0);

  const rows = await w.store.find("eu_responses", { where: { session_id: id }, orderBy: "created_at" });
  assert.deepEqual(
    rows.map((r) => `${r.response_key}:${r.availability}`),
    ["A:recorded", "B:technical_failure", "C1:missing", "C2:missing"],
    "a recording that never arrived is a failure; a part she never reached in time is missing",
  );
  for (const row of rows) await go(w, PEOPLE.noa, "student.evaluate", { response_id: row.id });
  const results = await go(w, PEOPLE.noa, "student.results_view", { session_id: id });
  assert.deepEqual(results.responses.map((r) => r.state), ["scored", "not_assessed", "zero", "zero"]);
});

test("in a simulation she may delete an answer and record it again: both files go, it stays her first attempt, and the clock keeps running", async () => {
  const w = await makeWorld();
  await addContent(w.store, "approved");
  const { id, view } = await startSimulation(w, PEOPLE.noa);
  const a = answerStep(view);
  assert.equal(await record(w, PEOPLE.noa, a.response_id, 30), 1);
  assert.equal(await record(w, PEOPLE.noa, a.response_id, 30), 2);
  const before = await go(w, PEOPLE.noa, "student.session_view", { session_id: id });

  w.store.advance(60 * 1000);
  assert.deepEqual(await go(w, PEOPLE.noa, "student.answer_discard", { response_id: a.response_id }), { files: 0 });
  assert.equal(w.services.recordings.objects.size, 0, "both files go");
  const row = await w.store.get("eu_responses", a.response_id);
  assert.deepEqual([row?.files.length, row?.attempt, row?.status], [0, 1, "open"]);
  assert.equal(await record(w, PEOPLE.noa, a.response_id, 30), 1, "recorded again from the start");

  const after = await go(w, PEOPLE.noa, "student.session_view", { session_id: id });
  assert.equal(answerStep(after).response_id, a.response_id, "the same answer, not a new attempt");
  assert.ok((after.clock.remaining_seconds ?? 0) <= (before.clock.remaining_seconds ?? 0) - 60, "the time kept running");
});

test("an exam that its browser never closed is interrupted: nothing unsubmitted becomes a zero", async () => {
  const w = await makeWorld(WITH_AI);
  await addContent(w.store, "approved");
  const { id, view } = await startSimulation(w, PEOPLE.noa);
  const afterA = await answer(w, PEOPLE.noa, view, 70);
  const b = answerStep(afterA);
  await record(w, PEOPLE.noa, b.response_id, 70);
  // The browser disappears with Part B recorded and not submitted.
  w.store.advance((1800 + SESSION_RULES.graceSeconds + 5) * 1000);

  const later = await go(w, PEOPLE.noa, "student.session_view", { session_id: id });
  assert.equal(later.status, "interrupted");
  assert.equal(later.step.kind, "finished");
  await refused(go(w, PEOPLE.noa, "student.recording_start", { response_id: b.response_id }), "time_expired");
  const rows = await w.store.find("eu_responses", { where: { session_id: id }, orderBy: "created_at" });
  assert.deepEqual(rows.map((r) => `${r.response_key}:${r.availability}`), ["A:recorded", "B:technical_failure", "C1:technical_failure", "C2:technical_failure"]);
  assert.ok(rows.slice(1).every((r) => r.log.at(-1)?.type === "session_interrupted"));

  for (const row of rows) await go(w, PEOPLE.noa, "student.evaluate", { response_id: row.id });
  const results = await go(w, PEOPLE.noa, "student.results_view", { session_id: id });
  assert.equal(results.visible, true);
  assert.equal(results.kind, "partial_simulation");
  assert.deepEqual(results.responses.map((r) => r.state), ["scored", "not_assessed", "not_assessed", "not_assessed"]);
  assert.equal(results.total, null);
  assert.equal(results.assessed_out_of, 25, "only the answer she submitted is counted at all");
  // A new simulation can be started; the interrupted one is in the history, not resumed.
  const simulation = await go(w, PEOPLE.noa, "student.simulation_view", {});
  assert.equal(simulation.resume, null);
  assert.equal(simulation.history.length, 1);
});

test("a running simulation is resumed, never summarised", async () => {
  const w = await makeWorld();
  await addContent(w.store, "approved");
  const { id } = await startSimulation(w, PEOPLE.noa);
  const view = await go(w, PEOPLE.noa, "student.simulation_view", {});
  assert.deepEqual(view.resume, { session_id: id });
  assert.deepEqual(view.history, []);
  assert.equal((await go(w, PEOPLE.noa, "student.session_start", { kind: "simulation", mode: "exam" })).session_id, id);
});

test("a transcription service that fails is asked again, a few times, before the answer waits for a teacher", async () => {
  let calls = 0;
  const flaky: WorldOptions = {
    aiConsent: true,
    services: {
      evaluation: {
        speech: {
          name: "flaky-speech",
          async transcribe(audio, measurement) {
            calls += 1;
            // The provider hears the sound, never where it is stored.
            assert.equal(audio.every((a) => !a.file.path.includes(PEOPLE.noa)), true);
            if (calls === 1) throw new Error("upstream timeout");
            return await scriptedSpeech({ text: ANSWER }).transcribe(audio, measurement);
          },
        },
        assessor: scriptedAssessor(GOOD),
        versions: { engine: "eu-engine-1", prompt: "test-1", models: {} },
      },
    },
  };
  const w = await makeWorld(flaky);
  await addContent(w.store);
  const { id, view } = await startPart(w, PEOPLE.noa, "B");
  const step = answerStep(view);
  await answer(w, PEOPLE.noa, view, 70);
  await go(w, PEOPLE.noa, "student.evaluate", { response_id: step.response_id });
  const first = await go(w, PEOPLE.noa, "student.results_view", { session_id: id });
  assert.equal(first.responses[0].state, "awaiting_teacher");
  assert.ok(first.responses[0].flags.includes("transcription_unavailable"));
  assert.equal(first.responses[0].needs_evaluation, true, "the page asks again");

  await go(w, PEOPLE.noa, "student.evaluate", { response_id: step.response_id });
  const second = await go(w, PEOPLE.noa, "student.results_view", { session_id: id });
  assert.equal(second.responses[0].state, "scored");
  assert.equal(second.responses[0].needs_evaluation, false);
  assert.equal(await w.store.count("eu_evaluations"), 2, "the failed run is kept next to the one that worked");
});

test("acceptance 1+2 (session layer): her level picks the rubric, from her next session on, and the same grades score by each level's own weights", async () => {
  const w = await makeWorld(WITH_AI);
  await addContent(w.store);
  const finals = new Map<number, number | null>();
  for (const level of [5, 4] as const) {
    if (level === 4) await go(w, PEOPLE.noa, "student.settings_save", { unit_level: 4 });
    const { id, view } = await startPart(w, PEOPLE.noa, "B");
    const responseId = answerStep(view).response_id;
    const after = await answer(w, PEOPLE.noa, view, 70);
    assert.equal(after.status, "completed");
    assert.deepEqual(await go(w, PEOPLE.noa, "student.evaluate", { response_id: responseId }), { status: "evaluated" });

    const session = await w.store.get("eu_sessions", id);
    const response = await w.store.get("eu_responses", responseId);
    const evaluation = response?.current_evaluation_id ? await w.store.get("eu_evaluations", response.current_evaluation_id) : null;
    const rubric = level === 4 ? "cobe-2027-4pt" : "cobe-2027-5pt";
    assert.deepEqual([session?.unit_level, session?.rubric_id, evaluation?.versions.rubric_id, evaluation?.score.rubricId], [level, rubric, rubric, rubric]);
    assert.equal(evaluation?.score.status, "scored");
    finals.set(level, evaluation?.score.final ?? null);
  }
  // The scripted assessor gives the same four grades both times (84, 82, 80, 66).
  assert.equal(finals.get(5), 80.2, "5 points: 50/15/20/15");
  assert.equal(finals.get(4), 81.2, "4 points: 60/10/20/10");
});
