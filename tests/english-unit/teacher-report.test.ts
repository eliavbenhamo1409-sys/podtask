/**
 * The report a teacher prints about one student, and the list of students
 * she can make one on.
 *
 * What these tests hold the server to:
 *  - every number in the report is the number her session page shows, with
 *    the same standing and source, and the report makes none of its own;
 *  - an answer without a score in force prints without one;
 *  - nothing a printed page may not carry reaches it: no transcript, no
 *    evidence quote, no assessor reasoning, no question text, no answer key,
 *    no recording path, no teacher's reason and no student's request;
 *  - opening it adds no row to the audit log, like her student page;
 *  - the list names the students of her active classes only.
 *
 * Runs on the in-memory store, and again on Postgres (on-postgres.test.ts).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { call, type EuActionName, type EuInput, type EuOutput, type SessionView } from "../../supabase/functions/_shared/english-unit/index.ts";
import { EU_REGISTRY } from "../../supabase/functions/_shared/english-unit/api/actions.ts";
import { draft, scriptedAssessor, scriptedSpeech, synthRecording, type AssessorScript } from "../../supabase/functions/_shared/english-unit/evaluation/mock-provider.ts";
import type { ResponseResult } from "../../supabase/functions/_shared/english-unit/results.ts";
import type { EvaluationService } from "../../supabase/functions/_shared/english-unit/services.ts";
import { addContent, makeWorld, PEOPLE, type TestWorld } from "../../supabase/functions/_shared/english-unit/testing/world.ts";
import { CRITERION_KEYS } from "../../supabase/functions/_shared/english-unit/types.ts";

const ANSWER =
  "I think students should have less homework. We are at school until three and then we have more work at home. " +
  "For example, last week I had three tests and I also had to finish a project. " +
  "If we had less homework, I could play basketball with my friends and sleep more. " +
  "So in my opinion less homework will make our daily life better.";

const RATIONALE = "RATIONALE-MARK the assessor's reasoning";

const SCRIPT: AssessorScript = {
  coverage: {
    questions: [
      { addressed: true, evidence: [{ quote: "I think students should have less homework" }], note: "" },
      { addressed: true, evidence: [{ quote: "I could play basketball with my friends and sleep more" }], note: "" },
    ],
    elements_met: [],
    inaccuracies: [],
  },
  criteria: {
    topic_development: draft(84, "For example, last week I had three tests", { rationale: RATIONALE }),
    vocabulary: draft(80, "finish a project", { rationale: RATIONALE }),
    language: draft(66, "less homework will make our daily life better", { rationale: RATIONALE }),
  },
  delivery: draft(82, "", { rationale: RATIONALE, audio_moments: [{ at: 12, note: "steady pace" }] }),
};

const PROVIDERS: EvaluationService = {
  speech: scriptedSpeech({ text: ANSWER }),
  assessor: scriptedAssessor(SCRIPT),
  secondAssessor: scriptedAssessor(SCRIPT, "second"),
  versions: { engine: "eu-engine-1", prompt: "test-1", models: { assessor: "scripted" } },
};

const TEACHER_GRADES = { topic_development: 80, delivery: 75, vocabulary: 70, language: 70 };
const ADJUST_REASON = "REASON-MARK her examples were clearer than the draft says.";
const RETURN_REASON = "RETURN-MARK the recording cuts off, please record it again.";
const REQUEST_REASON = "REQUEST-MARK I answered both questions, can my teacher listen?";

function go<N extends EuActionName>(w: TestWorld, user: string | null, name: N, input: EuInput<N>): Promise<EuOutput<N>> {
  return call(EU_REGISTRY, w.as(user), name, input);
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

async function practice(w: TestWorld, user: string, part: "A" | "B", mode: "practice" | "learning" = "practice"): Promise<{ sessionId: string; responseId: string }> {
  const { session_id } = await go(w, user, "student.session_start", { kind: "part", mode, part });
  let view = await go(w, user, "student.session_begin", { session_id });
  if (view.step.kind === "choose") view = await go(w, user, "student.set_choose", { session_id, set_id: view.step.options[0].set_id });
  const { responseId } = await answer(w, user, view);
  if (mode === "practice") await go(w, user, "student.evaluate", { response_id: responseId });
  return { sessionId: session_id, responseId };
}

async function evaluationOf(w: TestWorld, responseId: string): Promise<string> {
  const row = await w.store.get("eu_responses", responseId);
  assert.ok(row?.current_evaluation_id, "the answer has an evaluation");
  return row.current_evaluation_id;
}

/**
 * Noa's history: a practice of Part B with a draft score and a school
 * assessment, a practice of Part A her teacher regraded, a learning session,
 * and a full simulation with one answer approved, one sent back, one she
 * asked a teacher to look at and one left as a draft.
 */
async function history(w: TestWorld): Promise<{ simulation: string[]; adjusted: string }> {
  const draftPractice = await practice(w, PEOPLE.noa, "B");
  await go(w, PEOPLE.tamar, "teacher.school_assessment_create", { session_id: draftPractice.sessionId, title: "School rubric", score: 8, max_score: 10, comment: "Shared with her parents" });

  const regraded = await practice(w, PEOPLE.noa, "A");
  await go(w, PEOPLE.tamar, "teacher.review_decide", { response_id: regraded.responseId, evaluation_id: await evaluationOf(w, regraded.responseId), decision: "adjusted", criteria: TEACHER_GRADES, reason: ADJUST_REASON });

  await practice(w, PEOPLE.noa, "B", "learning");

  const { session_id } = await go(w, PEOPLE.noa, "student.session_start", { kind: "simulation", mode: "exam" });
  const begun = await go(w, PEOPLE.noa, "student.session_begin", { session_id });
  let view = await go(w, PEOPLE.noa, "student.set_choose", { session_id, set_id: begun.step.kind === "choose" ? begun.step.options[0].set_id : "" });
  const simulation: string[] = [];
  for (let i = 0; i < 4; i++) {
    const done = await answer(w, PEOPLE.noa, view);
    simulation.push(done.responseId);
    view = done.view;
  }
  assert.equal(view.status, "completed");
  for (const id of simulation) await go(w, PEOPLE.noa, "student.evaluate", { response_id: id });
  const [a, b, c1] = simulation;
  await go(w, PEOPLE.tamar, "teacher.review_decide", { response_id: a, evaluation_id: await evaluationOf(w, a), decision: "approved" });
  await go(w, PEOPLE.noa, "student.review_request", { response_id: b, reason: REQUEST_REASON });
  await go(w, PEOPLE.tamar, "teacher.review_decide", { response_id: c1, evaluation_id: await evaluationOf(w, c1), decision: "returned", reason: RETURN_REASON });
  return { simulation, adjusted: regraded.responseId };
}

test("the report prints each session as her session page reads it, and makes no number of its own", async () => {
  const w = await makeWorld({ aiConsent: true, services: { evaluation: PROVIDERS } });
  await addContent(w.store, "approved");
  const { simulation, adjusted } = await history(w);

  const report = await go(w, PEOPLE.tamar, "teacher.student_report", { student_id: PEOPLE.noa });
  const page = await go(w, PEOPLE.tamar, "teacher.student_view", { student_id: PEOPLE.noa });

  // Who, where and when, as her page names them.
  assert.deepEqual(report.student, { id: PEOPLE.noa, name: page.student.name, unit_level: page.student.unit_level });
  assert.deepEqual(report.class, page.class);
  assert.equal(report.produced.by, (await go(w, PEOPLE.tamar, "teacher.home", {})).teacher.name);
  assert.ok(!Number.isNaN(Date.parse(report.produced.at)));
  assert.deepEqual([report.goal, report.skills, report.school_assessments, report.cut], [page.goal, page.skills, page.school_assessments, false]);
  assert.deepEqual(report.school_assessments.map((one) => [one.title, one.score, one.max_score, one.comment]), [["School rubric", 8, 10, "Shared with her parents"]]);

  // Her history, in her page's order, each session as the session page reads it.
  assert.deepEqual(
    report.sessions.map((session) => session.session_id),
    page.sessions.map((session) => session.session_id),
  );
  assert.deepEqual(
    report.sessions.map((session) => [session.kind, session.mode]),
    [
      ["simulation", "exam"],
      ["part", "learning"],
      ["part", "practice"],
      ["part", "practice"],
    ],
  );
  for (const session of report.sessions) {
    const shown = await go(w, PEOPLE.tamar, "teacher.session_view", { session_id: session.session_id });
    if (shown.result === null) {
      assert.equal(session.result, null, "a learning session has no result");
      assert.ok(session.answers.every((one) => one.status === null && one.display === null && one.criteria === null && one.source === null));
      continue;
    }
    assert.deepEqual(session.result, {
      kind: shown.result.kind,
      standing: shown.result.standing,
      total: shown.result.total,
      total_display: shown.result.totalDisplay,
      withheld: shown.result.withheld.filter((code) => code !== "not_a_simulation"),
    });
    assert.deepEqual(
      session.answers.map((one) => [one.response, one.status, one.display, one.source, one.reviewed, one.returned]),
      shown.result.responses.map((one) => [one.response, one.status, one.display, one.source, one.reviewed, one.returned]),
    );
    const responses: ResponseResult[] = shown.result.responses;
    for (const [index, one] of session.answers.entries()) {
      const same = responses[index];
      if (one.criteria === null) assert.ok(same.display === null || same.score?.status !== "scored", `${one.response}: grades are printed for every score in force`);
      else assert.deepEqual(one.criteria.map((criterion) => criterion.score), CRITERION_KEYS.map((key) => same.score?.criteria[key].score), one.response);
      assert.equal(one.points, same.display === null ? null : (same.score?.points ?? null));
    }
  }

  // The simulation: approved, waiting with her request, sent back, a draft; no total while one answer has no score.
  const exam = report.sessions[0];
  assert.deepEqual(
    exam.answers.map((one) => [one.response, one.source, one.reviewed, one.returned, one.display === null]),
    [
      ["A", "evaluation", true, false, false],
      ["B", "evaluation", false, false, false],
      ["C1", null, false, true, true],
      ["C2", "evaluation", false, false, false],
    ],
  );
  assert.deepEqual([exam.answers[2].criteria, exam.answers[2].points], [null, null], "an answer sent back prints with no number");
  assert.deepEqual([exam.result?.total, exam.result?.total_display], [null, null]);
  assert.equal(simulation.length, 4);

  // The regraded practice of Part A: her own grades, as she gave them.
  const regraded = report.sessions.find((session) => session.mode === "practice" && session.part === "A")?.answers[0];
  assert.ok(regraded);
  assert.equal(regraded.source, "teacher");
  assert.deepEqual(Object.fromEntries((regraded.criteria ?? []).map((criterion) => [criterion.key, criterion.score])), TEACHER_GRADES);
  assert.ok(adjusted);
});

test("nothing a printed page may not carry reaches the report", async () => {
  const w = await makeWorld({ aiConsent: true, services: { evaluation: PROVIDERS } });
  await addContent(w.store, "approved");
  await history(w);
  const logged = (await w.store.find("eu_audit_log")).length;
  const printed = JSON.stringify(await go(w, PEOPLE.tamar, "teacher.student_report", { student_id: PEOPLE.noa }));
  // It holds nothing whose opening the log records (her recordings, transcripts and words), so it adds no row.
  assert.equal((await w.store.find("eu_audit_log")).length, logged, "opening the report writes to the audit log");

  const sets = await w.store.find("eu_question_sets");
  const responses = await w.store.find("eu_responses");
  const never = [
    // her words, and the quotes an assessment took from them
    ...ANSWER.split(". ").map((sentence) => sentence.slice(0, 30)),
    "basketball",
    "steady pace",
    RATIONALE,
    // what people typed that was not written for the report
    ADJUST_REASON,
    RETURN_REASON,
    REQUEST_REASON,
    // the content: questions, answer keys, written support, a clip's analysis
    ...sets.flatMap((set) => [set.intro, ...set.questions]),
    "ANSWER-KEY",
    "SUPPORT-",
    "CLIP-ANALYSIS",
    // where her recordings are kept
    ...responses.flatMap((row) => row.files.map((file) => file.path)),
  ].filter((text) => text.length > 0);
  for (const text of never) assert.equal(printed.includes(text), false, `the report holds ${JSON.stringify(text)}`);
});

test("the report list names the students of her active classes, by class and by name", async () => {
  const w = await makeWorld();
  const index = await go(w, PEOPLE.tamar, "teacher.report_index", {});
  const home = await go(w, PEOPLE.tamar, "teacher.home", {});
  assert.deepEqual(
    index.classes.map((klass) => [klass.id, klass.name, klass.unit_level]),
    home.classes.filter((klass) => klass.status === "active").map((klass) => [klass.id, klass.name, klass.unit_level]),
  );
  assert.deepEqual(
    index.classes.map((klass) => klass.students.map((student) => student.name)),
    home.classes.filter((klass) => klass.status === "active").map(() => ["Lior Cohen", "Noa Levi"]),
  );
  // Another school's teacher: her own class and student, nobody of Tamar's.
  const other = await go(w, PEOPLE.rami, "teacher.report_index", {});
  assert.deepEqual(other.classes.map((klass) => [klass.name, klass.students.map((student) => student.id)]), [["Grade 11 B", [PEOPLE.maya]]]);
});
