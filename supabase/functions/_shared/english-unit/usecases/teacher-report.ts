/**
 * The report a teacher prints or keeps as a PDF about one student (§20: "a
 * tidy report in Hebrew"), and the list of students she can make one on.
 *
 * The report reads each session exactly as the student and session pages
 * do (`loadSessionResults`), and takes from it only what a printed page
 * may carry: levels, results, the criterion grades of a score in force,
 * deductions and zero conditions, each with where its number comes from.
 * It never reads an evaluation's findings, so a transcript, an evidence
 * quote or an assessor's reasoning cannot reach it, and it holds nothing a
 * teacher or a student typed except a school assessment's title and
 * comment, which the teacher wrote to be read. It makes no number of its
 * own: no average, no trend, no conversion.
 *
 * Like the student page, opening it is not logged: it holds nothing that
 * page does not show, apart from criterion grades, and no recording or
 * transcript. (The answer page, which has both, logs every opening.)
 */
import { defineAction, type RegisteredAction } from "../api/registry.ts";
import { actorOf, teacherRoster, teacherStudent } from "../api/scope.ts";
import type { ReportAnswerView, ReportSessionView, TeacherReportIndexView, TeacherStudentReport } from "../api/types.ts";
import * as v from "../api/validate.ts";
import { modePolicy } from "../modes.ts";
import type { ResponseResult } from "../results.ts";
import { RESPONSE_POINTS } from "../scoring.ts";
import { notFound } from "../store.ts";
import { CRITERION_KEYS } from "../types.ts";
import { answeredSessions, goalView, inHistory, loadSessionResults, sessionPart, skillsView, type LoadedSession } from "../views/shared.ts";
import { loadStudentActivity, schoolAssessmentView, studentRows } from "../views/teacher.ts";
import { TEACHER_LIST_LIMITS } from "./teacher-classes.ts";

/** One answer as the report prints it: a number only with a score in force, and where it comes from. */
function reportAnswer(result: ResponseResult, assessed: boolean): ReportAnswerView {
  const score = result.score;
  // The same rule as the results page: criterion grades only for a score that stands (not a zero, not one that waits).
  const graded = assessed && score !== null && score.status === "scored" && result.display !== null;
  return {
    response: result.response,
    status: assessed ? result.status : null,
    display: assessed ? result.display : null,
    points: assessed && result.display !== null && score ? score.points : null,
    max_points: score ? score.maxPoints : RESPONSE_POINTS,
    source: assessed ? result.source : null,
    reviewed: assessed && result.reviewed,
    returned: assessed && result.returned,
    criteria: graded ? CRITERION_KEYS.map((key) => ({ key, score: score.criteria[key].score, weight: score.criteria[key].weightPercent })) : null,
    deductions: graded ? score.deductions.map((deduction) => ({ rule: deduction.rule, percent: deduction.percent })) : [],
    zero_reasons: assessed && score && score.status === "zero" ? [...score.zeroReasons] : [],
  };
}

/** One session of her history, read as the session page reads it. */
export function reportSession(loaded: LoadedSession): ReportSessionView {
  const { session, result } = loaded;
  const assessed = modePolicy(session.mode).assessed;
  return {
    session_id: session.id,
    at: session.started_at ?? session.created_at,
    kind: session.kind,
    mode: session.mode,
    part: sessionPart(session),
    status: session.status,
    result: assessed
      ? {
          kind: result.kind,
          standing: result.standing,
          total: result.total,
          total_display: result.totalDisplay,
          withheld: result.withheld.filter((code) => code !== "not_a_simulation"),
        }
      : null,
    answers: result.responses.map((answer) => reportAnswer(answer, assessed)),
  };
}

function byName(a: { name: string | null }, b: { name: string | null }): number {
  if (a.name === null || b.name === null) return a.name === b.name ? 0 : a.name === null ? 1 : -1;
  return a.name.localeCompare(b.name, "he");
}

export const TEACHER_REPORT_ACTIONS: RegisteredAction[] = [
  defineAction("teacher.student_report", {
    input: (raw) => ({ student_id: v.uuid(v.object(raw).student_id, "student_id") }),
    scope: (ctx, input) => teacherStudent(ctx, input.student_id),
    handler: async (ctx, _input, { student, classes }): Promise<TeacherStudentReport> => {
      const { store } = ctx;
      // The class she is taught in, as her page names it: the oldest of the teacher's classes she belongs to.
      const klass = classes[0];
      const [membership] = await store.find("eu_class_members", { where: { class_id: klass.id, student_id: student.user_id, status: "active" }, orderBy: "joined_at", limit: 1 });
      if (!membership) throw notFound("student_not_found");
      const now = store.now();
      const activity = await loadStudentActivity(store, [student.user_id], now);
      const answered = answeredSessions(activity.responses);
      const history = activity.sessions.filter((session) => inHistory(session, answered));
      const kept = history.slice(0, TEACHER_LIST_LIMITS.studentHistory);
      const loaded = await loadSessionResults(store, kept, activity.responses);
      const profile = activity.profiles.get(student.user_id) ?? null;
      const assessments = await store.find("eu_school_assessments", { where: { student_id: student.user_id }, orderBy: "created_at", descending: true });
      const row = studentRows([{ student, membership }], activity)[0];
      return {
        produced: { at: now, by: actorOf(ctx).displayName },
        student: { id: student.user_id, name: row.name, unit_level: row.unit_level },
        class: { id: klass.id, name: klass.name },
        goal: goalView(profile),
        skills: skillsView(profile),
        sessions: loaded.map(reportSession),
        cut: history.length > kept.length,
        school_assessments: assessments.map(schoolAssessmentView),
      };
    },
  }),

  defineAction("teacher.report_index", {
    input: v.nothing,
    scope: (ctx) => teacherRoster(ctx),
    handler: async (ctx, _input, roster): Promise<TeacherReportIndexView> => {
      const names = roster.students.size === 0 ? {} : await ctx.store.displayNames([...roster.students.keys()]);
      const entries = [...roster.students.values()];
      return {
        classes: roster.classes.map((klass) => ({
          id: klass.id,
          name: klass.name,
          unit_level: klass.unit_level,
          students: entries
            .filter((entry) => entry.class.id === klass.id)
            .map((entry) => ({ id: entry.student.user_id, name: names[entry.student.user_id] ?? null }))
            .sort(byName),
        })),
      };
    },
  }),
];
