/**
 * A student's account, through the dispatcher: joining, the home screen and
 * its one next step, the class, the notice and consent, a guardian's link,
 * erasing data, the practice and progress screens, the built-in content
 * installer and the learning profile's arithmetic.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  call,
  EU_STUDENT_COLUMNS,
  EuError,
  goalFor,
  hashJoinCode,
  type EuActionName,
  type EuInput,
  type EuOutput,
  type EuSkillEvidenceRow,
  type EuTable,
  type SkillEstimate,
} from "../../supabase/functions/_shared/english-unit/index.ts";
import { EU_REGISTRY } from "../../supabase/functions/_shared/english-unit/api/actions.ts";
import { CONSENT_NOTICE_VERSION } from "../../supabase/functions/_shared/english-unit/consent.ts";
import { BUILTIN_QUESTION_SETS, BUILTIN_VIDEOS } from "../../supabase/functions/_shared/english-unit/content/index.ts";
import { builtinStatus, installBuiltinContent } from "../../supabase/functions/_shared/english-unit/content/install.ts";
import { synthRecording } from "../../supabase/functions/_shared/english-unit/evaluation/mock-provider.ts";
import { chooseGoal, estimateSkill, EVIDENCE_RULES, partLevel } from "../../supabase/functions/_shared/english-unit/memory/profile.ts";
import { addContent, addStudent, makeWorld, PEOPLE, SCHOOL_1, type TestWorld } from "../../supabase/functions/_shared/english-unit/testing/world.ts";
import { FIRST_MEETING_SCREEN, nextStep } from "../../supabase/functions/_shared/english-unit/views/cards.ts";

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

async function setJoinCode(w: TestWorld, classId: string, code: string): Promise<void> {
  await w.store.update("eu_classes", classId, { join_code_hash: await hashJoinCode(w.services, code) });
}

/** One practice session of a part with one recorded and submitted answer. */
async function practiseOnce(w: TestWorld, user: string, part: "A" | "B" | "C"): Promise<string> {
  const { session_id } = await go(w, user, "student.session_start", { kind: "part", mode: "practice", part });
  let view = await go(w, user, "student.session_begin", { session_id });
  if (view.step.kind === "choose") view = await go(w, user, "student.set_choose", { session_id, set_id: view.step.options[0].set_id });
  assert.equal(view.step.kind, "answer");
  if (view.step.kind !== "answer") return session_id;
  const started = await go(w, user, "student.recording_start", { response_id: view.step.response_id });
  const bytes = synthRecording({ seconds: 40, speech: [[1, 39]] });
  w.services.recordings.fulfil(started.upload.url.split("/").pop() ?? "", bytes);
  await go(w, user, "student.recording_commit", { response_id: view.step.response_id, path: started.upload.path, bytes: bytes.byteLength, duration_ms: 40_000, signal: null });
  await go(w, user, "student.answer_submit", { response_id: view.step.response_id, reason: "done" });
  return session_id;
}

/* ------------------------------ joining ------------------------------ */

test("a new student: the home screen asks her to join, joining takes four answers, and a wrong class code never blocks it", async () => {
  const w = await makeWorld({ students: false });
  await addContent(w.store);

  const before = await go(w, PEOPLE.dana, "student.home", {});
  assert.deepEqual(before.next, { kind: "onboard" });
  assert.equal(before.student.onboarded, false);
  assert.equal(before.student.name, "Dana Mizrahi");
  assert.deepEqual(before.parts.map((p) => [p.part, p.points, p.sessions, p.answers, p.level]), [["A", 25, 0, 0, null], ["B", 25, 0, 0, null], ["C", 50, 0, 0, null]]);
  assert.equal(before.goal, null, "no goal is shown before there is anything to base one on");
  assert.equal(await w.store.count("eu_students"), 0, "looking at the home screen creates nothing");

  const joined = await go(w, PEOPLE.dana, "student.onboard", { grade: 11, unit_level: 4, ui_language: "he", class_code: "ZZZZ-9999", notice_read: true });
  assert.equal(joined.class_joined, false);
  assert.equal(joined.class_code_problem, "not_found");
  assert.equal(joined.home.student.onboarded, true);
  assert.equal(joined.home.student.unit_level, 4);
  assert.equal(joined.home.student.feedback_language, "he");
  assert.equal(joined.home.consent.notice, true);
  assert.equal(joined.home.consent.ai, "missing", "a student's own click is never consent to AI processing");
  assert.deepEqual(joined.home.next, { kind: "practice", part: "A", mode: "practice", skill: null, minutes: 4 });
  assert.equal(joined.home.class, null);
  assert.equal(joined.home.project.exists, false, "no project is needed to begin");

  // She can practise at once.
  const { session_id } = await go(w, PEOPLE.dana, "student.session_start", { kind: "part", mode: "practice", part: "B" });
  assert.ok(session_id);
  // Joining again changes her details and keeps the day she joined.
  const first = (await w.store.get("eu_students", PEOPLE.dana))?.onboarded_at;
  await go(w, PEOPLE.dana, "student.onboard", { grade: 12, unit_level: 5, ui_language: "en" });
  const row = await w.store.get("eu_students", PEOPLE.dana);
  assert.equal(row?.onboarded_at, first);
  assert.deepEqual([row?.grade, row?.unit_level, row?.ui_language, row?.feedback_language], [12, 5, "en", "he"]);

  await refused(go(w, PEOPLE.dana, "student.onboard", { grade: 9 as never, unit_level: 4, ui_language: "he" }), "grade_not_allowed");
  await refused(go(w, PEOPLE.dana, "student.onboard", { grade: null, unit_level: 3 as never, ui_language: "he" }), "unit_level_not_allowed");
  await refused(go(w, PEOPLE.editor, "student.home", {}), "forbidden");
});

test("a class code joins one class of one school; another school's code is refused", async () => {
  const w = await makeWorld();
  await setJoinCode(w, w.classes.tamar.id, "ABCD2345");
  await setJoinCode(w, w.classes.yael.id, "EFGH6789");
  await setJoinCode(w, w.classes.rami.id, "JKMN2345");

  // Dana has no school yet: the class gives her one.
  const joined = await go(w, PEOPLE.dana, "student.class_join", { code: "abcd-2345" });
  assert.deepEqual(joined, { joined: true, problem: null, class: { id: w.classes.tamar.id, name: w.classes.tamar.name } });
  assert.equal((await w.store.get("eu_students", PEOPLE.dana))?.institution_id, SCHOOL_1);
  assert.deepEqual((await go(w, PEOPLE.dana, "student.home", {})).class, joined.class);

  // Another class of her school replaces the first; a class of another school does not.
  assert.equal((await go(w, PEOPLE.dana, "student.class_join", { code: "EFGH-6789" })).class?.id, w.classes.yael.id);
  const memberships = await w.store.find("eu_class_members", { where: { student_id: PEOPLE.dana } });
  assert.deepEqual(memberships.map((m) => m.status).sort(), ["active", "removed"]);
  assert.deepEqual(await go(w, PEOPLE.dana, "student.class_join", { code: "JKMN-2345" }), { joined: false, problem: "other_school", class: null });
  assert.deepEqual(await go(w, PEOPLE.dana, "student.class_join", { code: "nothing" }), { joined: false, problem: "not_found", class: null });

  // Joining the same class twice changes nothing; leaving ends the membership and is on record.
  await go(w, PEOPLE.dana, "student.class_join", { code: "EFGH-6789" });
  assert.equal((await w.store.find("eu_class_members", { where: { student_id: PEOPLE.dana, status: "active" } })).length, 1);
  await go(w, PEOPLE.dana, "student.class_leave", {});
  assert.equal((await go(w, PEOPLE.dana, "student.home", {})).class, null);
  const audit = await w.store.find("eu_audit_log", {});
  assert.deepEqual(audit.map((a) => a.action), ["class.member_add", "class.member_add", "class.member_remove"]);

  // An archived class takes no one.
  await w.store.update("eu_classes", w.classes.tamar.id, { status: "archived" });
  assert.equal((await go(w, PEOPLE.dana, "student.class_join", { code: "ABCD-2345" })).problem, "not_found");
});

/* ------------------------------ the home screen ------------------------------ */

test("the home screen counts what was really done and names one next step", async () => {
  const w = await makeWorld();
  await addContent(w.store);
  const empty = await go(w, PEOPLE.noa, "student.home", {});
  assert.deepEqual(empty.next, { kind: "practice", part: "A", mode: "practice", skill: null, minutes: 4 });
  assert.deepEqual(empty.simulation, { available: false, blockers: ["no_approved_clip"], taken: 0 });
  assert.equal(empty.voice.available, false);
  assert.equal(empty.class?.name, w.classes.tamar.name);
  assert.ok(empty.parts.every((p) => p.available && p.blockers.length === 0));

  await practiseOnce(w, PEOPLE.noa, "A");
  const after = await go(w, PEOPLE.noa, "student.home", {});
  assert.deepEqual(after.parts.map((p) => [p.part, p.sessions, p.answers]), [["A", 1, 1], ["B", 0, 0], ["C", 0, 0]]);
  assert.ok(after.parts[0].last_at);
  assert.equal(after.parts[0].level, null, "one session is not enough to name a level");
  assert.equal(after.next.kind === "practice" && after.next.part, "B", "the part practised least comes next");

  // A session that is running is the next step, whatever else there is.
  const { session_id } = await go(w, PEOPLE.noa, "student.session_start", { kind: "part", mode: "practice", part: "C" });
  assert.equal((await go(w, PEOPLE.noa, "student.home", {})).next.kind, "practice", "a session that was only opened is not something to resume");
  await go(w, PEOPLE.noa, "student.session_begin", { session_id });
  assert.deepEqual((await go(w, PEOPLE.noa, "student.home", {})).next, { kind: "resume", session_id, part: "C", mode: "practice", minutes: 8 });
});

test("the goal on the home screen comes from the learning profile, and the next practice works on it", async () => {
  const w = await makeWorld();
  await addContent(w.store);
  const estimate = (value: number): SkillEstimate => ({ estimate: value, support: 3, sessions: 4, updated_at: "2026-12-01T00:00:00.000Z" });
  await w.store.insert("eu_learning_profiles", {
    student_id: PEOPLE.noa,
    skills: { retell_clip: estimate(0.4), interpret_clip: estimate(0.8), speak_fluently: estimate(0.62) },
    goal: goalFor("retell_clip"),
    updated_at: "2026-12-01T00:00:00.000Z",
  });
  const home = await go(w, PEOPLE.noa, "student.home", {});
  assert.equal(home.goal?.skill, "retell_clip");
  assert.deepEqual(home.next, { kind: "practice", part: "C", mode: "practice", skill: "retell_clip", minutes: 8 });
  assert.equal(home.parts[2].level, "steady", "a level is a word, and only when several skills of the part have evidence");
  assert.equal(home.parts[0].level, null);
  assert.equal(JSON.stringify(home).includes("0.4"), false, "no estimate reaches a screen as a number");

  const progress = await go(w, PEOPLE.noa, "student.progress_view", {});
  assert.equal(progress.skills.length, 16);
  assert.deepEqual(progress.skills.filter((s) => s.level !== null).map((s) => [s.skill, s.level, s.sessions]), [["retell_clip", "building", 4], ["interpret_clip", "strong", 4], ["speak_fluently", "steady", 4]]);
});

test("the first meeting with Aria has no screen yet: nobody is offered it, and a live voice changes nothing about the next practice", async () => {
  const voice = { engine: "realtime" as const, mint: async () => ({ engine: "realtime" as const, model: "test", client_secret: "x", expires_at: "2026-12-07T01:00:00.000Z" }) };
  const w = await makeWorld({ aiConsent: true, services: { voice } });
  await addContent(w.store);
  assert.equal(FIRST_MEETING_SCREEN, false, "when the room gets that screen, this test and the home change with it");
  const home = await go(w, PEOPLE.noa, "student.home", {});
  assert.equal(home.voice.available, true);
  assert.deepEqual(home.next, { kind: "practice", part: "A", mode: "practice", skill: null, minutes: 4 }, "Aria can speak for her, and the next step is still her next practice");
  // Dana has no AI consent: the same next practice, with nothing lost.
  const dana = await go(w, PEOPLE.dana, "student.home", {});
  assert.deepEqual(dana.voice, { available: false, reason: "no_ai_consent", engine: "realtime" });
  assert.deepEqual(dana.next, home.next);

  // With a live voice the next practice still follows her evidence (it used to be replaced by a meeting no screen could hold).
  const estimate = (value: number): SkillEstimate => ({ estimate: value, support: 3, sessions: 4, updated_at: "2026-12-01T00:00:00.000Z" });
  await w.store.insert("eu_learning_profiles", { student_id: PEOPLE.noa, skills: { retell_clip: estimate(0.4) }, goal: goalFor("retell_clip"), updated_at: "2026-12-01T00:00:00.000Z" });
  assert.deepEqual((await go(w, PEOPLE.noa, "student.home", {})).next, { kind: "practice", part: "C", mode: "practice", skill: "retell_clip", minutes: 8 });

  // After she withdraws consent Aria no longer speaks for Noa.
  assert.equal((await go(w, PEOPLE.noa, "student.ai_consent_withdraw", {})).ai, "withdrawn");
  assert.equal((await go(w, PEOPLE.noa, "student.home", {})).voice.available, false);
  assert.equal((await w.store.find("eu_audit_log", { where: { action: "consent.withdraw" } })).length, 1);
  await go(w, PEOPLE.noa, "student.ai_consent_withdraw", {});
  assert.equal((await w.store.find("eu_consents", { where: { student_id: PEOPLE.noa, decision: "withdrawn" } })).length, 1, "withdrawing twice records it once");
});

test("the rule for the first meeting, for the day it has a screen: offered once, and only when Aria can speak for this student", async () => {
  const voice = { engine: "realtime" as const, mint: async () => ({ engine: "realtime" as const, model: "test", client_secret: "x", expires_at: "2026-12-07T01:00:00.000Z" }) };
  const w = await makeWorld({ aiConsent: true, services: { voice } });
  await addContent(w.store);
  const home = await go(w, PEOPLE.noa, "student.home", {});
  const input = { onboarded: true, consent: home.consent, voice: home.voice, goal: home.goal, parts: home.parts, firstMeeting: true };
  assert.deepEqual(nextStep({ ...input, sessions: [] }), { kind: "meet_aria", minutes: 6 });
  assert.equal(nextStep({ ...input, sessions: [], voice: { available: false, reason: "no_ai_consent", engine: "realtime" } }).kind, "practice", "no live voice: straight to practice");

  // A meeting that was only made is not a meeting; one she began is, and it is not offered twice.
  const { session_id } = await go(w, PEOPLE.noa, "student.session_start", { kind: "intro", mode: "learning" });
  const rows = () => w.store.find("eu_sessions", { where: { student_id: PEOPLE.noa, kind: "intro" } });
  assert.equal((await rows())[0].status, "created");
  assert.deepEqual(nextStep({ ...input, sessions: await rows() }), { kind: "meet_aria", minutes: 6 });
  await w.store.update("eu_sessions", session_id, { status: "completed" });
  assert.equal(nextStep({ ...input, sessions: await rows() }).kind, "practice");
});

/* ------------------------------ notice and consent ------------------------------ */

test("the notice comes before anything is recorded; a staff account consents for herself, a student never does", async () => {
  const w = await makeWorld({ students: false });
  await addContent(w.store);
  await addStudent(w.store, PEOPLE.dana, { level: 4, institution: null, notice: false, ai: null, recordedBy: null });
  await addStudent(w.store, PEOPLE.tamar, { level: 5, institution: SCHOOL_1, notice: false, ai: null, recordedBy: null });

  const home = await go(w, PEOPLE.dana, "student.home", {});
  assert.deepEqual(home.next, { kind: "read_notice" });
  assert.ok(home.parts.every((p) => p.available && p.blockers.includes("notice_not_read")), "the parts are there; the notice is one step on the same screen");
  assert.deepEqual(home.simulation.blockers[0], "notice_not_read");

  const student = await go(w, PEOPLE.dana, "student.notice_ack", {});
  assert.deepEqual([student.notice, student.ai, student.aiBasis], [true, "missing", null]);
  await go(w, PEOPLE.dana, "student.notice_ack", {});
  assert.equal((await w.store.find("eu_consents", { where: { student_id: PEOPLE.dana } })).length, 1, "reading it again records nothing new");

  const staff = await go(w, PEOPLE.tamar, "student.notice_ack", {});
  assert.deepEqual([staff.notice, staff.ai, staff.aiBasis], [true, "granted", "staff"]);
  // A staff member who said no is not asked again by reading the notice.
  await go(w, PEOPLE.tamar, "student.ai_consent_withdraw", {});
  const again = await go(w, PEOPLE.tamar, "student.notice_ack", {});
  assert.deepEqual([again.ai, again.aiBasis, again.aiNoBy], ["withdrawn", null, "student"]);
});

test("a guardian's link: made by the student, used once, and it shows a guardian only a first name", async () => {
  const w = await makeWorld();
  const first = await go(w, PEOPLE.noa, "student.guardian_link", {});
  const second = await go(w, PEOPLE.noa, "student.guardian_link", {});
  assert.notEqual(first.token, second.token);
  assert.equal(JSON.stringify(await w.store.find("eu_guardian_links", {})).includes(second.token), false, "only a hash of the token is stored");
  assert.deepEqual(await go(w, null, "guardian.view", { token: first.token }), { valid: false, student_first_name: null, notice_version: CONSENT_NOTICE_VERSION, already: null }, "a new link cancels the one before");

  const view = await go(w, null, "guardian.view", { token: second.token });
  assert.deepEqual(view, { valid: true, student_first_name: "Noa", notice_version: CONSENT_NOTICE_VERSION, already: null });
  assert.deepEqual((await go(w, PEOPLE.noa, "student.settings_view", {})).guardian_link, { expires_at: second.expires_at });

  await refused(go(w, null, "guardian.decide", { token: second.token, guardian_name: "R", relation: "mother", decision: "granted" }), "guardian_name_too_short");
  await go(w, null, "guardian.decide", { token: second.token, guardian_name: "Ruth Levi", relation: "mother", decision: "granted" });
  const consent = (await go(w, PEOPLE.noa, "student.settings_view", {})).consent;
  assert.deepEqual([consent.ai, consent.aiBasis, consent.aiNoBy], ["granted", "guardian", null]);
  const row = (await w.store.find("eu_consents", { where: { student_id: PEOPLE.noa, basis: "guardian" } }))[0];
  assert.deepEqual([row.recorded_by, row.evidence.guardian_name, row.evidence.relation], [null, "Ruth Levi", "mother"]);

  await refused(go(w, null, "guardian.decide", { token: second.token, guardian_name: "Someone Else", relation: "uncle", decision: "declined" }), "link_not_valid");
  assert.deepEqual(await go(w, null, "guardian.view", { token: second.token }), { valid: false, student_first_name: "Noa", notice_version: CONSENT_NOTICE_VERSION, already: "granted" });
  assert.equal((await go(w, PEOPLE.noa, "student.settings_view", {})).guardian_link, null);

  // A link that ran out, and a guardian who says no.
  const late = await go(w, PEOPLE.lior, "student.guardian_link", {});
  w.store.advance(15 * 86_400_000);
  assert.equal((await go(w, null, "guardian.view", { token: late.token })).valid, false);
  await refused(go(w, null, "guardian.decide", { token: late.token, guardian_name: "Avi Cohen", relation: "father", decision: "granted" }), "link_not_valid");
  const fresh = await go(w, PEOPLE.lior, "student.guardian_link", {});
  await go(w, null, "guardian.decide", { token: fresh.token, guardian_name: "Avi Cohen", relation: "father", decision: "declined" });
  const declined = (await go(w, PEOPLE.lior, "student.settings_view", {})).consent;
  assert.deepEqual([declined.ai, declined.aiNoBy], ["withdrawn", "guardian"], "she is told it was a guardian who said no");
  assert.equal((await go(w, null, "guardian.view", { token: fresh.token })).already, "declined");
});

/* ------------------------------ erasing data ------------------------------ */

test("a student can erase her recordings, or everything; the audit log keeps only that it happened", async () => {
  const w = await makeWorld();
  await addContent(w.store);
  const session = await practiseOnce(w, PEOPLE.noa, "B");
  await practiseOnce(w, PEOPLE.lior, "B");
  assert.equal(w.services.recordings.objects.size, 2);

  assert.deepEqual(await go(w, PEOPLE.noa, "student.data_delete", { scope: "recordings" }), { recordings_removed: 1 });
  assert.equal(w.services.recordings.objects.size, 1, "only her own recording is gone");
  const kept = (await w.store.find("eu_responses", { where: { session_id: session } }))[0];
  assert.deepEqual(kept.files, []);
  assert.equal(kept.log.at(-1)?.detail, "deleted_by_student");

  assert.deepEqual(await go(w, PEOPLE.noa, "student.data_delete", { scope: "everything" }), { recordings_removed: 0 });
  for (const [table, column] of Object.entries(EU_STUDENT_COLUMNS)) {
    const rows = await w.store.find(table as EuTable, { where: { [column]: PEOPLE.noa } as never });
    assert.equal(rows.length, 0, `${table} still holds her rows`);
  }
  assert.ok(await w.store.get("eu_students", PEOPLE.lior), "nobody else is touched");
  assert.equal(w.services.recordings.objects.size, 1);
  const audit = await w.store.find("eu_audit_log", { where: { action: "data.delete" } });
  assert.deepEqual(audit.map((a) => a.details), [{ scope: "recordings", recordings_removed: 1 }, { scope: "everything", recordings_removed: 0 }]);
  // She is a new student again.
  assert.deepEqual((await go(w, PEOPLE.noa, "student.home", {})).next, { kind: "onboard" });
});

/* ------------------------------ practice and progress screens ------------------------------ */

test("the practice screen of each part lists what can really be practised", async () => {
  const w = await makeWorld();
  await addContent(w.store);
  const a = await go(w, PEOPLE.noa, "student.practice_view", { part: "A" });
  assert.deepEqual(a.topics.map((t) => [t.id, t.sets]), [["school", 1], ["friends", 1], ["free-time", 1], ["technology", 1]]);
  assert.equal(a.topics[0].label.he, "בית הספר ולמידה");
  assert.deepEqual(a.modes, [{ mode: "practice", available: true, blockers: [] }, { mode: "learning", available: true, blockers: [] }]);
  assert.equal(a.goal?.skill, "answer_both_questions");
  assert.deepEqual([a.clips, a.resume, a.project], [[], null, { exists: false, title: null }]);

  const c = await go(w, PEOPLE.noa, "student.practice_view", { part: "C" });
  assert.equal(c.clips.length, 1);
  assert.deepEqual([c.clips[0].practiced, c.clips[0].reviewed], [false, false]);
  assert.ok(c.clips[0].seconds > 0);
  assert.equal(JSON.stringify(c).includes("CLIP-ANALYSIS"), false, "a clip on the practice screen is its title, its maker and its length");
  await practiseOnce(w, PEOPLE.noa, "C");
  const again = await go(w, PEOPLE.noa, "student.practice_view", { part: "C" });
  assert.equal(again.clips[0].practiced, true);
  assert.equal(again.resume?.mode, "practice", "the second answer of the clip is still open");
  assert.equal(again.card.answers, 1);

  // With nothing published for a part, the screen says so; nothing is invented.
  const bare = await makeWorld();
  const none = await go(bare, PEOPLE.noa, "student.practice_view", { part: "C" });
  assert.deepEqual([none.card.available, none.card.blockers, none.clips], [false, ["no_published_clip"], []]);
  assert.deepEqual(none.modes.map((m) => m.available), [false, false]);
});

test("the progress screen lists ended sessions with answers, newest first", async () => {
  const w = await makeWorld();
  await addContent(w.store);
  const first = await practiseOnce(w, PEOPLE.noa, "B");
  const second = await practiseOnce(w, PEOPLE.noa, "A");
  // A session that was opened and left has nothing to show.
  await go(w, PEOPLE.noa, "student.session_start", { kind: "part", mode: "learning", part: "B" });
  const progress = await go(w, PEOPLE.noa, "student.progress_view", {});
  assert.deepEqual(progress.history.map((h) => h.session_id), [second, first]);
  assert.deepEqual(progress.history.map((h) => [h.part, h.mode, h.status, h.waiting]), [["A", "practice", "completed", 1], ["B", "practice", "completed", 1]]);
  assert.ok(progress.skills.every((s) => s.level === null && s.sessions === 0));
  assert.equal(progress.goal, null);
  assert.equal(progress.simulations, 0);
});

test("settings: the level and the languages are hers to change", async () => {
  const w = await makeWorld();
  const saved = await go(w, PEOPLE.noa, "student.settings_save", { unit_level: 4, feedback_language: "en" });
  assert.deepEqual([saved.student.unit_level, saved.student.feedback_language, saved.student.ui_language, saved.student.grade], [4, "en", "he", 11]);
  assert.equal(saved.class?.id, w.classes.tamar.id);
  await refused(go(w, PEOPLE.noa, "student.settings_save", { unit_level: 3 as never }), "unit_level_not_allowed");
  // Accommodations are a teacher's to set: nothing a student sends changes them.
  await go(w, PEOPLE.noa, "student.settings_save", { accommodations: { extra_time_percent: 50 } } as never);
  assert.deepEqual((await w.store.get("eu_students", PEOPLE.noa))?.accommodations, {});
});

/* ------------------------------ built-in content ------------------------------ */

test("the built-in bank installs once, follows the code while untouched, and never overrides a person", async () => {
  const w = await makeWorld();
  const builtin = BUILTIN_VIDEOS.length + BUILTIN_QUESTION_SETS.length;
  assert.deepEqual(await builtinStatus(w.store), { available: builtin, installed: 0, outdated: 0 });
  assert.deepEqual(await installBuiltinContent(w.store), { installed: builtin, updated: 0 });
  assert.deepEqual(await installBuiltinContent(w.store), { installed: 0, updated: 0 });
  assert.equal(await w.store.count("eu_question_sets"), BUILTIN_QUESTION_SETS.length);
  assert.equal(await w.store.count("eu_videos"), BUILTIN_VIDEOS.length);

  // A student of either level has Part A and Part B to practise at once, and no simulation before a person approves content.
  // Part C waits until an editor has played a clip in the product's player and published it.
  const home = await go(w, PEOPLE.noa, "student.home", {});
  assert.deepEqual(home.parts.map((p) => p.available), [true, true, false]);
  assert.deepEqual(home.simulation.blockers, ["no_approved_clip"]);
  const topics = (await go(w, PEOPLE.dana, "student.practice_view", { part: "A" })).topics;
  assert.equal(topics.length, 12);
  assert.ok(topics.every((t) => t.sets >= 2));

  const [one, two, three] = BUILTIN_QUESTION_SETS;
  // An older installed wording nobody touched is brought up to date.
  await w.store.update("eu_question_sets", one.id, { keywords: null });
  // A row a person approved, and a row a person changed, stay as they are.
  await w.store.update("eu_question_sets", two.id, { keywords: null, review_status: "approved", reviewed_by: PEOPLE.editor, reviewed_at: w.store.now(), updated_at: w.store.now() });
  await w.store.update("eu_question_sets", three.id, { intro: "An editor's own lead-in.", updated_at: w.store.now() });
  assert.equal((await builtinStatus(w.store)).outdated, 3);
  assert.deepEqual(await installBuiltinContent(w.store), { installed: 0, updated: 1 });
  assert.deepEqual((await w.store.get("eu_question_sets", one.id))?.keywords, one.keywords);
  assert.equal((await w.store.get("eu_question_sets", two.id))?.keywords, null);
  assert.equal((await w.store.get("eu_question_sets", three.id))?.intro, "An editor's own lead-in.");
  assert.equal((await builtinStatus(w.store)).outdated, 2);
});

/* ------------------------------ the learning profile ------------------------------ */

test("the learning profile concludes nothing from one session, and weighs evidence by its quality", () => {
  const now = "2026-12-07T00:00:00.000Z";
  const row = (session: string, level: number, over: Partial<EuSkillEvidenceRow> = {}): EuSkillEvidenceRow => ({
    id: `e-${session}-${level}`,
    student_id: PEOPLE.noa,
    skill: "develop_ideas",
    session_id: session,
    response_id: null,
    level,
    weight: 1,
    basis: { source: "evaluation", assistance: "independent", new_question: true },
    created_at: now,
    ...over,
  });
  assert.equal(estimateSkill([row("s1", 0.9), row("s1", 0.9), row("s1", 0.9)], now).estimate, null, "three answers of one session are one session");
  assert.equal(estimateSkill([row("s1", 0.9), row("s2", 0.9)], now).estimate, null);
  assert.deepEqual(estimateSkill([row("s1", 0.9), row("s2", 0.6), row("s3", 0.6)], now), { estimate: 0.7, support: 3, sessions: 3, updated_at: now });
  // Weak evidence (help was given: low weight) does not add up to a conclusion however often it repeats.
  assert.equal(estimateSkill([row("s1", 0.9, { weight: 0.2 }), row("s2", 0.9, { weight: 0.2 }), row("s3", 0.9, { weight: 0.2 })], now).estimate, null);
  // A question she has already answered counts half; old evidence fades.
  const repeated = estimateSkill([row("s1", 1, { basis: { source: "evaluation", assistance: "independent", new_question: false } }), row("s2", 0.5), row("s3", 0.5), row("s4", 0.5)], now);
  assert.equal(repeated.estimate, 0.57);
  const old = new Date(Date.parse(now) - EVIDENCE_RULES.halfLifeDays * 86_400_000).toISOString();
  assert.equal(estimateSkill([row("s1", 1, { created_at: old }), row("s2", 0), row("s3", 0), row("s4", 1, { created_at: old })], now).estimate, 0.33);

  const e = (estimate: number | null): SkillEstimate => ({ estimate, support: 3, sessions: 3, updated_at: now });
  // One main goal: the weakest skill. At most two more, and only ones that are still building.
  const goal = chooseGoal({ develop_ideas: e(0.6), speak_fluently: e(0.3), control_tenses: e(0.45), use_varied_words: e(0.4), basic_accuracy: e(0.2), give_reasons: e(null) }, "organise_answer");
  assert.deepEqual([goal?.skill, goal?.secondary], ["basic_accuracy", ["speak_fluently", "use_varied_words"]]);
  // Before any skill has an estimate: what the latest feedback pointed at; and with nothing at all, no goal.
  assert.equal(chooseGoal({ give_reasons: e(null) }, "organise_answer")?.skill, "organise_answer");
  assert.equal(chooseGoal({}, null), null);
  assert.equal(chooseGoal({}, "not-a-skill"), null);
  assert.equal(partLevel({ skills: { retell_clip: e(0.9) } }, "C"), null, "one skill does not name a part's level");
  assert.equal(partLevel({ skills: { retell_clip: e(0.9), interpret_clip: e(0.7) } }, "C"), "strong");
});
