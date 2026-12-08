/**
 * A teacher's classes and students: her home screen, a class, her students'
 * activity, one student and one session; and the changes she makes: a
 * class's name and status, a student's place in a class, a student's
 * accommodations, and the school's own assessment of a session.
 *
 * Scope (`api/scope.ts`): every list is built from `teacherRoster`, the one
 * rule for "the students she teaches now". A class of hers stays hers in
 * any status (she may rename or restore it), but an archived class teaches
 * nobody: its screen names no student, and nothing can be done to a student
 * through it.
 *
 * What the screens carry: counts, levels, results and statuses, as the
 * student's own screens show them. Never her project (whatever its analysis
 * said), her feedback, her transcripts or anything she typed: a transcript
 * or a recording is in `teacher.response_view`, which logs the access first.
 *
 * The audit log gets a row for every change to a class, every removal,
 * every accommodation and every school assessment: who, what and to which
 * row, never a value (no class name, no extra time, no score). A call that
 * changes nothing leaves no row.
 */
import { audit } from "../api/audit.ts";
import { defineAction, type RegisteredAction } from "../api/registry.ts";
import { actorOf, teacherClass, teacherClassStudents, teacherRoster, teacherSession, teacherStudent } from "../api/scope.ts";
import type { TeacherActivityView, TeacherClassView, TeacherHomeView, TeacherSessionRow, TeacherSessionView, TeacherStudentView } from "../api/types.ts";
import * as v from "../api/validate.ts";
import { modePolicy } from "../modes.ts";
import { loadReviewQueue } from "../review/queue.ts";
import { extraTimePercent, sessionEnded } from "../sessions/rules.ts";
import { settleSession, settleSessions } from "../sessions/view.ts";
import { conflict, invalid, notFound } from "../store.ts";
import type { EuClassRow, EuSessionRow, EuStudentRow } from "../tables.ts";
import { answeredSessions, goalView, inHistory, loadSessionResults, sessionPart, sessionSummary, skillsView } from "../views/shared.ts";
import { classSnapshot, loadStudentActivity, schoolAssessmentView, studentRows } from "../views/teacher.ts";
import { classIdInput, className, stillActive } from "./teacher.ts";

const CLASS_STATUSES = ["active", "archived"] as const;
const ACTIVITY_KINDS = ["practice", "simulation"] as const;

/** Product decisions: how long a teacher's lists are. */
export const TEACHER_LIST_LIMITS = {
  /** Rows of the activity list, newest first. */
  activityRows: 60,
  /** The latest sessions of each kind the activity list looks through (sessions with no answer submitted are left out). */
  activityWindow: 120,
  /** Sessions in one student's history. */
  studentHistory: 100,
} as const;

/**
 * Product decision, not a Ministry rule: the extra time a teacher records is
 * a whole percentage from 1 to 100. The usual accommodation is 25%, approved
 * by the school's committee; more needs the exceptions committee
 * (docs/english-unit/RESEARCH-2026-12-07.md, 1c). The bound only refuses a
 * typing mistake.
 */
export const ACCOMMODATION_RULES = { extraTimeMin: 1, extraTimeMax: 100 } as const;

/** What a school assessment may hold. The migration's check constraints say the same, so both stores refuse the same rows. */
export const SCHOOL_ASSESSMENT_RULES = { titleMaxChars: 120, commentMaxChars: 1000, maxScoreMin: 1, maxScoreMax: 1000 } as const;

function sessionIdInput(raw: unknown): { session_id: string } {
  return { session_id: v.uuid(v.object(raw).session_id, "session_id") };
}

function studentIdInput(raw: unknown): { student_id: string } {
  return { student_id: v.uuid(v.object(raw).student_id, "student_id") };
}

/** Newest first; the same time: the larger id first, so that the order never depends on the store. */
function newestFirst(a: EuSessionRow, b: EuSessionRow): number {
  const x = Date.parse(a.created_at);
  const y = Date.parse(b.created_at);
  if (x !== y) return y - x;
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
}

export const TEACHER_CLASS_ACTIONS: RegisteredAction[] = [
  defineAction("teacher.home", {
    input: v.nothing,
    scope: (ctx) => teacherRoster(ctx),
    handler: async (ctx, _input, roster): Promise<TeacherHomeView> => {
      const { store } = ctx;
      const actor = actorOf(ctx);
      // Every class of hers, archived ones too (she may restore one), found by her own id. Only the roster's students are counted.
      const classes = await store.find("eu_classes", { where: { teacher_id: actor.userId }, orderBy: "created_at" });
      // The review queue's own loader, so that these numbers and the queue never disagree.
      const queue = await loadReviewQueue(store, [...roster.students.keys()], store.now());
      const students = new Map<string, number>();
      const waiting = new Map<string, number>();
      for (const entry of roster.students.values()) students.set(entry.class.id, (students.get(entry.class.id) ?? 0) + 1);
      for (const item of queue) {
        const klass = roster.students.get(item.response.student_id)?.class.id;
        if (klass) waiting.set(klass, (waiting.get(klass) ?? 0) + 1);
      }
      return {
        teacher: { name: actor.displayName, has_school: actor.institutionId !== null },
        classes: classes.map((klass) => ({
          id: klass.id,
          name: klass.name,
          unit_level: klass.unit_level,
          grade: klass.grade,
          status: klass.status,
          students: students.get(klass.id) ?? 0,
          awaiting_review: waiting.get(klass.id) ?? 0,
        })),
        awaiting_review: queue.length,
      };
    },
  }),

  defineAction("teacher.class_update", {
    input: (raw) => {
      const o = v.object(raw);
      return {
        class_id: v.uuid(o.class_id, "class_id"),
        ...(o.name === undefined ? {} : { name: className(o.name) }),
        ...(o.status === undefined ? {} : { status: v.oneOf(o.status, "status", CLASS_STATUSES) }),
      };
    },
    // Her class in any status: an archived class can be renamed and restored.
    scope: (ctx, input) => teacherClass(ctx, input.class_id),
    handler: async (ctx, input, klass) => {
      const { store } = ctx;
      const patch: Partial<EuClassRow> = {};
      const fields: string[] = [];
      if (input.name !== undefined && input.name !== klass.name) {
        patch.name = input.name;
        fields.push("name");
      }
      if (input.status !== undefined && input.status !== klass.status) {
        patch.status = input.status;
        fields.push("status");
        // Archiving retires the join code: a code that was out in the world does not come back with the
        // class. A restored class has no code (`has_join_code`) until she makes a new one.
        if (input.status === "archived") patch.join_code_hash = null;
      }
      if (fields.length === 0) return { ok: true as const };
      const updated = await store.update("eu_classes", klass.id, { ...patch, updated_at: store.now() }, { name: klass.name, status: klass.status });
      if (!updated) throw conflict("class_changed");
      await audit(ctx, {
        action: "class.update",
        role: "teacher",
        target: "eu_class",
        id: klass.id,
        details: { fields, ...(patch.status ? { status: { from: klass.status, to: patch.status } } : {}) },
      });
      return { ok: true as const };
    },
  }),

  defineAction("teacher.class_view", {
    input: classIdInput,
    scope: (ctx, input) => teacherClass(ctx, input.class_id),
    handler: async (ctx, _input, klass): Promise<TeacherClassView> => {
      const { store } = ctx;
      // An archived class teaches nobody: its screen names no student.
      const entries = klass.status === "active" ? [...(await teacherRoster(ctx)).students.values()].filter((entry) => entry.class.id === klass.id) : [];
      const ids = entries.map((entry) => entry.student.user_id);
      const activity = await loadStudentActivity(store, ids, store.now());
      const students = studentRows(entries, activity);
      return {
        class: { id: klass.id, name: klass.name, unit_level: klass.unit_level, grade: klass.grade, status: klass.status, has_join_code: klass.join_code_hash !== null },
        students,
        students_with_practice: students.filter((row) => row.sessions > 0).length,
        awaiting_review: activity.queue.length,
        ...classSnapshot(ids, activity.profiles),
      };
    },
  }),

  defineAction("teacher.member_remove", {
    input: (raw) => {
      const o = v.object(raw);
      return { class_id: v.uuid(o.class_id, "class_id"), student_id: v.uuid(o.student_id, "student_id") };
    },
    scope: async (ctx, input) => {
      const klass = stillActive(await teacherClass(ctx, input.class_id));
      const [student] = await teacherClassStudents(ctx, klass, [input.student_id]);
      return { klass, student };
    },
    handler: async (ctx, _input, { klass, student }) => {
      const { store } = ctx;
      // Her data stays hers: only her place in the class ends. She can join again with the class's code.
      const memberships = await store.find("eu_class_members", { where: { class_id: klass.id, student_id: student.user_id, status: "active" } });
      let removed = false;
      for (const membership of memberships) {
        if (await store.update("eu_class_members", membership.id, { status: "removed", removed_at: store.now() }, { status: "active" })) removed = true;
      }
      if (removed) await audit(ctx, { action: "class.member_remove", role: "teacher", target: "eu_class", id: klass.id, details: { student_id: student.user_id, by: "teacher" } });
      return { ok: true as const };
    },
  }),

  defineAction("teacher.accommodation_set", {
    input: (raw) => {
      const o = v.object(raw);
      // Named in every call: a call that leaves it out must never take a student's extra time away.
      if (o.extra_time_percent === undefined) throw invalid("extra_time_percent_missing");
      const extra = v.nullable(o.extra_time_percent, (x) =>
        v.integer(x, "extra_time_percent", { min: ACCOMMODATION_RULES.extraTimeMin, max: ACCOMMODATION_RULES.extraTimeMax }),
      );
      const questionText = v.optional(o.question_text, (x) => v.boolean(x, "question_text"));
      const clipCaptions = v.optional(o.clip_captions, (x) => v.boolean(x, "clip_captions"));
      return {
        student_id: v.uuid(o.student_id, "student_id"),
        extra_time_percent: extra,
        ...(questionText === undefined ? {} : { question_text: questionText }),
        ...(clipCaptions === undefined ? {} : { clip_captions: clipCaptions }),
      };
    },
    scope: (ctx, input) => teacherStudent(ctx, input.student_id),
    handler: async (ctx, input, { student }) => {
      const { store } = ctx;
      const extraBefore = extraTimePercent(student);
      const textBefore = student.accommodations.question_text === true;
      const textAfter = input.question_text ?? textBefore;
      // Left out of a call, a yes/no accommodation stays as it is.
      const captionsBefore = student.accommodations.clip_captions === true;
      const captionsAfter = input.clip_captions ?? captionsBefore;
      const fields: string[] = [];
      if (input.extra_time_percent !== extraBefore) fields.push("extra_time_percent");
      if (textAfter !== textBefore) fields.push("question_text");
      if (captionsAfter !== captionsBefore) fields.push("clip_captions");
      if (fields.length === 0) return { ok: true as const };
      const next: EuStudentRow["accommodations"] = { ...student.accommodations };
      if (input.extra_time_percent === null) delete next.extra_time_percent;
      else next.extra_time_percent = input.extra_time_percent;
      if (textAfter) next.question_text = true;
      else delete next.question_text;
      if (captionsAfter) next.clip_captions = true;
      else delete next.clip_captions;
      // From her next session on: a session keeps the time limit it was given when it started.
      const updated = await store.update("eu_students", student.user_id, { accommodations: next, updated_at: store.now() }, { accommodations: student.accommodations });
      if (!updated) throw conflict("student_changed");
      // Which accommodations changed, never their values: the log outlives her data.
      await audit(ctx, { action: "accommodation.set", role: "teacher", target: "eu_student", id: student.user_id, details: { fields } });
      return { ok: true as const };
    },
  }),

  defineAction("teacher.activity_view", {
    input: (raw) => {
      const o = v.object(raw);
      const classId = v.optional(o.class_id, (x) => v.uuid(x, "class_id"));
      const kind = v.optional(o.kind, (x) => v.oneOf(x, "kind", ACTIVITY_KINDS));
      return { ...(classId === undefined ? {} : { class_id: classId }), ...(kind === undefined ? {} : { kind }) };
    },
    scope: async (ctx, input) => ({ klass: input.class_id === undefined ? null : await teacherClass(ctx, input.class_id), roster: await teacherRoster(ctx) }),
    handler: async (ctx, input, { klass, roster }): Promise<TeacherActivityView> => {
      const { store } = ctx;
      const classes = roster.classes.map((c) => ({ id: c.id, name: c.name }));
      // An archived class teaches nobody.
      const entries = [...roster.students.values()].filter((entry) => klass === null || entry.class.id === klass.id);
      if ((klass !== null && klass.status !== "active") || entries.length === 0) return { classes, sessions: [] };

      const students = { column: "student_id", values: entries.map((entry) => entry.student.user_id) } as const;
      // An intro is a first meeting, not practice: it is in no list.
      const kinds: EuSessionRow["kind"][] = input.kind === "simulation" ? ["simulation"] : input.kind === "practice" ? ["part", "focus"] : ["part", "focus", "simulation"];
      const found: EuSessionRow[] = [];
      for (const kind of kinds) {
        found.push(...(await store.find("eu_sessions", { where: { kind }, anyOf: students, orderBy: "created_at", descending: true, limit: TEACHER_LIST_LIMITS.activityWindow })));
      }
      const sessions = await settleSessions(store, found.sort(newestFirst), store.now());
      const responses = sessions.length === 0 ? [] : await store.find("eu_responses", { anyOf: { column: "session_id", values: sessions.map((s) => s.id) }, orderBy: "created_at" });
      const answered = answeredSessions(responses);
      const picked = sessions.filter((session) => inHistory(session, answered)).slice(0, TEACHER_LIST_LIMITS.activityRows);
      const loaded = await loadSessionResults(store, picked, responses);
      const names = await store.displayNames([...new Set(picked.map((session) => session.student_id))]);
      return {
        classes,
        sessions: loaded.map((one): TeacherSessionRow => {
          const entry = roster.students.get(one.session.student_id);
          return {
            ...sessionSummary(one),
            student_id: one.session.student_id,
            student_name: names[one.session.student_id] ?? null,
            class_id: entry ? entry.class.id : null,
            class_name: entry ? entry.class.name : null,
          };
        }),
      };
    },
  }),

  defineAction("teacher.student_view", {
    input: studentIdInput,
    scope: (ctx, input) => teacherStudent(ctx, input.student_id),
    handler: async (ctx, _input, { student, classes }): Promise<TeacherStudentView> => {
      const { store } = ctx;
      // The class she is taught in: the oldest of the teacher's classes she belongs to, as the roster picks it.
      const klass = classes[0];
      const [membership] = await store.find("eu_class_members", { where: { class_id: klass.id, student_id: student.user_id, status: "active" }, orderBy: "joined_at", limit: 1 });
      if (!membership) throw notFound("student_not_found");
      const activity = await loadStudentActivity(store, [student.user_id], store.now());
      const answered = answeredSessions(activity.responses);
      const history = activity.sessions.filter((session) => inHistory(session, answered)).slice(0, TEACHER_LIST_LIMITS.studentHistory);
      const loaded = await loadSessionResults(store, history, activity.responses);
      const profile = activity.profiles.get(student.user_id) ?? null;
      const assessments = await store.find("eu_school_assessments", { where: { student_id: student.user_id }, orderBy: "created_at", descending: true });
      return {
        student: studentRows([{ student, membership }], activity)[0],
        class: { id: klass.id, name: klass.name },
        goal: goalView(profile),
        skills: skillsView(profile),
        sessions: loaded.map(sessionSummary),
        school_assessments: assessments.map(schoolAssessmentView),
      };
    },
  }),

  defineAction("teacher.session_view", {
    input: sessionIdInput,
    scope: (ctx, input) => teacherSession(ctx, input.session_id),
    handler: async (ctx, _input, { session: found, student }): Promise<TeacherSessionView> => {
      const { store } = ctx;
      const session = sessionEnded(found) ? found : await settleSession(store, found, store.now());
      const [loaded] = await loadSessionResults(store, [session]);
      const assessed = modePolicy(session.mode).assessed;
      const names = await store.displayNames([student.user_id]);
      const assessments = await store.find("eu_school_assessments", { where: { session_id: session.id }, orderBy: "created_at" });
      return {
        student: { id: student.user_id, name: names[student.user_id] ?? null },
        session: {
          id: session.id,
          kind: session.kind,
          mode: session.mode,
          unit_level: session.unit_level,
          part: sessionPart(session),
          status: session.status,
          started_at: session.started_at,
          ended_at: session.ended_at,
        },
        // A learning session is never scored: it has no result to show.
        result: assessed ? loaded.result : null,
        responses: loaded.result.responses.map((r) => ({ response_id: r.responseId, response: r.response, status: assessed ? r.status : null })),
        school_assessments: assessments.map(schoolAssessmentView),
        can_assess: assessed && sessionEnded(session),
      };
    },
  }),

  defineAction("teacher.school_assessment_create", {
    input: (raw) => {
      const o = v.object(raw);
      const max = v.number(o.max_score, "max_score", { min: SCHOOL_ASSESSMENT_RULES.maxScoreMin, max: SCHOOL_ASSESSMENT_RULES.maxScoreMax });
      const comment = v.nullable(o.comment, (x) => v.text(x, "comment", { max: SCHOOL_ASSESSMENT_RULES.commentMaxChars }));
      return {
        session_id: v.uuid(o.session_id, "session_id"),
        title: v.text(o.title, "title", { min: 1, max: SCHOOL_ASSESSMENT_RULES.titleMaxChars }),
        score: v.number(o.score, "score", { min: 0, max }),
        max_score: max,
        comment: comment === "" ? null : comment,
      };
    },
    scope: (ctx, input) => teacherSession(ctx, input.session_id),
    handler: async (ctx, input, { session: found, student }) => {
      const { store } = ctx;
      const teacher = actorOf(ctx).userId;
      // A learning session is never scored, not even on the school's own scale.
      if (!modePolicy(found.mode).assessed) throw conflict("learning_is_never_scored");
      const session = sessionEnded(found) ? found : await settleSession(store, found, store.now());
      if (!sessionEnded(session)) throw conflict("session_not_ended");
      // The same assessment twice (a second click) is recorded once.
      const mine = await store.find("eu_school_assessments", { where: { session_id: session.id, teacher_id: teacher } });
      if (mine.some((row) => row.title === input.title && row.score === input.score && row.max_score === input.max_score && row.comment === input.comment)) {
        return { ok: true as const };
      }
      const row = await store.insert("eu_school_assessments", {
        id: store.newId(),
        session_id: session.id,
        student_id: student.user_id,
        teacher_id: teacher,
        title: input.title,
        score: input.score,
        max_score: input.max_score,
        comment: input.comment,
        created_at: store.now(),
      });
      // Which assessment of which session, never its score.
      await audit(ctx, { action: "school_assessment.create", role: "teacher", target: "eu_session", id: session.id, details: { assessment_id: row.id } });
      return { ok: true as const };
    },
  }),
];
