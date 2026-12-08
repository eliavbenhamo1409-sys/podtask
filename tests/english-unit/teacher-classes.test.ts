/**
 * A teacher's classes and students, through the dispatcher: her home, a
 * class, her students' activity, one student and one session; renaming,
 * archiving and restoring a class, removing a student, accommodations, and
 * the school's own assessment.
 *
 * What these tests hold the server to:
 *  - every list is the scope rule's list: a student she does not teach now
 *    is in none of them, and an archived class teaches nobody;
 *  - her screens count by the student's own rules: a student's row, goal,
 *    skills and history agree with what the student's progress screen shows;
 *  - nothing of the student's project, feedback or words reaches these
 *    views, and an analysis that was flagged is never mentioned at all;
 *  - every change is in the audit log once, with no value in it, and a call
 *    that changes nothing leaves no row;
 *  - a list costs a fixed number of reads, however many students or sessions.
 *
 * Runs on the in-memory store, and again on Postgres (on-postgres.test.ts).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { call, EuError, type EuActionName, type EuInput, type EuOutput, type SessionView } from "../../supabase/functions/_shared/english-unit/index.ts";
import { EU_REGISTRY } from "../../supabase/functions/_shared/english-unit/api/actions.ts";
import { draft, scriptedAssessor, scriptedSpeech, synthRecording, type AssessorScript } from "../../supabase/functions/_shared/english-unit/evaluation/mock-provider.ts";
import type { EvaluationService } from "../../supabase/functions/_shared/english-unit/services.ts";
import type { EuStore } from "../../supabase/functions/_shared/english-unit/store.ts";
import type { EuLearningProfileRow, SessionGoal, SkillEstimate } from "../../supabase/functions/_shared/english-unit/tables.ts";
import { addContent, addMember, addStudent, makeWorld, PEOPLE, SCHOOL_1, type TestWorld } from "../../supabase/functions/_shared/english-unit/testing/world.ts";
import { classSnapshot } from "../../supabase/functions/_shared/english-unit/views/teacher.ts";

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

function providers(text = ANSWER): EvaluationService {
  return {
    speech: scriptedSpeech({ text }),
    assessor: scriptedAssessor(GOOD),
    secondAssessor: scriptedAssessor(GOOD, "second"),
    versions: { engine: "eu-engine-1", prompt: "test-1", models: { assessor: "scripted" } },
  };
}

/** A student of Tamar's second class, when a test makes one. */
const OTHER = "aaaaaaaa-0000-4000-a000-000000000021";

/** Words planted where a student's own things live. None may reach a teacher's lists. */
const MARKERS = {
  guardian: "Rivka-Guardian-Marker",
  projectTitle: "Project-Title-Marker",
  projectTopic: "Project-Topic-Marker",
  transcript: "Transcript-Marker-Words",
  feedback: "Feedback-Marker-Text",
  request: "Review-Request-Marker",
} as const;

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

/** A session of one part with its one answer, which ends the session (and the answer evaluated, unless told not to). */
async function practice(w: TestWorld, user: string, options: { part?: "A" | "B"; mode?: "practice" | "learning"; evaluate?: boolean } = {}): Promise<{ sessionId: string; responseId: string }> {
  const { session_id } = await go(w, user, "student.session_start", { kind: "part", mode: options.mode ?? "practice", part: options.part ?? "B" });
  let view = await go(w, user, "student.session_begin", { session_id });
  // Part A starts with the choice of a topic.
  if (view.step.kind === "choose") view = await go(w, user, "student.set_choose", { session_id, set_id: view.step.options[0].set_id });
  const { responseId } = await answer(w, user, view);
  if (options.evaluate !== false) await go(w, user, "student.evaluate", { response_id: responseId });
  return { sessionId: session_id, responseId };
}

/** A whole simulation, every answer recorded: the session completes. */
async function simulation(w: TestWorld, user: string): Promise<string> {
  const { session_id } = await go(w, user, "student.session_start", { kind: "simulation", mode: "exam" });
  const begun = await go(w, user, "student.session_begin", { session_id });
  assert.equal(begun.step.kind, "choose");
  let view = await go(w, user, "student.set_choose", { session_id, set_id: begun.step.kind === "choose" ? begun.step.options[0].set_id : "" });
  for (let i = 0; i < 4; i++) view = (await answer(w, user, view)).view;
  assert.equal(view.status, "completed");
  return session_id;
}

function estimate(value: number | null): SkillEstimate {
  return { estimate: value, support: 3, sessions: 3, updated_at: "2026-12-07T00:00:00.000Z" };
}

const GOAL: SessionGoal = { skill: "give_reasons", statement: { he: "goal he", en: "goal en" }, secondary: [] };

async function putProfile(store: EuStore, studentId: string, skills: Record<string, SkillEstimate>, goal: SessionGoal | null = null): Promise<void> {
  await store.insert("eu_learning_profiles", { student_id: studentId, skills, goal, updated_at: store.now() });
}

/* ------------------------------ her home ------------------------------ */

test("her home lists every class of hers, archived ones too, and counts only the students she teaches now", async () => {
  const w = await makeWorld();
  await addContent(w.store);
  await practice(w, PEOPLE.noa); // no AI consent: the answer waits for its teacher
  await practice(w, PEOPLE.maya); // Rami's student, another school
  const second = await go(w, PEOPLE.tamar, "teacher.class_create", { name: "Yud-Bet 4", unit_level: 4, grade: 12 });
  await go(w, PEOPLE.tamar, "teacher.class_update", { class_id: second.class_id, status: "archived" });

  const home = await go(w, PEOPLE.tamar, "teacher.home", {});
  assert.deepEqual(home.teacher, { name: "Tamar Golan", has_school: true });
  assert.deepEqual(
    home.classes.map((c) => [c.name, c.unit_level, c.grade, c.status, c.students, c.awaiting_review]),
    [
      ["Yud-Alef 3", 5, 11, "active", 2, 1],
      ["Yud-Bet 4", 4, 12, "archived", 0, 0],
    ],
  );
  // The numbers come from the queue's own loader: the home and the queue never disagree.
  assert.equal(home.awaiting_review, (await go(w, PEOPLE.tamar, "teacher.review_queue", {})).items.length);
  assert.equal(home.awaiting_review, 1);
  // The class screen says whose answer it is.
  assert.deepEqual(
    (await go(w, PEOPLE.tamar, "teacher.class_view", { class_id: w.classes.tamar.id })).students.map((row) => [row.name, row.awaiting_review, row.ai_consent, row.ai_basis]),
    [
      ["Noa Levi", 1, "missing", null],
      ["Lior Cohen", 0, "missing", null],
    ],
  );

  // Another teacher of the same school: her own class, nobody of Tamar's.
  assert.deepEqual(
    (await go(w, PEOPLE.yael, "teacher.home", {})).classes.map((c) => [c.name, c.students, c.awaiting_review]),
    [["Yud-Bet 1", 0, 0]],
  );
  // A teacher without a school has no class yet, and the screen can say why.
  const newcomer = "bbbbbbbb-0000-4000-a000-000000000077";
  w.store.setActor({ userId: newcomer, roles: ["teacher"], institutionId: null, displayName: "New Teacher" });
  assert.deepEqual(await go(w, newcomer, "teacher.home", {}), { teacher: { name: "New Teacher", has_school: false }, classes: [], awaiting_review: 0 });

  // Noa leaves the class: her answer leaves Tamar's numbers with her.
  await go(w, PEOPLE.noa, "student.class_leave", {});
  const after = await go(w, PEOPLE.tamar, "teacher.home", {});
  assert.deepEqual(after.classes.map((c) => [c.students, c.awaiting_review]), [[1, 0], [0, 0]]);
  assert.equal(after.awaiting_review, 0);
});

/* ------------------------------ a class ------------------------------ */

test("a class is renamed, archived and restored: each change is logged once and without a value, and archiving retires the join code", async () => {
  const w = await makeWorld();
  const klass = w.classes.tamar.id;
  const { join_code } = await go(w, PEOPLE.tamar, "teacher.class_code_reset", { class_id: klass });
  assert.equal((await go(w, PEOPLE.tamar, "teacher.class_view", { class_id: klass })).class.has_join_code, true);

  assert.deepEqual(await go(w, PEOPLE.tamar, "teacher.class_update", { class_id: klass, name: "  Yud-Alef 3 English " }), { ok: true });
  assert.equal((await w.store.get("eu_classes", klass))?.name, "Yud-Alef 3 English");
  // The same name again, the status it already has, or nothing at all: nothing changes and nothing is logged.
  await go(w, PEOPLE.tamar, "teacher.class_update", { class_id: klass, name: "Yud-Alef 3 English" });
  await go(w, PEOPLE.tamar, "teacher.class_update", { class_id: klass, status: "active" });
  await go(w, PEOPLE.tamar, "teacher.class_update", { class_id: klass });
  assert.deepEqual((await auditRows(w, "class.update")).map((row) => row.details), [{ fields: ["name"] }]);

  await go(w, PEOPLE.tamar, "teacher.class_update", { class_id: klass, status: "archived" });
  const archived = await go(w, PEOPLE.tamar, "teacher.class_view", { class_id: klass });
  assert.deepEqual(
    [archived.class.status, archived.class.has_join_code, archived.students, archived.students_with_practice, archived.awaiting_review, archived.gaps],
    ["archived", false, [], 0, 0, []],
  );
  assert.equal((await w.store.get("eu_classes", klass))?.join_code_hash, null);
  // The old code joins nobody, and an archived class teaches nobody.
  assert.deepEqual(await go(w, PEOPLE.dana, "student.class_join", { code: join_code }), { joined: false, problem: "not_found", class: null });
  await refused(go(w, PEOPLE.tamar, "teacher.student_view", { student_id: PEOPLE.noa }), "student_not_found");
  assert.deepEqual((await go(w, PEOPLE.tamar, "teacher.home", {})).classes.map((c) => [c.status, c.students]), [["archived", 0]]);

  // Restored: her students are back, and the class has no code until she makes one.
  await go(w, PEOPLE.tamar, "teacher.class_update", { class_id: klass, status: "active" });
  const restored = await go(w, PEOPLE.tamar, "teacher.class_view", { class_id: klass });
  assert.deepEqual([restored.class.status, restored.class.has_join_code, restored.students.map((s) => s.name)], ["active", false, ["Noa Levi", "Lior Cohen"]]);
  assert.deepEqual(await go(w, PEOPLE.dana, "student.class_join", { code: join_code }), { joined: false, problem: "not_found", class: null });
  await go(w, PEOPLE.tamar, "teacher.class_code_reset", { class_id: klass });
  assert.equal((await go(w, PEOPLE.tamar, "teacher.class_view", { class_id: klass })).class.has_join_code, true);

  assert.deepEqual(
    (await auditRows(w, "class.update")).map((row) => [row.target_id, row.details]),
    [
      [klass, { fields: ["name"] }],
      [klass, { fields: ["status"], status: { from: "active", to: "archived" } }],
      [klass, { fields: ["status"], status: { from: "archived", to: "active" } }],
    ],
  );
  await refused(go(w, PEOPLE.tamar, "teacher.class_update", { class_id: klass, name: "  " }), "name_too_short");
  await refused(go(w, PEOPLE.tamar, "teacher.class_update", { class_id: klass, status: "deleted" as "active" }), "status_not_allowed");
  await refused(go(w, PEOPLE.yael, "teacher.class_update", { class_id: klass, name: "Mine now" }), "class_not_found");
});

test("a class screen: each row counts by the student's own rules, and the class's picture is counted skill by skill", async () => {
  const w = await makeWorld({ aiConsent: true, services: { evaluation: providers() } });
  await addContent(w.store);
  const klass = w.classes.tamar.id;
  // Noa: two practice answers, and a session she left before answering. Lior: one answer in learning mode.
  await practice(w, PEOPLE.noa, { part: "B" });
  await practice(w, PEOPLE.noa, { part: "A" });
  const { session_id: left } = await go(w, PEOPLE.noa, "student.session_start", { kind: "part", mode: "practice", part: "B" });
  await go(w, PEOPLE.noa, "student.session_begin", { session_id: left });
  await go(w, PEOPLE.noa, "student.session_finish", { session_id: left });
  await practice(w, PEOPLE.lior, { part: "B", mode: "learning", evaluate: false });
  await go(w, PEOPLE.tamar, "teacher.accommodation_set", { student_id: PEOPLE.lior, extra_time_percent: 25, question_text: true });
  await putProfile(w.store, PEOPLE.noa, { give_reasons: estimate(0.3), speak_fluently: estimate(0.8), use_varied_words: estimate(0.2) }, GOAL);
  // Lior's goal names a skill the unit no longer has: no screen shows it.
  await putProfile(w.store, PEOPLE.lior, { give_reasons: estimate(0.4), develop_ideas: estimate(0.6), speak_clearly: estimate(null) }, { ...GOAL, skill: "retired_skill" });
  // Dana joins with the class's code and has not practised yet; another student is in Tamar's second class.
  const { join_code } = await go(w, PEOPLE.tamar, "teacher.class_code_reset", { class_id: klass });
  assert.equal((await go(w, PEOPLE.dana, "student.class_join", { code: join_code })).joined, true);
  const second = await go(w, PEOPLE.tamar, "teacher.class_create", { name: "Yud-Bet 4", unit_level: 4, grade: 12 });
  w.store.setActor({ userId: OTHER, roles: ["student"], institutionId: SCHOOL_1, displayName: "Other Student" });
  await addStudent(w.store, OTHER, { level: 4, institution: SCHOOL_1, ai: null, recordedBy: null });
  await addMember(w.store, second.class_id, OTHER);
  await practice(w, OTHER, { part: "B" });

  const view = await go(w, PEOPLE.tamar, "teacher.class_view", { class_id: klass });
  assert.deepEqual(view.students.map((row) => row.name), ["Noa Levi", "Lior Cohen", "Dana Mizrahi"]);
  assert.deepEqual((await go(w, PEOPLE.tamar, "teacher.class_view", { class_id: second.class_id })).students.map((row) => row.name), ["Other Student"]);
  assert.deepEqual((await go(w, PEOPLE.tamar, "teacher.home", {})).classes.map((c) => [c.name, c.students]), [["Yud-Alef 3", 3], ["Yud-Bet 4", 1]]);
  const dana = view.students.find((row) => row.student_id === PEOPLE.dana);
  assert.deepEqual([dana?.unit_level, dana?.sessions, dana?.simulations, dana?.last_activity_at, dana?.ai_consent], [4, 0, 0, null, "missing"]);
  assert.deepEqual(view.class, { id: klass, name: "Yud-Alef 3", unit_level: 5, grade: 11, status: "active", has_join_code: true });
  const noa = view.students.find((row) => row.student_id === PEOPLE.noa);
  const lior = view.students.find((row) => row.student_id === PEOPLE.lior);
  assert.ok(noa && lior);
  // The session she left with no answer is not practice; a learning session with an answer is.
  assert.deepEqual(
    [noa.name, noa.unit_level, noa.sessions, noa.simulations, noa.awaiting_review, noa.ai_consent, noa.ai_basis, noa.extra_time_percent, noa.question_text, noa.clip_captions],
    ["Noa Levi", 5, 2, 0, 0, "granted", "school", null, false, false],
  );
  assert.deepEqual([lior.sessions, lior.extra_time_percent, lior.question_text, lior.clip_captions], [1, 25, true, false]);
  assert.equal(noa.last_activity_at, (await w.store.get("eu_sessions", left))?.ended_at);
  assert.equal(view.students_with_practice, 2);
  // The class's own answers in the queue: the other class's student waits too, and is not counted here.
  const queue = (await go(w, PEOPLE.tamar, "teacher.review_queue", {})).items;
  assert.deepEqual([view.awaiting_review, queue.length], [queue.filter((item) => item.class_name === "Yud-Alef 3").length, 1]);

  // Her teacher's screen and her own progress screen agree, field by field.
  const progress = await go(w, PEOPLE.noa, "student.progress_view", {});
  const student = await go(w, PEOPLE.tamar, "teacher.student_view", { student_id: PEOPLE.noa });
  assert.deepEqual(student.student, noa);
  assert.deepEqual(student.class, { id: klass, name: "Yud-Alef 3" });
  assert.deepEqual(student.goal, progress.goal);
  assert.deepEqual(student.goal, GOAL);
  assert.deepEqual(student.skills, progress.skills);
  assert.deepEqual(student.sessions, progress.history);
  assert.equal(student.sessions.length, 2);
  assert.equal(student.student.simulations, progress.simulations);
  assert.deepEqual([(await go(w, PEOPLE.tamar, "teacher.student_view", { student_id: PEOPLE.lior })).goal, (await go(w, PEOPLE.lior, "student.progress_view", {})).goal], [null, null]);

  // The class's picture: levels her students' own screens show them, counted.
  const counts = (id: string) => {
    const row = view.skills.find((skill) => skill.skill === id);
    assert.ok(row, id);
    return [row.building, row.steady, row.strong, row.unknown];
  };
  assert.deepEqual(counts("give_reasons"), [2, 0, 0, 1]);
  assert.deepEqual(counts("speak_fluently"), [0, 0, 1, 2]);
  assert.deepEqual(counts("develop_ideas"), [0, 1, 0, 2]);
  assert.deepEqual(counts("speak_clearly"), [0, 0, 0, 3], "an estimate that is not there yet is no level");
  assert.deepEqual(counts("use_varied_words"), [1, 0, 0, 2]);
  // One student building a skill is not a gap of the class.
  assert.deepEqual(view.gaps, ["give_reasons"]);
});

test("a skill is a gap of the class only when enough of its students are still building it", () => {
  const ids = ["s1", "s2", "s3", "s4", "s5", "s6", "s7", "s8"];
  const levels: Record<string, Array<number | null>> = {
    // 3 building of 8 with a level: more than a third.
    give_reasons: [0.2, 0.3, 0.4, 0.6, 0.6, 0.8, 0.8, 0.9],
    // 2 building of 7 with a level: less than a third.
    develop_ideas: [0.2, 0.3, 0.6, 0.6, 0.7, 0.8, 0.9, null],
    // 2 building of 2 with a level, the others unknown: the unknown count neither way.
    speak_clearly: [0.1, 0.2, null, null, null, null, null, null],
    // 4 building: the widest gap.
    speak_fluently: [0.1, 0.1, 0.2, 0.3, 0.9, null, null, null],
    // 3 building of 3: as wide as give_reasons, and later in the list of skills.
    use_varied_words: [0.2, 0.2, 0.2, null, null, null, null, null],
    // 1 building, nobody else known: never a gap.
    retell_clip: [0.1, null, null, null, null, null, null, null],
  };
  const profiles = new Map<string, EuLearningProfileRow>();
  ids.forEach((id, index) => {
    const skills: Record<string, SkillEstimate> = {};
    for (const [skill, values] of Object.entries(levels)) skills[skill] = estimate(values[index]);
    profiles.set(id, { student_id: id, skills, goal: null, updated_at: "2026-12-07T00:00:00.000Z" });
  });
  const picture = classSnapshot(ids, profiles);
  // At most three, the widest first; as wide: the order of the skills.
  assert.deepEqual(picture.gaps, ["speak_fluently", "give_reasons", "use_varied_words"]);
  const developIdeas = picture.skills.find((skill) => skill.skill === "develop_ideas");
  assert.ok(developIdeas);
  assert.deepEqual([developIdeas.building, developIdeas.steady, developIdeas.strong, developIdeas.unknown], [2, 3, 2, 1]);
  // Students the evidence says nothing about count neither way: two building of two known is a gap, in a class of eight.
  const fewKnown = new Map<string, EuLearningProfileRow>(
    ids.map((id, index) => [id, { student_id: id, skills: index < 2 ? { speak_clearly: estimate(0.1 * (index + 1)) } : ({} as Record<string, SkillEstimate>), goal: null, updated_at: "2026-12-07T00:00:00.000Z" }]),
  );
  assert.deepEqual(classSnapshot(ids, fewKnown).gaps, ["speak_clearly"]);
  // Two students building a skill most of the class already has is not a gap.
  const mostlyThere = new Map<string, EuLearningProfileRow>(
    ids.map((id, index) => [id, { student_id: id, skills: { develop_ideas: estimate(levels.develop_ideas[index]) }, goal: null, updated_at: "2026-12-07T00:00:00.000Z" }]),
  );
  assert.deepEqual(classSnapshot(ids, mostlyThere).gaps, []);
  assert.deepEqual(classSnapshot([], profiles).gaps, []);
});

/* ------------------------------ a student's place ------------------------------ */

test("removing a student ends only her place in the class: she leaves every list, her work stays hers, and it is logged once", async () => {
  const w = await makeWorld();
  await addContent(w.store);
  const klass = w.classes.tamar.id;
  const { sessionId } = await practice(w, PEOPLE.noa);

  assert.deepEqual(await go(w, PEOPLE.tamar, "teacher.member_remove", { class_id: klass, student_id: PEOPLE.noa }), { ok: true });
  const [membership] = await w.store.find("eu_class_members", { where: { student_id: PEOPLE.noa } });
  assert.equal(membership.status, "removed");
  assert.ok(membership.removed_at);
  assert.deepEqual((await auditRows(w, "class.member_remove")).map((row) => [row.target_id, row.details]), [[klass, { student_id: PEOPLE.noa, by: "teacher" }]]);

  assert.deepEqual((await go(w, PEOPLE.tamar, "teacher.class_view", { class_id: klass })).students.map((row) => row.name), ["Lior Cohen"]);
  assert.deepEqual((await go(w, PEOPLE.tamar, "teacher.activity_view", {})).sessions, []);
  assert.deepEqual((await go(w, PEOPLE.tamar, "teacher.review_queue", {})).items, []);
  await refused(go(w, PEOPLE.tamar, "teacher.student_view", { student_id: PEOPLE.noa }), "student_not_found");
  await refused(go(w, PEOPLE.tamar, "teacher.session_view", { session_id: sessionId }), "session_not_found");
  await refused(go(w, PEOPLE.tamar, "teacher.member_remove", { class_id: klass, student_id: PEOPLE.noa }), "student_not_found");
  assert.equal((await auditRows(w, "class.member_remove")).length, 1);
  // Her work stays hers.
  assert.equal((await go(w, PEOPLE.noa, "student.progress_view", {})).history.length, 1);

  // Not a student of the class, or a class of someone else: like ids that do not exist.
  await refused(go(w, PEOPLE.tamar, "teacher.member_remove", { class_id: klass, student_id: PEOPLE.maya }), "student_not_found");
  await refused(go(w, PEOPLE.yael, "teacher.member_remove", { class_id: klass, student_id: PEOPLE.lior }), "class_not_found");
  // An archived class takes no change of its students.
  await go(w, PEOPLE.tamar, "teacher.class_update", { class_id: klass, status: "archived" });
  await refused(go(w, PEOPLE.tamar, "teacher.member_remove", { class_id: klass, student_id: PEOPLE.lior }), "class_archived");
});

test("an accommodation applies from the next simulation on, and the log names the fields that changed, never a value", async () => {
  const w = await makeWorld();
  await addContent(w.store, "approved");
  assert.deepEqual(await go(w, PEOPLE.tamar, "teacher.accommodation_set", { student_id: PEOPLE.noa, extra_time_percent: 25, question_text: true }), { ok: true });
  assert.deepEqual((await w.store.get("eu_students", PEOPLE.noa))?.accommodations, { extra_time_percent: 25, question_text: true });
  const home = await go(w, PEOPLE.noa, "student.home", {});
  assert.deepEqual([home.student.extra_time_percent, home.student.question_text], [25, true]);

  const { session_id } = await go(w, PEOPLE.noa, "student.session_start", { kind: "simulation", mode: "exam" });
  assert.equal((await w.store.get("eu_sessions", session_id))?.time_limit_seconds, 30 * 60 * 1.25);
  // A simulation that has not ended is not one she went through.
  assert.equal((await go(w, PEOPLE.tamar, "teacher.class_view", { class_id: w.classes.tamar.id })).students.find((row) => row.student_id === PEOPLE.noa)?.simulations, 0);

  // The same again changes nothing. Leaving question_text out keeps it; null takes the extra time away.
  await go(w, PEOPLE.tamar, "teacher.accommodation_set", { student_id: PEOPLE.noa, extra_time_percent: 25 });
  await go(w, PEOPLE.tamar, "teacher.accommodation_set", { student_id: PEOPLE.noa, extra_time_percent: null });
  assert.deepEqual((await w.store.get("eu_students", PEOPLE.noa))?.accommodations, { question_text: true });
  // A session keeps the limit it started with.
  assert.equal((await w.store.get("eu_sessions", session_id))?.time_limit_seconds, 30 * 60 * 1.25);
  // The clip's captions: set, kept when left out, cleared with false.
  await go(w, PEOPLE.tamar, "teacher.accommodation_set", { student_id: PEOPLE.noa, extra_time_percent: null, clip_captions: true });
  assert.deepEqual((await w.store.get("eu_students", PEOPLE.noa))?.accommodations, { question_text: true, clip_captions: true });
  assert.equal((await go(w, PEOPLE.noa, "student.home", {})).student.clip_captions, true);
  assert.equal((await go(w, PEOPLE.tamar, "teacher.class_view", { class_id: w.classes.tamar.id })).students.find((row) => row.student_id === PEOPLE.noa)?.clip_captions, true);
  await go(w, PEOPLE.tamar, "teacher.accommodation_set", { student_id: PEOPLE.noa, extra_time_percent: null, question_text: false });
  assert.deepEqual((await w.store.get("eu_students", PEOPLE.noa))?.accommodations, { clip_captions: true });
  await go(w, PEOPLE.tamar, "teacher.accommodation_set", { student_id: PEOPLE.noa, extra_time_percent: null, clip_captions: false });
  assert.deepEqual((await w.store.get("eu_students", PEOPLE.noa))?.accommodations, {});
  assert.deepEqual(
    (await auditRows(w, "accommodation.set")).map((row) => [row.target_type, row.target_id, row.details]),
    [
      ["eu_student", PEOPLE.noa, { fields: ["extra_time_percent", "question_text"] }],
      ["eu_student", PEOPLE.noa, { fields: ["extra_time_percent"] }],
      ["eu_student", PEOPLE.noa, { fields: ["clip_captions"] }],
      ["eu_student", PEOPLE.noa, { fields: ["question_text"] }],
      ["eu_student", PEOPLE.noa, { fields: ["clip_captions"] }],
    ],
  );

  for (const bad of [0, 101, 12.5, "25"]) {
    await refused(go(w, PEOPLE.tamar, "teacher.accommodation_set", { student_id: PEOPLE.noa, extra_time_percent: bad as number }), "extra_time_percent_out_of_range");
  }
  // Leaving the extra time out never takes it away: it is refused.
  await refused(
    go(w, PEOPLE.tamar, "teacher.accommodation_set", { student_id: PEOPLE.noa, question_text: false } as unknown as EuInput<"teacher.accommodation_set">),
    "extra_time_percent_missing",
  );
  await refused(
    go(w, PEOPLE.tamar, "teacher.accommodation_set", { student_id: PEOPLE.noa, extra_time_percent: null, question_text: "yes" as unknown as boolean }),
    "question_text_must_be_true_or_false",
  );
  await refused(
    go(w, PEOPLE.tamar, "teacher.accommodation_set", { student_id: PEOPLE.noa, extra_time_percent: null, clip_captions: 1 as unknown as boolean }),
    "clip_captions_must_be_true_or_false",
  );
  await refused(go(w, PEOPLE.tamar, "teacher.accommodation_set", { student_id: PEOPLE.maya, extra_time_percent: 25 }), "student_not_found");
  assert.equal((await auditRows(w, "accommodation.set")).length, 5);
});

/* ------------------------------ activity, a student, a session ------------------------------ */

test("her students' activity: practice and simulations newest first, by class and by kind; a session with no answer and another teacher's student are not in it", async () => {
  const w = await makeWorld({ aiConsent: true, services: { evaluation: providers() } });
  await addContent(w.store, "approved");
  const b = await practice(w, PEOPLE.noa, { part: "B" });
  const a = await practice(w, PEOPLE.lior, { part: "A" });
  await practice(w, PEOPLE.maya, { part: "B" });
  await go(w, PEOPLE.noa, "student.session_start", { kind: "part", mode: "practice", part: "A" });
  const sim = await simulation(w, PEOPLE.noa);

  const all = await go(w, PEOPLE.tamar, "teacher.activity_view", {});
  assert.deepEqual(all.classes, [{ id: w.classes.tamar.id, name: "Yud-Alef 3" }]);
  // A practice row is about its own answer only: one answer of Part B, out of its 25 points.
  assert.deepEqual(all.sessions.filter((row) => row.kind === "part").map((row) => row.result?.assessed_out_of), [25, 25]);
  const noaRow = (await go(w, PEOPLE.tamar, "teacher.class_view", { class_id: w.classes.tamar.id })).students.find((row) => row.student_id === PEOPLE.noa);
  assert.deepEqual([noaRow?.sessions, noaRow?.simulations], [1, 1], "a simulation is not counted as practice");
  assert.deepEqual(
    all.sessions.map((row) => [row.session_id, row.student_name, row.class_name, row.kind, row.mode]),
    [
      [sim, "Noa Levi", "Yud-Alef 3", "simulation", "exam"],
      [a.sessionId, "Lior Cohen", "Yud-Alef 3", "part", "practice"],
      [b.sessionId, "Noa Levi", "Yud-Alef 3", "part", "practice"],
    ],
  );
  assert.deepEqual((await go(w, PEOPLE.tamar, "teacher.activity_view", { kind: "simulation" })).sessions.map((row) => row.session_id), [sim]);
  assert.deepEqual((await go(w, PEOPLE.tamar, "teacher.activity_view", { kind: "practice" })).sessions.map((row) => row.session_id), [a.sessionId, b.sessionId]);
  assert.deepEqual((await go(w, PEOPLE.tamar, "teacher.activity_view", { class_id: w.classes.tamar.id })).sessions.length, 3);
  // Her second class: its own student's work, and nothing of the first.
  const second = await go(w, PEOPLE.tamar, "teacher.class_create", { name: "Yud-Bet 4", unit_level: 5, grade: 12 });
  w.store.setActor({ userId: OTHER, roles: ["student"], institutionId: SCHOOL_1, displayName: "Other Student" });
  await addStudent(w.store, OTHER, { level: 5, institution: SCHOOL_1, ai: null, recordedBy: null });
  await addMember(w.store, second.class_id, OTHER);
  const others = await practice(w, OTHER, { part: "B" });
  assert.deepEqual(
    (await go(w, PEOPLE.tamar, "teacher.activity_view", { class_id: second.class_id })).sessions.map((row) => [row.session_id, row.class_name]),
    [[others.sessionId, "Yud-Bet 4"]],
  );
  assert.deepEqual((await go(w, PEOPLE.tamar, "teacher.activity_view", { class_id: w.classes.tamar.id })).sessions.length, 3);
  assert.deepEqual((await go(w, PEOPLE.tamar, "teacher.activity_view", {})).sessions.length, 4);

  // A row is the student's own history row, with her name and class beside it.
  const history = (await go(w, PEOPLE.noa, "student.progress_view", {})).history;
  for (const row of all.sessions.filter((one) => one.student_id === PEOPLE.noa)) {
    const { student_id: _id, student_name: _name, class_id: _class, class_name: _className, ...summary } = row;
    assert.deepEqual(summary, history.find((one) => one.session_id === row.session_id));
  }

  // A class of another teacher is not found; a class of hers that is archived shows nobody's work.
  await refused(go(w, PEOPLE.tamar, "teacher.activity_view", { class_id: w.classes.yael.id }), "class_not_found");
  await go(w, PEOPLE.tamar, "teacher.class_update", { class_id: second.class_id, status: "archived" });
  assert.deepEqual((await go(w, PEOPLE.tamar, "teacher.activity_view", { class_id: second.class_id })).sessions, []);
  assert.deepEqual((await go(w, PEOPLE.tamar, "teacher.activity_view", {})).sessions.length, 3);
  // Another teacher sees none of it.
  assert.deepEqual((await go(w, PEOPLE.yael, "teacher.activity_view", {})).sessions, []);
  await refused(go(w, PEOPLE.tamar, "teacher.activity_view", { kind: "intro" as "practice" }), "kind_not_allowed");
});

test("her teacher's screens carry none of her project, her feedback or her words, and never an analysis that was flagged", async () => {
  const w = await makeWorld({ aiConsent: true, services: { evaluation: providers(`${ANSWER} ${MARKERS.transcript}`) } });
  await addContent(w.store, "approved");
  const klass = w.classes.tamar.id;
  const listensBefore = (await auditRows(w, "recording.access")).length;

  // A guardian's name in consent evidence, her project (and an analysis that was flagged), her transcript, her feedback, her request.
  await w.store.insert("eu_consents", {
    id: w.store.newId(),
    student_id: PEOPLE.noa,
    scope: "ai_processing",
    decision: "granted",
    basis: "guardian",
    notice_version: (await w.store.find("eu_consents", { where: { student_id: PEOPLE.noa, scope: "notice" } }))[0].notice_version,
    recorded_by: null,
    evidence: { guardian_name: MARKERS.guardian, relation: "mother" },
    created_at: w.store.now(),
  });
  const project = await go(w, PEOPLE.noa, "student.project_save", { title: MARKERS.projectTitle, details: { topic: MARKERS.projectTopic } });
  assert.ok(project.project);
  await w.store.update("eu_projects", project.project.id, { analysis_status: "flagged" });
  const { sessionId, responseId } = await practice(w, PEOPLE.noa, { part: "B" });
  const evaluation = (await w.store.find("eu_evaluations", { where: { response_id: responseId } }))[0];
  assert.ok(JSON.stringify(evaluation.transcript).includes(MARKERS.transcript), "the transcript holds the marker");
  await w.store.insert("eu_feedback", {
    id: w.store.newId(),
    response_id: responseId,
    evaluation_id: evaluation.id,
    session_id: sessionId,
    student_id: PEOPLE.noa,
    language: "he",
    strengths: [{ skill: "give_reasons", text: MARKERS.feedback, quote: MARKERS.feedback }],
    focuses: [],
    example: null,
    next_action: { text: MARKERS.feedback, skill: "give_reasons" },
    versions: { prompt: "test", model: "test" },
    created_at: w.store.now(),
  });
  await go(w, PEOPLE.noa, "student.review_request", { response_id: responseId, reason: MARKERS.request });
  const sim = await simulation(w, PEOPLE.noa);

  const views = {
    home: await go(w, PEOPLE.tamar, "teacher.home", {}),
    class: await go(w, PEOPLE.tamar, "teacher.class_view", { class_id: klass }),
    activity: await go(w, PEOPLE.tamar, "teacher.activity_view", {}),
    student: await go(w, PEOPLE.tamar, "teacher.student_view", { student_id: PEOPLE.noa }),
    session: await go(w, PEOPLE.tamar, "teacher.session_view", { session_id: sessionId }),
    simulation: await go(w, PEOPLE.tamar, "teacher.session_view", { session_id: sim }),
    report: await go(w, PEOPLE.tamar, "teacher.student_report", { student_id: PEOPLE.noa }),
  };
  for (const [name, view] of Object.entries(views)) {
    const text = JSON.stringify(view);
    for (const marker of Object.values(MARKERS)) assert.equal(text.includes(marker), false, `${name} carries ${marker}`);
    assert.equal(text.includes("flagged"), false, `${name} mentions a flagged analysis`);
    // No field of her project, her evaluation's words or her feedback, by name.
    const fields = /"(analysis_status|analysis_meta|analysis_problem|facts|corrections|details|document_name|document_path|transcript|feedback|strengths|focuses|next_action|example|review_requested|reason)":/;
    assert.equal(fields.test(text), false, `${name} carries a field of her own things: ${fields.exec(text)?.[1]}`);
  }
  // What the session screen does carry: the result as the results page builds it, criteria and all.
  const own = await go(w, PEOPLE.noa, "student.results_view", { session_id: sessionId });
  assert.equal(views.session.result?.responses[0].display, own.responses[0].display);
  assert.ok(views.session.result?.responses[0].score?.criteria.topic_development.score !== null);
  assert.deepEqual(views.session.session.status, "completed");
  assert.equal(views.simulation.responses.length, 4);
  const reported = views.report.sessions.map((row) => row.session_id);
  assert.ok(reported.includes(sessionId) && reported.includes(sim), "the report lists her practice and her simulation");
  // Nothing was handed over, so no listen was logged.
  assert.equal((await auditRows(w, "recording.access")).length, listensBefore);
});

/* ------------------------------ a school assessment ------------------------------ */

test("a school assessment: only for an assessed session that ended, apart from the COBE result, logged without its score, and recorded once on a second click", async () => {
  const w = await makeWorld({ aiConsent: true, services: { evaluation: providers() } });
  await addContent(w.store);
  const scored = await practice(w, PEOPLE.noa, { part: "B" });
  const learning = await practice(w, PEOPLE.noa, { part: "B", mode: "learning", evaluate: false });
  const { session_id: running } = await go(w, PEOPLE.noa, "student.session_start", { kind: "part", mode: "practice", part: "A" });

  const before = await go(w, PEOPLE.tamar, "teacher.session_view", { session_id: scored.sessionId });
  assert.deepEqual([before.can_assess, before.school_assessments], [true, []]);
  const input = { session_id: scored.sessionId, title: " Oral presentation (school rubric) ", score: 8.5, max_score: 10, comment: "  " };
  assert.deepEqual(await go(w, PEOPLE.tamar, "teacher.school_assessment_create", input), { ok: true });
  await go(w, PEOPLE.tamar, "teacher.school_assessment_create", input);
  const rows = await w.store.find("eu_school_assessments", {});
  assert.deepEqual(
    rows.map((row) => [row.title, row.score, row.max_score, row.comment, row.teacher_id, row.student_id, row.session_id]),
    [["Oral presentation (school rubric)", 8.5, 10, null, PEOPLE.tamar, PEOPLE.noa, scored.sessionId]],
    "a second click records nothing more",
  );
  assert.deepEqual(
    (await auditRows(w, "school_assessment.create")).map((row) => [row.target_type, row.target_id, row.details]),
    [["eu_session", scored.sessionId, { assessment_id: rows[0].id }]],
  );

  const after = await go(w, PEOPLE.tamar, "teacher.session_view", { session_id: scored.sessionId });
  assert.deepEqual(after.result, before.result, "the COBE result is untouched");
  assert.deepEqual(after.school_assessments.map((one) => [one.id, one.title, one.score, one.max_score, one.comment]), [[rows[0].id, "Oral presentation (school rubric)", 8.5, 10, null]]);
  assert.deepEqual((await go(w, PEOPLE.tamar, "teacher.student_view", { student_id: PEOPLE.noa })).school_assessments.map((one) => one.id), [rows[0].id]);
  // A different comment is another assessment.
  await go(w, PEOPLE.tamar, "teacher.school_assessment_create", { ...input, comment: "Second look" });
  assert.equal(await w.store.count("eu_school_assessments"), 2);
  // It is never shown to her as a score of the unit.
  const hers = JSON.stringify([await go(w, PEOPLE.noa, "student.progress_view", {}), await go(w, PEOPLE.noa, "student.results_view", { session_id: scored.sessionId })]);
  assert.equal(hers.includes("Oral presentation"), false);

  // Learning is never scored, not even on the school's scale; a session still running cannot be assessed.
  const learningView = await go(w, PEOPLE.tamar, "teacher.session_view", { session_id: learning.sessionId });
  assert.deepEqual([learningView.result, learningView.can_assess, learningView.responses.map((one) => one.status)], [null, false, [null]]);
  await refused(go(w, PEOPLE.tamar, "teacher.school_assessment_create", { ...input, session_id: learning.sessionId }), "learning_is_never_scored");
  await refused(go(w, PEOPLE.tamar, "teacher.school_assessment_create", { ...input, session_id: running }), "session_not_ended");
  assert.equal((await go(w, PEOPLE.tamar, "teacher.session_view", { session_id: running })).can_assess, false);

  // What a row may hold (the migration's check constraints say the same).
  await refused(go(w, PEOPLE.tamar, "teacher.school_assessment_create", { ...input, score: 11 }), "score_out_of_range");
  await refused(go(w, PEOPLE.tamar, "teacher.school_assessment_create", { ...input, score: -1 }), "score_out_of_range");
  await refused(go(w, PEOPLE.tamar, "teacher.school_assessment_create", { ...input, max_score: 0, score: 0 }), "max_score_out_of_range");
  await refused(go(w, PEOPLE.tamar, "teacher.school_assessment_create", { ...input, max_score: 1001 }), "max_score_out_of_range");
  await refused(go(w, PEOPLE.tamar, "teacher.school_assessment_create", { ...input, score: Number.NaN }), "score_out_of_range");
  await refused(go(w, PEOPLE.tamar, "teacher.school_assessment_create", { ...input, title: "  " }), "title_too_short");
  await refused(go(w, PEOPLE.tamar, "teacher.school_assessment_create", { ...input, title: "x".repeat(121) }), "title_too_long");
  await refused(go(w, PEOPLE.tamar, "teacher.school_assessment_create", { ...input, comment: "x".repeat(1001) }), "comment_too_long");
  await refused(go(w, PEOPLE.yael, "teacher.school_assessment_create", input), "session_not_found");
  assert.equal(await w.store.count("eu_school_assessments"), 2);
});

/* ------------------------------ races and the clock ------------------------------ */

/** The store, where the first update of `table` lets someone else change the row first. */
function racing(store: EuStore, table: "eu_classes" | "eu_students", meanwhile: () => Promise<void>): EuStore {
  let done = false;
  return new Proxy(store, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (typeof value !== "function") return value;
      if (prop === "update") {
        return async (...args: unknown[]) => {
          if (!done && args[0] === table) {
            done = true;
            await meanwhile();
          }
          return (value as (...a: unknown[]) => unknown).apply(target, args);
        };
      }
      return (value as (...a: unknown[]) => unknown).bind(target);
    },
  });
}

test("a change made meanwhile is never overwritten: a class or an accommodation changed since it was read is refused", async () => {
  const w = await makeWorld();
  const klass = w.classes.tamar.id;
  const classes = racing(w.store, "eu_classes", async () => {
    await w.store.update("eu_classes", klass, { name: "Renamed meanwhile" });
  });
  await refused(call(EU_REGISTRY, { ...w.as(PEOPLE.tamar), store: classes }, "teacher.class_update", { class_id: klass, status: "archived" }), "class_changed");
  const row = await w.store.get("eu_classes", klass);
  assert.deepEqual([row?.name, row?.status], ["Renamed meanwhile", "active"]);
  assert.equal((await auditRows(w, "class.update")).length, 0);

  const students = racing(w.store, "eu_students", async () => {
    await w.store.update("eu_students", PEOPLE.noa, { accommodations: { extra_time_percent: 50 } });
  });
  await refused(call(EU_REGISTRY, { ...w.as(PEOPLE.tamar), store: students }, "teacher.accommodation_set", { student_id: PEOPLE.noa, extra_time_percent: 25 }), "student_changed");
  assert.deepEqual((await w.store.get("eu_students", PEOPLE.noa))?.accommodations, { extra_time_percent: 50 });
  assert.equal((await auditRows(w, "accommodation.set")).length, 0);
});

/** Noa's simulation, Part A answered, and nobody closed it before the clock and its grace ran out. */
async function expiredExam(): Promise<{ w: TestWorld; sessionId: string }> {
  const w = await makeWorld();
  await addContent(w.store, "approved");
  const { session_id } = await go(w, PEOPLE.noa, "student.session_start", { kind: "simulation", mode: "exam" });
  const begun = await go(w, PEOPLE.noa, "student.session_begin", { session_id });
  const view = await go(w, PEOPLE.noa, "student.set_choose", { session_id, set_id: begun.step.kind === "choose" ? begun.step.options[0].set_id : "" });
  const { responseId } = await answer(w, PEOPLE.noa, view);
  // While it runs it is in no list, and the answer she just gave is the last thing she did.
  assert.deepEqual((await go(w, PEOPLE.tamar, "teacher.activity_view", {})).sessions, []);
  const running = (await go(w, PEOPLE.tamar, "teacher.class_view", { class_id: w.classes.tamar.id })).students.find((one) => one.student_id === PEOPLE.noa);
  assert.deepEqual([running?.last_activity_at, running?.simulations], [(await w.store.get("eu_responses", responseId))?.submitted_at, 0]);
  w.store.advance((30 * 60 + 60) * 1000);
  return { w, sessionId: session_id };
}

test("an exam whose time ran out is closed the same way on her teacher's screens as on her own, whichever screen is opened first", async () => {
  {
    const { w, sessionId } = await expiredExam();
    assert.deepEqual((await go(w, PEOPLE.tamar, "teacher.session_view", { session_id: sessionId })).session.status, "interrupted");
  }
  {
    const { w, sessionId } = await expiredExam();
    const activity = await go(w, PEOPLE.tamar, "teacher.activity_view", {});
    assert.deepEqual(activity.sessions.map((row) => [row.session_id, row.status]), [[sessionId, "interrupted"]]);
  }
  {
    const { w, sessionId } = await expiredExam();
    const row = (await go(w, PEOPLE.tamar, "teacher.class_view", { class_id: w.classes.tamar.id })).students.find((one) => one.student_id === PEOPLE.noa);
    assert.equal(row?.simulations, 1);
    assert.equal((await w.store.get("eu_sessions", sessionId))?.status, "interrupted");
  }
  {
    const { w, sessionId } = await expiredExam();
    const student = await go(w, PEOPLE.tamar, "teacher.student_view", { student_id: PEOPLE.noa });
    assert.deepEqual([student.student.simulations, student.sessions.map((one) => [one.session_id, one.status])], [1, [[sessionId, "interrupted"]]]);
    // Her own screen says the same.
    const progress = await go(w, PEOPLE.noa, "student.progress_view", {});
    assert.deepEqual([progress.simulations, progress.history], [1, student.sessions]);
  }
});

/* ------------------------------ cost ------------------------------ */

/** The store, counting every read. */
function counting(store: EuStore): { store: EuStore; reads: () => number } {
  let reads = 0;
  const proxy = new Proxy(store, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (typeof value !== "function") return value;
      if (prop === "find" || prop === "get" || prop === "displayNames") {
        return (...args: unknown[]) => {
          reads += 1;
          return (value as (...a: unknown[]) => unknown).apply(target, args);
        };
      }
      return (value as (...a: unknown[]) => unknown).bind(target);
    },
  });
  return { store: proxy, reads: () => reads };
}

async function readsOf<N extends EuActionName>(w: TestWorld, name: N, input: EuInput<N>): Promise<number> {
  const counted = counting(w.store);
  await call(EU_REGISTRY, { ...w.as(PEOPLE.tamar), store: counted.store }, name, input);
  return counted.reads();
}

test("a class screen, the activity list, her home, the report list, one student's screen and her report cost as many reads for six students as for two", async () => {
  const small = await makeWorld();
  await addContent(small.store);
  for (const student of [PEOPLE.noa, PEOPLE.lior]) await practice(small, student);

  const large = await makeWorld();
  await addContent(large.store);
  const more = ["aaaaaaaa-0000-4000-a000-000000000011", "aaaaaaaa-0000-4000-a000-000000000012", "aaaaaaaa-0000-4000-a000-000000000013", "aaaaaaaa-0000-4000-a000-000000000014"];
  for (const [index, id] of more.entries()) {
    large.store.setActor({ userId: id, roles: ["student"], institutionId: SCHOOL_1, displayName: `Student ${index + 1}` });
    await addStudent(large.store, id, { level: 5, institution: SCHOOL_1, ai: null, recordedBy: null });
    await addMember(large.store, large.classes.tamar.id, id);
  }
  for (const student of [PEOPLE.noa, PEOPLE.lior, ...more]) {
    await practice(large, student, { part: "B" });
    await practice(large, student, { part: "A" });
  }

  assert.equal(await readsOf(large, "teacher.class_view", { class_id: large.classes.tamar.id }), await readsOf(small, "teacher.class_view", { class_id: small.classes.tamar.id }), "class_view");
  assert.equal(await readsOf(large, "teacher.activity_view", {}), await readsOf(small, "teacher.activity_view", {}), "activity_view");
  assert.equal(await readsOf(large, "teacher.home", {}), await readsOf(small, "teacher.home", {}), "home");
  assert.equal(await readsOf(large, "teacher.report_index", {}), await readsOf(small, "teacher.report_index", {}), "report_index");
  // One student with two sessions, and with six.
  for (let i = 0; i < 2; i++) {
    await practice(large, PEOPLE.noa, { part: "B" });
    await practice(large, PEOPLE.noa, { part: "A" });
  }
  assert.equal(await readsOf(large, "teacher.student_view", { student_id: PEOPLE.noa }), await readsOf(small, "teacher.student_view", { student_id: PEOPLE.noa }));
  assert.equal(await readsOf(large, "teacher.student_report", { student_id: PEOPLE.noa }), await readsOf(small, "teacher.student_report", { student_id: PEOPLE.noa }), "student_report");
});
