/**
 * Every action, called by the wrong person (`api/registry.ts` points here).
 *
 *  - Nobody signed in: every action that is not public says so (401).
 *  - Signed in without the action's role: refused (403), before the input
 *    is even read.
 *  - A teacher who does not teach the student, or a teacher of another
 *    school: answered exactly like an id that does not exist (404, the
 *    same code), so that ids cannot be probed.
 *  - The same teacher once the student left her class, and once the class
 *    is archived: no longer hers.
 *  - No refused call writes anything, the audit log included.
 *
 * Runs on the in-memory store, and again on Postgres (on-postgres.test.ts).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { dispatch, EuError, type EuActionName } from "../../supabase/functions/_shared/english-unit/index.ts";
import { EU_REGISTRY } from "../../supabase/functions/_shared/english-unit/api/actions.ts";
import { ACTION_ROLES, EU_ACTION_NAMES } from "../../supabase/functions/_shared/english-unit/api/roles.ts";
import { synthRecording } from "../../supabase/functions/_shared/english-unit/evaluation/mock-provider.ts";
import { EU_PRIMARY_KEYS, type EuRole, type EuTable } from "../../supabase/functions/_shared/english-unit/tables.ts";
import { addContent, makeWorld, PEOPLE, type TestWorld } from "../../supabase/functions/_shared/english-unit/testing/world.ts";

const RANDOM_ID = "dddddddd-0000-4000-a000-000000000099";
const TABLES = Object.keys(EU_PRIMARY_KEYS) as EuTable[];

/** One person per role combination of the world, and the roles each holds. */
const HOLDERS: Array<{ id: string; roles: readonly EuRole[] }> = [
  { id: PEOPLE.noa, roles: ["student"] },
  { id: PEOPLE.tamar, roles: ["teacher", "student"] },
  { id: PEOPLE.editor, roles: ["content_admin"] },
  { id: PEOPLE.admin, roles: ["teacher", "student", "content_admin", "eu_admin"] },
];

async function allRows(w: TestWorld): Promise<number> {
  let total = 0;
  for (const table of TABLES) total += await w.store.count(table);
  return total;
}

async function refusal(promise: Promise<unknown>): Promise<{ code: string; status: number }> {
  try {
    await promise;
  } catch (error) {
    assert.ok(error instanceof EuError, `expected a refusal, got ${String(error)}`);
    return { code: error.code, status: error.status };
  }
  assert.fail("expected a refusal, and the call went through");
}

test("every action that is not public refuses a caller who is not signed in, and one without its role", async () => {
  const w = await makeWorld();
  const before = await allRows(w);
  const checked: string[] = [];
  for (const name of EU_ACTION_NAMES) {
    const roles = ACTION_ROLES[name];
    if (roles === "public" || !EU_REGISTRY.has(name)) continue;
    checked.push(name);
    assert.deepEqual(await refusal(dispatch(EU_REGISTRY, w.as(null), name, {})), { code: "not_signed_in", status: 401 }, name);
    for (const holder of HOLDERS) {
      if (holder.roles.some((role) => roles.includes(role))) continue;
      // The role is checked before the input: an empty input never gets as far as its validator.
      assert.deepEqual(await refusal(dispatch(EU_REGISTRY, w.as(holder.id), name, {})), { code: "forbidden", status: 403 }, `${name} as ${holder.id}`);
    }
  }
  assert.equal(await allRows(w), before, "no refused call writes anything");
  assert.ok(checked.includes("teacher.review_decide") && checked.includes("student.home"), "the implemented actions were all called");
  // Every name the role table lists is an action of the API; nothing is registered outside it.
  for (const name of EU_REGISTRY.keys()) assert.ok((EU_ACTION_NAMES as readonly string[]).includes(name), name);
});

/** Noa's Part B practice answer, submitted and evaluated (no AI consent: it waits for a teacher). */
async function evaluatedAnswer(w: TestWorld): Promise<{ responseId: string; evaluationId: string; sessionId: string }> {
  await addContent(w.store);
  const call = (name: EuActionName, input: unknown) => dispatch(EU_REGISTRY, w.as(PEOPLE.noa), name, input);
  const { session_id } = (await call("student.session_start", { kind: "part", mode: "practice", part: "B" })) as { session_id: string };
  const view = (await call("student.session_begin", { session_id })) as { step: { kind: string; response_id: string } };
  const responseId = view.step.response_id;
  const started = (await call("student.recording_start", { response_id: responseId })) as { upload: { url: string; path: string } };
  const bytes = synthRecording({ seconds: 70, speech: [[1, 69]] });
  w.services.recordings.fulfil(started.upload.url.split("/").pop() ?? "", bytes);
  await call("student.recording_commit", { response_id: responseId, path: started.upload.path, bytes: bytes.byteLength, duration_ms: 70_000, signal: { peak_dbfs: -10, rms_dbfs: -22, clipping_ratio: 0 } });
  await call("student.answer_submit", { response_id: responseId, reason: "done" });
  await call("student.evaluate", { response_id: responseId });
  const row = await w.store.get("eu_responses", responseId);
  assert.ok(row?.current_evaluation_id);
  return { responseId, evaluationId: row.current_evaluation_id, sessionId: session_id };
}

/**
 * The teacher actions that name a row, with the input that names Noa's rows and the code a stranger gets.
 * `perClass`: the action works on a student through a class, so it answers for the class first.
 * `classOnly`: the action names only a class, which stays hers in any status: it still answers her after
 * Noa left and once the class is archived, and Noa is in nothing it returns (none of these inputs writes).
 */
function cases(
  classId: string,
  responseId: string,
  evaluationId: string,
  sessionId: string,
): Array<{ name: EuActionName; input: Record<string, unknown>; random: Record<string, unknown>; code: string; perClass?: boolean; classOnly?: boolean }> {
  return [
    { name: "teacher.class_update", input: { class_id: classId, name: "Yud-Alef 3" }, random: { class_id: RANDOM_ID, name: "Yud-Alef 3" }, code: "class_not_found", classOnly: true },
    { name: "teacher.class_view", input: { class_id: classId }, random: { class_id: RANDOM_ID }, code: "class_not_found", classOnly: true },
    { name: "teacher.activity_view", input: { class_id: classId }, random: { class_id: RANDOM_ID }, code: "class_not_found", classOnly: true },
    {
      name: "teacher.member_remove",
      input: { class_id: classId, student_id: PEOPLE.noa },
      random: { class_id: RANDOM_ID, student_id: PEOPLE.noa },
      code: "class_not_found",
      perClass: true,
    },
    { name: "teacher.accommodation_set", input: { student_id: PEOPLE.noa, extra_time_percent: 25 }, random: { student_id: RANDOM_ID, extra_time_percent: 25 }, code: "student_not_found" },
    { name: "teacher.student_view", input: { student_id: PEOPLE.noa }, random: { student_id: RANDOM_ID }, code: "student_not_found" },
    { name: "teacher.student_report", input: { student_id: PEOPLE.noa }, random: { student_id: RANDOM_ID }, code: "student_not_found" },
    { name: "teacher.session_view", input: { session_id: sessionId }, random: { session_id: RANDOM_ID }, code: "session_not_found" },
    {
      name: "teacher.school_assessment_create",
      input: { session_id: sessionId, title: "School rubric", score: 8, max_score: 10, comment: null },
      random: { session_id: RANDOM_ID, title: "School rubric", score: 8, max_score: 10, comment: null },
      code: "session_not_found",
    },
    { name: "teacher.class_code_reset", input: { class_id: classId }, random: { class_id: RANDOM_ID }, code: "class_not_found", perClass: true },
    {
      name: "teacher.consent_record",
      input: { class_id: classId, student_ids: [PEOPLE.noa], reference: "Forms signed" },
      random: { class_id: RANDOM_ID, student_ids: [PEOPLE.noa], reference: "Forms signed" },
      code: "class_not_found",
      perClass: true,
    },
    { name: "teacher.consent_withdraw", input: { student_id: PEOPLE.noa }, random: { student_id: RANDOM_ID }, code: "student_not_found" },
    { name: "teacher.response_view", input: { response_id: responseId }, random: { response_id: RANDOM_ID }, code: "response_not_found" },
    {
      name: "teacher.review_decide",
      input: { response_id: responseId, evaluation_id: evaluationId, decision: "returned", reason: "Please record it again." },
      random: { response_id: RANDOM_ID, evaluation_id: evaluationId, decision: "returned", reason: "Please record it again." },
      code: "response_not_found",
    },
    { name: "teacher.evaluation_rerun", input: { response_id: responseId }, random: { response_id: RANDOM_ID }, code: "response_not_found" },
  ];
}

test("a teacher reaches only the students she teaches now: anyone else's ids are answered like ids that do not exist", async () => {
  const w = await makeWorld();
  const { responseId, evaluationId, sessionId } = await evaluatedAnswer(w);
  const klass = w.classes.tamar.id;
  const before = await allRows(w);

  for (const c of cases(klass, responseId, evaluationId, sessionId)) {
    const unknown = await refusal(dispatch(EU_REGISTRY, w.as(PEOPLE.tamar), c.name, c.random));
    assert.deepEqual(unknown, { code: c.code, status: 404 }, `${c.name}: an id that does not exist`);
    for (const stranger of [PEOPLE.yael, PEOPLE.rami]) {
      assert.deepEqual(await refusal(dispatch(EU_REGISTRY, w.as(stranger), c.name, c.input)), unknown, `${c.name} as ${stranger}: the same answer`);
    }
  }
  for (const stranger of [PEOPLE.yael, PEOPLE.rami]) {
    assert.deepEqual(await dispatch(EU_REGISTRY, w.as(stranger), "teacher.review_queue", {}), { items: [] });
    // Her lists over all her students hold nobody of Tamar's.
    for (const name of ["teacher.home", "teacher.activity_view", "teacher.report_index"] as const) {
      assert.equal(JSON.stringify(await dispatch(EU_REGISTRY, w.as(stranger), name, {})).includes(PEOPLE.noa), false, `${name} as ${stranger}`);
    }
  }
  assert.equal(await allRows(w), before, "no refused call writes anything");

  // Noa leaves the class: she is no longer Tamar's student.
  const [membership] = await w.store.find("eu_class_members", { where: { student_id: PEOPLE.noa, status: "active" } });
  await w.store.update("eu_class_members", membership.id, { status: "removed", removed_at: w.store.peek() });
  const left = await allRows(w);
  for (const c of cases(klass, responseId, evaluationId, sessionId)) {
    if (c.name === "teacher.class_code_reset") continue; // the class is still hers
    if (c.classOnly) {
      assert.equal(JSON.stringify(await dispatch(EU_REGISTRY, w.as(PEOPLE.tamar), c.name, c.input)).includes(PEOPLE.noa), false, `${c.name} after she left`);
      continue;
    }
    const expected = c.perClass ? { code: "student_not_found", status: 404 } : { code: c.code, status: 404 };
    assert.deepEqual(await refusal(dispatch(EU_REGISTRY, w.as(PEOPLE.tamar), c.name, c.input)), expected, `${c.name} after she left`);
  }
  assert.deepEqual(await dispatch(EU_REGISTRY, w.as(PEOPLE.tamar), "teacher.review_queue", {}), { items: [] });
  assert.equal(JSON.stringify(await dispatch(EU_REGISTRY, w.as(PEOPLE.tamar), "teacher.report_index", {})).includes(PEOPLE.noa), false, "the report list after she left");
  assert.equal(await allRows(w), left);

  // She is back, and the class is archived: an archived class teaches nobody.
  await w.store.update("eu_class_members", membership.id, { status: "active", removed_at: null });
  await w.store.update("eu_classes", klass, { status: "archived" });
  const archived = await allRows(w);
  for (const c of cases(klass, responseId, evaluationId, sessionId)) {
    if (c.classOnly) {
      assert.equal(JSON.stringify(await dispatch(EU_REGISTRY, w.as(PEOPLE.tamar), c.name, c.input)).includes(PEOPLE.noa), false, `${c.name} once the class is archived`);
      continue;
    }
    const expected = c.perClass ? { code: "class_archived", status: 409 } : { code: c.code, status: 404 };
    assert.deepEqual(await refusal(dispatch(EU_REGISTRY, w.as(PEOPLE.tamar), c.name, c.input)), expected, `${c.name} once the class is archived`);
  }
  assert.deepEqual(await dispatch(EU_REGISTRY, w.as(PEOPLE.tamar), "teacher.review_queue", {}), { items: [] });
  assert.deepEqual(await dispatch(EU_REGISTRY, w.as(PEOPLE.tamar), "teacher.report_index", {}), { classes: [] }, "an archived class is not in the report list");
  assert.equal(await allRows(w), archived);
});
