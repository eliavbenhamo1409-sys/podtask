/**
 * Scope checks: who owns what.
 *
 * Every action names its scope check. These are the only ways an action
 * may reach a row that belongs to a person:
 *
 *   a student    her own student row, sessions, responses and project
 *   a teacher    a class she teaches; a student who is an ACTIVE member of
 *                one of her ACTIVE classes, in the same school; that
 *                student's sessions and responses
 *
 * A row that exists but belongs to someone else is answered exactly like a
 * row that does not exist (`not_found`), so that ids cannot be probed.
 * Teachers of other classes, teachers of other schools and former teachers
 * of a removed student all fall out of `teacherStudent`.
 */
import { EuError, forbidden, invalid, notFound } from "../store.ts";
import type { EuActor, EuClassRow, EuResponseRow, EuSessionRow, EuStudentRow } from "../tables.ts";
import type { ActionContext } from "./registry.ts";

/** The signed-in caller of a non-public action. */
export function actorOf(ctx: ActionContext): EuActor {
  if (!ctx.actor) throw new EuError("not_signed_in", 401);
  return ctx.actor;
}

/**
 * For an action that reaches only rows keyed by the caller's own id (it
 * must use `actorOf(ctx).userId` and nothing from the input to find them),
 * or that is open to its whole role (the content library). Naming it is the
 * declaration that no other check is needed.
 */
export async function ownRowsOnly(_ctx: ActionContext): Promise<null> {
  return null;
}

/** The caller's student row. A caller who has not onboarded has none. */
export async function ownStudent(ctx: ActionContext): Promise<EuStudentRow> {
  const student = await ctx.store.get("eu_students", actorOf(ctx).userId);
  if (!student) throw invalid("not_onboarded");
  return student;
}

export async function ownSession(ctx: ActionContext, sessionId: string): Promise<EuSessionRow> {
  const session = await ctx.store.get("eu_sessions", sessionId);
  if (!session || session.student_id !== actorOf(ctx).userId) throw notFound("session_not_found");
  return session;
}

export async function ownResponse(ctx: ActionContext, responseId: string): Promise<{ response: EuResponseRow; session: EuSessionRow }> {
  const response = await ctx.store.get("eu_responses", responseId);
  if (!response || response.student_id !== actorOf(ctx).userId) throw notFound("response_not_found");
  const session = await ctx.store.get("eu_sessions", response.session_id);
  if (!session || session.student_id !== response.student_id) throw notFound("response_not_found");
  return { response, session };
}

/** A class the caller teaches. */
export async function teacherClass(ctx: ActionContext, classId: string): Promise<EuClassRow> {
  const found = await ctx.store.get("eu_classes", classId);
  if (!found || found.teacher_id !== actorOf(ctx).userId) throw notFound("class_not_found");
  return found;
}

/** The active classes the caller teaches. */
export async function teacherClasses(ctx: ActionContext): Promise<EuClassRow[]> {
  return await ctx.store.find("eu_classes", { where: { teacher_id: actorOf(ctx).userId, status: "active" }, orderBy: "created_at" });
}

/**
 * A student the caller teaches now: an active member of one of the caller's
 * active classes, and of the same school as that class.
 */
export async function teacherStudent(ctx: ActionContext, studentId: string): Promise<{ student: EuStudentRow; classes: EuClassRow[] }> {
  const mine = await teacherClasses(ctx);
  if (mine.length === 0) throw notFound("student_not_found");
  const memberships = await ctx.store.find("eu_class_members", { where: { student_id: studentId, status: "active" } });
  const student = await ctx.store.get("eu_students", studentId);
  if (!student) throw notFound("student_not_found");
  const classes = mine.filter((c) => memberships.some((m) => m.class_id === c.id) && c.institution_id === student.institution_id);
  if (classes.length === 0) throw notFound("student_not_found");
  return { student, classes };
}

export async function teacherSession(ctx: ActionContext, sessionId: string): Promise<{ session: EuSessionRow; student: EuStudentRow; classes: EuClassRow[] }> {
  const session = await ctx.store.get("eu_sessions", sessionId);
  if (!session) throw notFound("session_not_found");
  try {
    const { student, classes } = await teacherStudent(ctx, session.student_id);
    return { session, student, classes };
  } catch (error) {
    if (error instanceof EuError && error.status === 404) throw notFound("session_not_found");
    throw error;
  }
}

export async function teacherResponse(
  ctx: ActionContext,
  responseId: string,
): Promise<{ response: EuResponseRow; session: EuSessionRow; student: EuStudentRow; classes: EuClassRow[] }> {
  const response = await ctx.store.get("eu_responses", responseId);
  if (!response) throw notFound("response_not_found");
  try {
    const { session, student, classes } = await teacherSession(ctx, response.session_id);
    if (session.student_id !== response.student_id) throw notFound("response_not_found");
    return { response, session, student, classes };
  } catch (error) {
    if (error instanceof EuError && error.status === 404) throw notFound("response_not_found");
    throw error;
  }
}

/** A teacher needs a school before she can open a class: classes are what tie students to a school. */
export function teacherSchool(ctx: ActionContext): string {
  const actor = actorOf(ctx);
  if (!actor.institutionId) throw forbidden("teacher_has_no_school");
  return actor.institutionId;
}
