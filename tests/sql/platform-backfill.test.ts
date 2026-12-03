/**
 * Backward compatibility: "production as it is today" (an admin-created
 * lecturer with a course roster, a student, a guest, a finished interview with
 * its report) seeded BEFORE the platform migration. After it, everything the
 * main product relies on must behave exactly as before.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import type { PGlite } from "@electric-sql/pglite";
import { as, createPlatformDb, rpc, type TestUser } from "./platform-db.ts";

let db: PGlite;
let lecturer: TestUser;
let student: TestUser;
let guest: TestUser;
let courseId: string;
let assignmentId: string;
let interviewId: string;

before(async () => {
  db = await createPlatformDb({
    beforePlatform: async (d) => {
      const lec = (await d.query<{ r: { user_id: string } }>("select public.admin_create_account('dr.levi', 'ד״ר לוי', 'lecturer', 'Passw0rd!x', null, '{}') as r")).rows[0].r;
      const stu = (await d.query<{ r: { user_id: string } }>("select public.admin_create_account('noa.k', 'נועה', 'student', 'Passw0rd!y', null, '{}') as r")).rows[0].r;
      lecturer = { id: lec.user_id, email: "dr.levi@users.podtask.app" };
      student = { id: stu.user_id, email: "noa.k@users.podtask.app" };
      const g = await d.query<{ id: string }>(
        "insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values (gen_random_uuid(), 'guest-x1@guest.podtask.app', '{\"full_name\":\"Guest visitor\"}', now()) returning id",
      );
      guest = { id: g.rows[0].id, email: "guest-x1@guest.podtask.app" };
      courseId = (await d.query<{ id: string }>(
        "insert into public.courses (institution_id, name, code) values ('00000000-0000-4000-a000-0000000d3170', 'פסיכולוגיה', 'PSY1') returning id",
      )).rows[0].id;
      await d.query("insert into public.course_members (course_id, user_id, role) values ($1, $2, 'lecturer'), ($1, $3, 'student')", [courseId, lecturer.id, student.id]);
      assignmentId = (await d.query<{ id: string }>("insert into public.assignments (course_id, title, status) values ($1, 'עבודה ותיקה', 'published') returning id", [courseId])).rows[0].id;
      const sub = (await d.query<{ id: string }>("insert into public.submissions (assignment_id, student_id, status) values ($1, $2, 'report_ready') returning id", [assignmentId, student.id])).rows[0].id;
      interviewId = (await d.query<{ id: string }>(
        "insert into public.interviews (submission_id, assignment_id, student_id, status) values ($1, $2, $3, 'completed') returning id",
        [sub, assignmentId, student.id],
      )).rows[0].id;
      await d.query(
        "insert into public.reports (submission_id, interview_id, student_id, assignment_id, overall_level, rubric_result, status) values ($1, $2, $3, $4, 'high', '{\"overall_score\": 90}', 'ready')",
        [sub, interviewId, student.id, assignmentId],
      );
    },
  });
});

after(async () => {
  await db.close();
});

test("every existing account gets an access row matching today's role", async () => {
  const { rows } = await db.query<{ user_id: string; role: string; lecturer_approval: string; prole: string }>(
    "select ua.user_id, ua.role, ua.lecturer_approval, p.role as prole from public.user_access ua join public.profiles p on p.id = ua.user_id",
  );
  const by = new Map(rows.map((r) => [r.user_id, r]));
  assert.deepEqual(
    { role: by.get(lecturer.id)!.role, approval: by.get(lecturer.id)!.lecturer_approval, prole: by.get(lecturer.id)!.prole },
    { role: "lecturer", approval: "approved", prole: "lecturer" },
  );
  assert.equal(by.get(student.id)!.role, "student");
  assert.equal(by.get(guest.id)!.role, "guest");
  const missing = await db.query("select p.id from public.profiles p left join public.user_access ua on ua.user_id = p.id where ua.user_id is null");
  assert.equal(missing.rows.length, 0);
});

test("the legacy roster became a link, and the lecturer still sees everything they saw", async () => {
  const links = await db.query<{ source: string }>("select source from public.lecturer_students where lecturer_id = $1 and student_id = $2 and status = 'active'", [lecturer.id, student.id]);
  assert.deepEqual(links.rows.map((r) => r.source), ["legacy"]);
  const seen = await as(db, lecturer, async () => ({
    profile: (await db.query("select id from public.profiles where id = $1", [student.id])).rows.length,
    report: (await db.query("select id from public.reports where interview_id = $1", [interviewId])).rows.length,
    roster: (await db.query("select user_id from public.course_members where course_id = $1", [courseId])).rows.length,
  }));
  assert.deepEqual(seen, { profile: 1, report: 1, roster: 2 });
});

test("legacy students keep seeing their report at once and can still submit to course assignments", async () => {
  const rep = await as(db, student, () => db.query("select id from public.reports where interview_id = $1", [interviewId]));
  assert.equal(rep.rows.length, 1, "legacy results visibility unchanged");
  const second = (await db.query<{ id: string }>("insert into public.assignments (course_id, title, status) values ($1, 'עוד עבודה', 'published') returning id", [courseId])).rows[0].id;
  const ins = await as(db, student, () => db.query("insert into public.submissions (assignment_id, student_id, status) values ($1, $2, 'uploaded') returning id", [second, student.id]));
  assert.equal(ins.rows.length, 1);
});

test("the legacy lecturer UI paths keep working: direct assignment insert and status change", async () => {
  const created = await as(db, lecturer, () =>
    db.query<{ id: string }>("insert into public.assignments (course_id, title, status, settings) values ($1, 'מהממשק הישן', 'draft', '{}') returning id", [courseId]),
  );
  await as(db, lecturer, () => db.query("update public.assignments set status = 'published' where id = $1", [created.rows[0].id]));
  const [{ status }] = (await db.query<{ status: string }>("select status from public.assignments where id = $1", [created.rows[0].id])).rows;
  assert.equal(status, "published");
  // admin_create_account still creates lecturers, now mirrored into user_access.
  const r = await rpc<{ user_id: string }>(db, "admin_create_account", { p_username: "dr.new", p_full_name: "ד״ר חדשה", p_role: "lecturer", p_password: "Passw0rd!z" });
  const [ua] = (await db.query<{ role: string; lecturer_approval: string }>("select role, lecturer_approval from public.user_access where user_id = $1", [r.user_id])).rows;
  assert.deepEqual(ua, { role: "lecturer", lecturer_approval: "approved" });
});
