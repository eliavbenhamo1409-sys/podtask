/**
 * Platform access model, end to end at the data layer (spec §10-§13, §18,
 * §23): the real migration chain in PGlite, every statement executed as the
 * acting user through the `authenticated` role (RLS + SECURITY DEFINER as in
 * production). The tests run in order and share one database.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import type { PGlite } from "@electric-sql/pglite";
import { as, createPlatformDb, rejects, rpc, signUp, type TestUser } from "./platform-db.ts";

const KU = { knowledge: 30, understanding: 40, process: 10, critical_thinking: 10, reflection: 5, presentation: 5 };
const DEMO_INSTITUTION = "00000000-0000-4000-a000-0000000d3170";

let db: PGlite;
let admin: TestUser;
let lecA: TestUser;
let lecB: TestUser;
let s1: TestUser;
let s2: TestUser;
let s3: TestUser;
let guest: TestUser;
let assignmentA: string;
let assignmentB: string;

const AAL2 = { aal: "aal2" as const };

async function rows<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await db.query<T>(sql, params)).rows;
}

before(async () => {
  db = await createPlatformDb();
  admin = await signUp(db, { name: "מנהלת המערכת" });
  lecA = await signUp(db, { name: "ד״ר אביטל", requestedRole: "lecturer" });
  lecB = await signUp(db, { name: "ד״ר ברק", requestedRole: "lecturer" });
  s1 = await signUp(db, { name: "תלמידה אחת" });
  s2 = await signUp(db, { name: "תלמיד שניים" });
  s3 = await signUp(db, { name: "תלמידה שלוש" });
  guest = await signUp(db, { email: `guest-${Math.random().toString(36).slice(2)}@guest.podtask.app`, name: "Guest visitor" });
  // Bootstrap: service role / SQL editor only.
  await rpc(db, "admin_bootstrap_super_admin", { p_email: admin.email });
});

after(async () => {
  await db.close();
});

test("sign-up metadata is a request: a lecturer sign-up is pending and the profile stays a student", async () => {
  const [a] = await rows<{ role: string; lecturer_approval: string; prole: string }>(
    "select ua.role, ua.lecturer_approval, p.role as prole from public.user_access ua join public.profiles p on p.id = ua.user_id where ua.user_id = $1",
    [lecA.id],
  );
  assert.deepEqual(a, { role: "lecturer", lecturer_approval: "pending", prole: "student" });
  const [g] = await rows<{ role: string }>("select role from public.user_access where user_id = $1", [guest.id]);
  assert.equal(g.role, "guest");
  // A client-supplied institution is ignored; a server-set one is honoured.
  const fake = await signUp(db, { userInstitution: "11111111-1111-4111-a111-111111111111" });
  const [p] = await rows<{ institution_id: string }>("select institution_id from public.profiles where id = $1", [fake.id]);
  assert.equal(p.institution_id, DEMO_INSTITUTION);
});

test("§18: a user cannot raise their own role or grant themselves admin through the API", async () => {
  await as(db, s1, async () => {
    await rejects(db.query("update public.profiles set role = 'lecturer' where id = $1", [s1.id]), "profile_role_change_forbidden");
    const upd = await db.query("update public.user_access set role = 'lecturer', lecturer_approval = 'approved' where user_id = $1", [s1.id]);
    assert.equal(upd.affectedRows, 0, "no update policy on user_access");
    await rejects(db.query("insert into public.platform_admins (user_id) values ($1)", [s1.id]), /row-level security|permission denied/);
    await rejects(rpc(db, "admin_bootstrap_super_admin", { p_email: s1.email }), "permission denied");
  });
  const [r] = await rows<{ role: string }>("select role from public.user_access where user_id = $1", [s1.id]);
  assert.equal(r.role, "student");
});

test("§18: the Super Admin console needs the admin grant AND a second factor", async () => {
  await as(db, admin, () => rejects(rpc(db, "admin_overview"), "mfa_required"));
  await as(db, s1, () => rejects(rpc(db, "admin_overview"), "forbidden"), AAL2);
  await as(db, null, () => rejects(rpc(db, "admin_overview"), /permission denied|not_authenticated/));
  const ov = await as(db, admin, () => rpc<{ users: { lecturers_pending: number; guests: number } }>(db, "admin_overview"), AAL2);
  assert.equal(ov.users.lecturers_pending, 2);
  assert.equal(ov.users.guests, 1);
});

test("a pending lecturer can draft but not publish, invite or see students", async () => {
  const draft = await as(db, lecA, () =>
    rpc<{ assignment_id: string; status: string }>(db, "lecturer_save_assignment", {
      p_assignment_id: null,
      p_payload: { title: "ספר חקר", language: "he", preset_key: "knowledge_understanding", weights: { ...KU, knowledge: 50 }, audience: "recipients" },
    }),
  );
  assert.equal(draft.status, "draft", "a draft may hold unfinished weights");
  assignmentA = draft.assignment_id;
  await as(db, lecA, () =>
    rejects(rpc(db, "lecturer_save_assignment", { p_assignment_id: assignmentA, p_payload: { title: "ספר חקר", weights: KU, audience: "all_linked", publish: true } }), "lecturer_not_approved"),
  );
  await as(db, lecA, () => rejects(rpc(db, "lecturer_create_invitation", {}), "lecturer_not_approved"));
  await as(db, lecA, () => rejects(rpc(db, "lecturer_create_course", { p_name: "x", p_code: "X1" }), "forbidden"));
  const seen = await as(db, lecA, () => rows("select id from public.profiles where id <> $1", [lecA.id]));
  assert.equal(seen.length, 0);
  const own = await as(db, lecA, () => rows("select id from public.assignments where id = $1", [assignmentA]));
  assert.equal(own.length, 1, "the owner reads their own draft");
});

test("approval by the Super Admin activates the lecturer and is audited", async () => {
  await as(db, admin, () => rpc(db, "admin_set_lecturer_approval", { p_user_id: lecA.id, p_decision: "approved", p_note: "verified" }), AAL2);
  await as(db, admin, () => rpc(db, "admin_set_lecturer_approval", { p_user_id: lecB.id, p_decision: "approved" }), AAL2);
  const [p] = await rows<{ role: string }>("select role from public.profiles where id = $1", [lecA.id]);
  assert.equal(p.role, "lecturer", "profiles.role mirrors the approval");
  const audit = await rows<{ action: string; actor_kind: string }>("select action, actor_kind from public.audit_log where target_id = $1", [lecA.id]);
  assert.deepEqual(audit.map((a) => a.action), ["lecturer.approved"]);
  assert.equal(audit[0].actor_kind, "super_admin");
});

test("§12: admin linking, many-to-many, guests excluded", async () => {
  const l1 = await as(db, admin, () => rpc<{ status: string }>(db, "admin_link", { p_lecturer_id: lecA.id, p_student_id: s1.id }), AAL2);
  assert.equal(l1.status, "linked");
  const again = await as(db, admin, () => rpc<{ status: string }>(db, "admin_link", { p_lecturer_id: lecA.id, p_student_id: s1.id }), AAL2);
  assert.equal(again.status, "already_linked", "no duplicate links");
  await as(db, admin, () => rpc(db, "admin_link", { p_lecturer_id: lecB.id, p_student_id: s1.id }), AAL2);
  await as(db, admin, () => rejects(rpc(db, "admin_link", { p_lecturer_id: lecA.id, p_student_id: guest.id }), "not_a_student_account"), AAL2);
  const aSees = await as(db, lecA, () => rows<{ id: string }>("select id from public.profiles where id = $1", [s1.id]));
  assert.equal(aSees.length, 1, "a linked lecturer sees the student");
  const aSeesS3 = await as(db, lecA, () => rows("select id from public.profiles where id = $1", [s3.id]));
  assert.equal(aSeesS3.length, 0);
  const mine = await as(db, s1, () => rows("select lecturer_id from public.lecturer_students where student_id = $1 and status = 'active'", [s1.id]));
  assert.equal(mine.length, 2, "a student may have several lecturers");
});

test("§12/§18: invitations are bound, single-use, expiring and revocable", async () => {
  const inv = await as(db, lecA, () => rpc<{ token: string; id: string }>(db, "lecturer_create_invitation", { p_email: s2.email, p_days: 7, p_max_uses: 1 }));
  assert.ok(inv.token.length >= 30);
  const [stored] = await rows<{ token_hash: string }>("select token_hash from public.lecturer_invitations where id = $1", [inv.id]);
  assert.notEqual(stored.token_hash, inv.token, "only the hash is stored");
  // Someone else's invitation.
  const other = await as(db, s1, () => rpc<{ ok: boolean; reason: string }>(db, "accept_invitation", { p_token: inv.token }));
  assert.deepEqual(other, { ok: false, reason: "other_account" });
  const g = await as(db, guest, () => rpc<{ ok: boolean; reason: string }>(db, "accept_invitation", { p_token: inv.token }));
  assert.equal(g.ok, false);
  const preview = await as(db, s2, () => rpc<{ valid: boolean; lecturer_name: string }>(db, "invitation_preview", { p_token: inv.token }));
  assert.equal(preview.valid, true);
  assert.equal(preview.lecturer_name, "ד״ר אביטל");
  const ok = await as(db, s2, () => rpc<{ ok: boolean; status: string }>(db, "accept_invitation", { p_token: inv.token }));
  assert.deepEqual({ ok: ok.ok, status: ok.status }, { ok: true, status: "linked" });
  const twice = await as(db, s2, () => rpc<{ status: string }>(db, "accept_invitation", { p_token: inv.token }));
  assert.equal(twice.status, "already_linked");
  // Open invitation: expiry and revocation.
  const open = await as(db, lecA, () => rpc<{ token: string; id: string }>(db, "lecturer_create_invitation", { p_days: 1, p_max_uses: 5 }));
  await db.query("update public.lecturer_invitations set expires_at = now() - interval '1 minute' where id = $1", [open.id]);
  assert.equal((await as(db, s3, () => rpc<{ reason: string }>(db, "accept_invitation", { p_token: open.token }))).reason, "expired");
  const rev = await as(db, lecA, () => rpc<{ token: string; id: string }>(db, "lecturer_create_invitation", { p_days: 1, p_max_uses: 5 }));
  await as(db, lecA, () => rpc(db, "lecturer_revoke_invitation", { p_id: rev.id }));
  assert.equal((await as(db, s3, () => rpc<{ reason: string }>(db, "accept_invitation", { p_token: rev.token }))).reason, "revoked");
  assert.equal((await as(db, s3, () => rpc<{ reason: string }>(db, "accept_invitation", { p_token: "not-a-real-token-at-all-000000000" }))).reason, "invalid");
  // Lecturer B cannot see or revoke lecturer A's invitations.
  const bSees = await as(db, lecB, () => rows("select id from public.lecturer_invitations"));
  assert.equal(bSees.length, 0);
  await as(db, lecB, () => rejects(rpc(db, "lecturer_revoke_invitation", { p_id: open.id }), "not_found"));
});

test("§5/§9: publishing needs weights summing to 100 and linked recipients, and freezes a rubric version", async () => {
  await as(db, lecA, () =>
    rejects(rpc(db, "lecturer_save_assignment", { p_assignment_id: assignmentA, p_payload: { title: "ספר חקר", weights: { ...KU, knowledge: 35 }, audience: "recipients", recipient_ids: [s1.id], publish: true } }), "weights_must_sum_to_100"),
  );
  await as(db, lecA, () =>
    rejects(rpc(db, "lecturer_save_assignment", { p_assignment_id: assignmentA, p_payload: { title: "ספר חקר", weights: KU, audience: "recipients", recipient_ids: [s3.id], publish: true } }), "recipient_not_linked"),
  );
  await as(db, lecA, () =>
    rejects(rpc(db, "lecturer_save_assignment", { p_assignment_id: assignmentA, p_payload: { title: "ספר חקר", weights: KU, question_count: 9 } }), "invalid_question_count"),
  );
  const pub = await as(db, lecA, () =>
    rpc<{ status: string; rubric_version: number }>(db, "lecturer_save_assignment", {
      p_assignment_id: assignmentA,
      p_payload: {
        title: "ספר חקר",
        language: "he",
        preset_key: "knowledge_understanding",
        weights: KU,
        customized: false,
        audience: "recipients",
        recipient_ids: [s1.id],
        question_count: 5,
        mandatory_questions: ["  הסבירי את שאלת המחקר.  "],
        excluded_topics: ["ביבליוגרפיה"],
        publish: true,
      },
    }),
  );
  assert.deepEqual(pub, { assignment_id: assignmentA, status: "published", rubric_version: 1, warnings: [] });
  const [v] = await rows<{ weights: typeof KU; snapshot: { criteria: unknown[] } }>("select weights, snapshot from public.assignment_rubric_versions where assignment_id = $1", [assignmentA]);
  assert.deepEqual(v.weights, KU);
  assert.equal(v.snapshot.criteria.length, 6);
  const [a] = await rows<{ settings: { interview: { mandatory_questions: string[] } } }>("select settings from public.assignments where id = $1", [assignmentA]);
  assert.deepEqual(a.settings.interview.mandatory_questions, ["הסבירי את שאלת המחקר."]);
  // A rubric change after publication is a new version; the old one is immutable.
  const v2 = await as(db, lecA, () =>
    rpc<{ rubric_version: number }>(db, "lecturer_save_assignment", {
      p_assignment_id: assignmentA,
      p_payload: { title: "ספר חקר", weights: { ...KU, knowledge: 25, understanding: 45 }, audience: "recipients", recipient_ids: [s1.id] },
    }),
  );
  assert.equal(v2.rubric_version, 2);
  await rejects(db.query("update public.assignment_rubric_versions set weights = $2 where assignment_id = $1 and version = 1", [assignmentA, JSON.stringify(KU)]), "rubric_version_is_immutable");
});

test("§18: published state, ownership and rubric pointers cannot be forged with direct writes", async () => {
  const draft = await as(db, lecA, () => rpc<{ assignment_id: string }>(db, "lecturer_save_assignment", { p_assignment_id: null, p_payload: { title: "טיוטה", weights: { ...KU, knowledge: 99 } } }));
  await as(db, lecA, () => rejects(db.query("update public.assignments set status = 'published' where id = $1", [draft.assignment_id]), /publish_through_rpc|publish_requires/));
  await as(db, lecA, () => rejects(db.query("update public.assignments set owner_id = $2 where id = $1", [assignmentA, lecB.id]), "assignment_fields_rpc_only"));
  await as(db, lecA, () => rejects(db.query("insert into public.assignment_rubric_versions (assignment_id, version, weights, snapshot) values ($1, 9, $2, '{\"schema\":\"pedagogy-rubric/v1\"}')", [draft.assignment_id, JSON.stringify(KU)]), /row-level security|permission denied/));
  await as(db, lecB, () =>
    rejects(rpc(db, "lecturer_save_assignment", { p_assignment_id: assignmentA, p_payload: { title: "חטיפה", weights: KU } }), "forbidden"),
  );
});

test("§15/§18: students see exactly the assignments addressed to them through an active link", async () => {
  const s1Sees = await as(db, s1, () => rows("select id from public.assignments where id = $1", [assignmentA]));
  assert.equal(s1Sees.length, 1);
  for (const u of [s2, s3, guest]) {
    const seen = await as(db, u, () => rows("select id from public.assignments where id = $1", [assignmentA]));
    assert.equal(seen.length, 0, `${u.email} must not see it`);
  }
  // All-linked audience: lecturer B's assignment for every student linked to B.
  const b = await as(db, lecB, () => rpc<{ assignment_id: string }>(db, "lecturer_save_assignment", { p_assignment_id: null, p_payload: { title: "עבודת עמ״ר", preset_key: "higher_order", weights: { knowledge: 10, understanding: 25, process: 10, critical_thinking: 40, reflection: 15, presentation: 0 }, audience: "all_linked", publish: true } }));
  assignmentB = b.assignment_id;
  assert.equal((await as(db, s1, () => rows("select id from public.assignments where id = $1", [assignmentB]))).length, 1);
  assert.equal((await as(db, s2, () => rows("select id from public.assignments where id = $1", [assignmentB]))).length, 0, "s2 is linked to A only");
  // Criteria are visible to the student who received the assignment.
  assert.equal((await as(db, s1, () => rows("select version from public.assignment_rubric_versions where assignment_id = $1", [assignmentA]))).length, 2);
  assert.equal((await as(db, s3, () => rows("select version from public.assignment_rubric_versions where assignment_id = $1", [assignmentA]))).length, 0);
});

async function submitAndInterview(student: TestUser, assignmentId: string): Promise<{ submissionId: string; interviewId: string }> {
  const sub = await as(db, student, () =>
    rows<{ id: string }>("insert into public.submissions (assignment_id, student_id, status, file_path) values ($1, $2, 'uploaded', 'x') returning id", [assignmentId, student.id]),
  );
  const submissionId = sub[0].id;
  // The pipeline (service role) prepares, interviews and grades.
  await db.query("update public.submissions set status = 'report_ready' where id = $1", [submissionId]);
  const [i] = await rows<{ id: string }>(
    "insert into public.interviews (submission_id, assignment_id, student_id, status, completed_at) values ($1, $2, $3, 'completed', now()) returning id",
    [submissionId, assignmentId, student.id],
  );
  await db.query(
    `insert into public.reports (submission_id, interview_id, student_id, assignment_id, overall_level, summary, rubric_result, status)
     values ($1, $2, $3, $4, 'medium_high', 'סיכום', $5::jsonb, 'ready')`,
    [submissionId, i.id, student.id, assignmentId, JSON.stringify({ overall_score: 80, pedagogy: { engineVersion: "pedagogy-engine/v1", overall: { score: 80, status: "complete", assessedWeight: 100 } } })],
  );
  return { submissionId, interviewId: i.id };
}

test("§12/§18: lecturer A never sees lecturer B's work, even for a shared student", async () => {
  const a = await submitAndInterview(s1, assignmentA);
  const b = await submitAndInterview(s1, assignmentB);
  for (const [lect, own, foreign] of [
    [lecA, a, b],
    [lecB, b, a],
  ] as const) {
    const sub = await as(db, lect, () => rows("select id from public.submissions where id = any($1::uuid[])", [[own.submissionId, foreign.submissionId]]));
    assert.deepEqual(sub.map((r) => (r as { id: string }).id), [own.submissionId]);
    const intv = await as(db, lect, () => rows("select id from public.interviews where id = any($1::uuid[])", [[own.interviewId, foreign.interviewId]]));
    assert.equal(intv.length, 1);
    const rep = await as(db, lect, () => rows("select id from public.reports where interview_id = any($1::uuid[])", [[own.interviewId, foreign.interviewId]]));
    assert.equal(rep.length, 1);
    const asg = await as(db, lect, () => rows("select id from public.assignments where id = any($1::uuid[])", [[assignmentA, assignmentB]]));
    assert.equal(asg.length, 1);
  }
  // Another student never sees s1's work.
  assert.equal((await as(db, s2, () => rows("select id from public.submissions where student_id = $1", [s1.id]))).length, 0);
  assert.equal((await as(db, s2, () => rows("select id from public.reports where student_id = $1", [s1.id]))).length, 0);
});

test("§14/§19: results reach the student only after the lecturer approves; adjustments need a reason", async () => {
  const [{ id: interviewId }] = await rows<{ id: string }>("select id from public.interviews where assignment_id = $1 and student_id = $2", [assignmentA, s1.id]);
  assert.equal((await as(db, s1, () => rows("select id from public.reports where interview_id = $1", [interviewId]))).length, 0, "hidden until approved");
  await as(db, lecB, () => rejects(rpc(db, "lecturer_review_assessment", { p_interview_id: interviewId, p_decision: "approved" }), "forbidden"));
  await as(db, lecA, () => rejects(rpc(db, "lecturer_review_assessment", { p_interview_id: interviewId, p_decision: "adjusted", p_final_score: 85 }), "reason_required"));
  const adj = await as(db, lecA, () =>
    rpc<{ final_score: number; proposed_score: number }>(db, "lecturer_review_assessment", { p_interview_id: interviewId, p_decision: "adjusted", p_final_score: 85, p_reason: "התשובה על פרק 3 מבוססת יותר ממה שהוערך" }),
  );
  assert.equal(Number(adj.proposed_score), 80);
  assert.equal(Number(adj.final_score), 85);
  assert.equal((await as(db, s1, () => rows("select id from public.reports where interview_id = $1", [interviewId]))).length, 1);
  const [rv] = await as(db, s1, () => rows<{ final_score: string }>("select final_score from public.assessment_reviews where interview_id = $1", [interviewId]));
  assert.equal(Number(rv.final_score), 85);
  const hist = await rows("select decision from public.assessment_review_history where interview_id = $1", [interviewId]);
  assert.equal(hist.length, 1);
  const audit = await rows<{ action: string }>("select action from public.audit_log where target_id = $1", [interviewId]);
  assert.deepEqual(audit.map((x) => x.action), ["grade.change"]);
});

test("a partial assessment cannot be approved as is", async () => {
  const { interviewId } = await submitAndInterview(s1, (await as(db, lecA, () => rpc<{ assignment_id: string }>(db, "lecturer_save_assignment", { p_assignment_id: null, p_payload: { title: "שנייה", weights: KU, audience: "recipients", recipient_ids: [s1.id], publish: true } }))).assignment_id);
  await db.query("update public.reports set rubric_result = jsonb_set(rubric_result, '{pedagogy,overall,status}', '\"partial\"') where interview_id = $1", [interviewId]);
  await as(db, lecA, () => rejects(rpc(db, "lecturer_review_assessment", { p_interview_id: interviewId, p_decision: "approved" }), "partial_assessment_needs_adjustment"));
});

test("§12: ending a link stops new work but keeps the history", async () => {
  const [link] = await rows<{ id: string }>("select id from public.lecturer_students where lecturer_id = $1 and student_id = $2 and status = 'active'", [lecA.id, s1.id]);
  await as(db, admin, () => rpc(db, "admin_unlink", { p_link_id: link.id, p_reason: "סיום הקורס" }), AAL2);
  const fresh = await as(db, lecA, () =>
    rpc<{ assignment_id: string }>(db, "lecturer_save_assignment", { p_assignment_id: null, p_payload: { title: "חדשה", weights: KU, audience: "all_linked", publish: true } }),
  );
  assert.equal((await as(db, s1, () => rows("select id from public.assignments where id = $1", [fresh.assignment_id]))).length, 0, "no new work after unlink");
  assert.equal((await as(db, s1, () => rows("select id from public.assignments where id = $1", [assignmentA]))).length, 1, "the submitted assignment stays visible");
  await as(db, s1, () =>
    rejects(db.query("insert into public.submissions (assignment_id, student_id, status) values ($1, $2, 'uploaded')", [fresh.assignment_id, s1.id]), "row-level security"),
  );
  await as(db, lecA, () => rejects(rpc(db, "lecturer_save_assignment", { p_assignment_id: null, p_payload: { title: "x", weights: KU, audience: "recipients", recipient_ids: [s1.id], publish: true } }), "recipient_not_linked"));
  // The lecturer keeps the record of work submitted to them (policy: docs/platform/SECURITY.md).
  assert.equal((await as(db, lecA, () => rows("select id from public.submissions where assignment_id = $1 and student_id = $2", [assignmentA, s1.id]))).length, 1);
  const audit = await rows<{ action: string }>("select action from public.audit_log where target_id = $1", [link.id]);
  assert.deepEqual(audit.map((x) => x.action), ["link.create", "link.end"]);
});

test("§18: a suspended account can no longer act, and the suspension is audited", async () => {
  await as(db, admin, () => rejects(rpc(db, "admin_set_account_status", { p_user_id: s2.id, p_status: "suspended" }), "reason_required"), AAL2);
  await as(db, admin, () => rpc(db, "admin_set_account_status", { p_user_id: s2.id, p_status: "suspended", p_reason: "בדיקת אבטחה" }), AAL2);
  const [u] = await rows<{ banned_until: string | null }>("select banned_until::text from auth.users where id = $1", [s2.id]);
  assert.equal(u.banned_until, "infinity");
  const a2 = await as(db, lecA, () =>
    rpc<{ assignment_id: string }>(db, "lecturer_save_assignment", { p_assignment_id: null, p_payload: { title: "לכולם", weights: KU, audience: "all_linked", publish: true } }),
  );
  await as(db, s2, () => rejects(db.query("insert into public.submissions (assignment_id, student_id, status) values ($1, $2, 'uploaded')", [a2.assignment_id, s2.id]), "row-level security"));
  const open = await as(db, lecB, () => rpc<{ token: string }>(db, "lecturer_create_invitation", { p_days: 3, p_max_uses: 10 }));
  const refused = await as(db, s2, () => rpc<{ ok: boolean; reason: string }>(db, "accept_invitation", { p_token: open.token }));
  assert.deepEqual(refused, { ok: false, reason: "not_a_student_account" }, "a suspended account cannot join a lecturer");
  await as(db, admin, () => rpc(db, "admin_set_account_status", { p_user_id: s2.id, p_status: "active" }), AAL2);
  const ok = await as(db, s2, () => rows<{ id: string }>("insert into public.submissions (assignment_id, student_id, status) values ($1, $2, 'uploaded') returning id", [a2.assignment_id, s2.id]));
  assert.equal(ok.length, 1);
  const actions = (await rows<{ action: string }>("select action from public.audit_log where target_id = $1 order by id", [s2.id])).map((x) => x.action);
  assert.deepEqual(actions, ["user.suspend", "user.reactivate"]);
});

test("§13.8: the audit log is append-only and unreadable without the console", async () => {
  await rejects(db.query("update public.audit_log set action = 'x'"), "audit_log_is_append_only");
  await rejects(db.query("delete from public.audit_log"), "audit_log_is_append_only");
  await rejects(db.query("truncate public.audit_log"), "audit_log_is_append_only");
  await as(db, lecA, () => rejects(db.query("select * from public.audit_log"), "permission denied"));
  const log = await as(db, admin, () => rpc<Array<{ action: string }>>(db, "admin_audit_log", { p_action: "link." }), AAL2);
  assert.ok(log.length >= 3);
});

test("§13.6: sensitive content is read only with a stated reason, and the read is logged", async () => {
  const [{ id: interviewId }] = await rows<{ id: string }>("select id from public.interviews where assignment_id = $1 and student_id = $2", [assignmentA, s1.id]);
  await db.query("insert into public.interview_messages (interview_id, speaker, message_type, content) values ($1, 'student', 'answer', 'תשובה')", [interviewId]);
  await as(db, admin, () => rejects(rpc(db, "admin_read_interview_transcript", { p_interview_id: interviewId, p_reason: "צריך" }), "reason_required"), AAL2);
  const t = await as(db, admin, () => rpc<unknown[]>(db, "admin_read_interview_transcript", { p_interview_id: interviewId, p_reason: "ערעור של התלמידה על הציון" }), AAL2);
  assert.equal(t.length, 1);
  const [e] = await rows<{ action: string; details: { reason: string } }>("select action, details from public.audit_log where action = 'sensitive.read'");
  assert.equal(e.details.reason, "ערעור של התלמידה על הציון");
  await as(db, lecB, () => rejects(rpc(db, "admin_read_interview_transcript", { p_interview_id: interviewId, p_reason: "ערעור של התלמידה על הציון" }), "forbidden"), AAL2);
});

test("§13.7: settings are validated, versioned and do not touch published rubrics", async () => {
  const pub = await as(db, null, () => rpc<Record<string, unknown>>(db, "get_public_settings"));
  assert.ok(pub.pedagogy_presets && pub.interview_engine);
  assert.equal(pub.budget, undefined, "private settings stay private");
  const all = await as(db, admin, () => rpc<Record<string, { version: number; value: Record<string, unknown> }>>(db, "admin_get_settings"), AAL2);
  const presets = all.pedagogy_presets.value as Record<string, { weights: typeof KU }>;
  const bad = { ...presets, knowledge_understanding: { weights: { ...KU, knowledge: 90 } } };
  await as(db, admin, () => rejects(rpc(db, "admin_update_setting", { p_key: "pedagogy_presets", p_value: JSON.stringify(bad), p_expected_version: 1 }), "preset_weights_must_sum_to_100"), AAL2);
  const good = { ...presets, knowledge_understanding: { weights: { ...KU, knowledge: 25, understanding: 45 } } };
  const r = await as(db, admin, () => rpc<{ version: number }>(db, "admin_update_setting", { p_key: "pedagogy_presets", p_value: JSON.stringify(good), p_expected_version: 1 }), AAL2);
  assert.equal(r.version, 2);
  await as(db, admin, () => rejects(rpc(db, "admin_update_setting", { p_key: "pedagogy_presets", p_value: JSON.stringify(good), p_expected_version: 1 }), "stale_version"), AAL2);
  const [v1] = await rows<{ weights: typeof KU }>("select weights from public.assignment_rubric_versions where assignment_id = $1 and version = 1", [assignmentA]);
  assert.deepEqual(v1.weights, KU, "published versions are untouched");
});

test("Super Admin pages: user list, detail and quality overview return data without content", async () => {
  const list = await as(db, admin, () => rpc<{ total: number; rows: Array<{ id: string; role: string }> }>(db, "admin_list_users", { p_role: "lecturer" }), AAL2);
  assert.equal(list.total, 2);
  const detail = await as(db, admin, () => rpc<{ as_student: { links: unknown[]; work: unknown[] } }>(db, "admin_user_detail", { p_user_id: s1.id }), AAL2);
  assert.equal(detail.as_student.links.length, 2);
  assert.ok(detail.as_student.work.length >= 2);
  const q = await as(db, admin, () => rpc<{ plans: number }>(db, "admin_quality_overview", { p_days: 30 }), AAL2);
  assert.equal(typeof q.plans, "number");
  const asg = await as(db, admin, () => rpc<{ total: number }>(db, "admin_list_assignments", {}), AAL2);
  assert.ok(asg.total >= 4);
});

test("legacy enrolment no longer enrols arbitrary students or reveals which accounts exist", async () => {
  // A legacy course of lecturer B (created through the old RPC).
  const courseId = await as(db, lecB, () => rpc<string>(db, "lecturer_create_course", { p_name: "קורס ותיק", p_code: "OLD1" }));
  const r = await as(db, lecB, () => rpc<{ added: string[]; missing: string[] }>(db, "lecturer_add_course_members", { p_course_id: courseId, p_emails: [s1.email, s3.email, "nobody@example.test"] }));
  assert.deepEqual(r.added, [s1.email.toLowerCase()], "linked student enrolled");
  assert.deepEqual(r.missing.sort(), [s3.email.toLowerCase(), "nobody@example.test"].sort(), "unlinked and unknown are indistinguishable");
});

test("§15: students see their lecturers and the workspace course of their assignments, nothing more", async () => {
  const mine = await as(db, s1, () => rpc<Array<{ lecturer_name: string; status: string }>>(db, "student_my_lecturers"));
  assert.deepEqual(mine.map((x) => x.lecturer_name).sort(), ["ד״ר אביטל", "ד״ר ברק"]);
  const [{ course_id: courseId }] = await rows<{ course_id: string }>("select course_id from public.assignments where id = $1", [assignmentA]);
  const seen = await as(db, s1, () => rows<{ name: string; lecturer_name: string }>("select name, lecturer_name from public.courses where id = $1", [courseId]));
  assert.equal(seen.length, 1, "the student who received the assignment sees its course");
  assert.equal(seen[0].lecturer_name, "ד״ר אביטל");
  assert.match(seen[0].name, /ד״ר אביטל/);
  assert.equal((await as(db, s3, () => rows("select id from public.courses where id = $1", [courseId]))).length, 0, "others do not");
  assert.equal((await as(db, s3, () => rpc<unknown[]>(db, "student_my_lecturers"))).length, 0);
});
