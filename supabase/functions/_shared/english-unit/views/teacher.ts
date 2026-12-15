/**
 * What a teacher's screens show about her students, read in a fixed number
 * of queries however large the class: the row of each student, and the
 * class's picture skill by skill.
 *
 * Nothing here is new about a student: every number is one her own screens
 * show her too, counted by the definitions in `views/shared.ts`, over the
 * students the scope rules give (`api/scope.ts`). No project, no feedback,
 * no transcript and no words of hers reach these rows.
 */
import { consentState, type ConsentState } from "../consent.ts";
import { skillLevel } from "../memory/profile.ts";
import { LEARNER_SKILLS } from "../memory/skills.ts";
import { loadReviewQueue, type QueueEntry } from "../review/queue.ts";
import { extraTimePercent } from "../sessions/rules.ts";
import { settleSessions } from "../sessions/view.ts";
import type { EuStore } from "../store.ts";
import type { EuConsentRow, EuLearningProfileRow, EuResponseRow, EuSchoolAssessmentRow, EuSessionRow, IsoTime } from "../tables.ts";
import type { RosterEntry } from "../api/scope.ts";
import type { SchoolAssessmentView, TeacherClassView, TeacherStudentRow } from "../api/types.ts";
import { answeredSessions, inHistory, isPracticeSession, lastActivity, simulationTaken } from "./shared.ts";

/**
 * Product decisions (ours, not the Ministry's): when a skill is named a gap
 * of the class. It is when at least `gapMinStudents` students are still
 * building it, and they are at least `gapMinShare` of the students whose
 * evidence names a level for it. Students the evidence says nothing about
 * yet count neither way. At most `maxGaps` are named, the widest first.
 */
export const CLASS_SNAPSHOT_RULES = { gapMinStudents: 2, gapMinShare: 1 / 3, maxGaps: 3 } as const;

export interface StudentActivity {
  /** Every session of these students, newest first, as it stands now (an exam whose time ran out is closed). */
  sessions: EuSessionRow[];
  /** Every response of these students. */
  responses: EuResponseRow[];
  /** What waits for a teacher among their answers, by the review queue's own rules. */
  queue: QueueEntry[];
  consents: Map<string, ConsentState>;
  profiles: Map<string, EuLearningProfileRow>;
  names: Record<string, string>;
}

function groupBy<T>(rows: readonly T[], key: (row: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const row of rows) {
    const k = key(row);
    const list = out.get(k);
    if (list) list.push(row);
    else out.set(k, [row]);
  }
  return out;
}

/** Everything the rows of these students rest on, in six reads (plus a write for each exam whose time ran out unclosed). */
export async function loadStudentActivity(store: EuStore, studentIds: readonly string[], now: IsoTime): Promise<StudentActivity> {
  if (studentIds.length === 0) return { sessions: [], responses: [], queue: [], consents: new Map(), profiles: new Map(), names: {} };
  const students = { column: "student_id", values: [...studentIds] } as const;
  // Sessions first, settled, so that the answers read next are those of the sessions as they stand.
  const sessions = await settleSessions(store, await store.find("eu_sessions", { anyOf: students, orderBy: "created_at", descending: true }), now);
  const [responses, consentRows, profileRows, names] = await Promise.all([
    store.find("eu_responses", { anyOf: students }),
    store.find("eu_consents", { anyOf: students }),
    store.find("eu_learning_profiles", { anyOf: students }),
    store.displayNames(studentIds),
  ]);
  const queue = await loadReviewQueue(store, studentIds, now, { responses, sessions });
  const consentsOf = groupBy<EuConsentRow>(consentRows, (row) => row.student_id);
  return {
    sessions,
    responses,
    queue,
    consents: new Map(studentIds.map((id) => [id, consentState(consentsOf.get(id) ?? [])])),
    profiles: new Map(profileRows.map((row) => [row.student_id, row])),
    names,
  };
}

/** The row of each student, in the order given, from what `loadStudentActivity` read. */
export function studentRows(entries: readonly Pick<RosterEntry, "student" | "membership">[], activity: StudentActivity): TeacherStudentRow[] {
  const sessionsOf = groupBy(activity.sessions, (session) => session.student_id);
  const responsesOf = groupBy(activity.responses, (response) => response.student_id);
  const waitingOf = groupBy(activity.queue, (item) => item.response.student_id);
  return entries.map(({ student, membership }) => {
    const id = student.user_id;
    const sessions = sessionsOf.get(id) ?? [];
    const responses = responsesOf.get(id) ?? [];
    const answered = answeredSessions(responses);
    const consent = activity.consents.get(id) ?? consentState([]);
    return {
      student_id: id,
      name: activity.names[id] ?? null,
      unit_level: student.unit_level,
      joined_at: membership.joined_at,
      last_activity_at: lastActivity(sessions, responses),
      sessions: sessions.filter((session) => isPracticeSession(session) && inHistory(session, answered)).length,
      simulations: sessions.filter(simulationTaken).length,
      awaiting_review: (waitingOf.get(id) ?? []).length,
      ai_consent: consent.ai,
      ai_basis: consent.aiBasis,
      extra_time_percent: extraTimePercent(student),
      question_text: student.accommodations.question_text === true,
      clip_captions: student.accommodations.clip_captions === true,
    };
  });
}

/**
 * The class's picture, skill by skill: how many of these students the
 * evidence shows at each level, and how many it says nothing about yet; and
 * the skills that are gaps of the class (`CLASS_SNAPSHOT_RULES`). Counts of
 * levels her students' own screens show them, never a mean and never a guess.
 */
export function classSnapshot(studentIds: readonly string[], profiles: ReadonlyMap<string, EuLearningProfileRow>): Pick<TeacherClassView, "skills" | "gaps"> {
  const skills = LEARNER_SKILLS.map((skill) => {
    const counts = { building: 0, steady: 0, strong: 0, unknown: 0 };
    for (const id of studentIds) counts[skillLevel(profiles.get(id) ?? null, skill.id) ?? "unknown"] += 1;
    return { skill: skill.id, label: skill.label, criterion: skill.criterion, ...counts };
  });
  const gaps = skills
    .filter((skill) => skill.building >= CLASS_SNAPSHOT_RULES.gapMinStudents && skill.building >= (skill.building + skill.steady + skill.strong) * CLASS_SNAPSHOT_RULES.gapMinShare)
    // A stable sort: skills with as many students keep the order of `LEARNER_SKILLS`.
    .sort((a, b) => b.building - a.building)
    .slice(0, CLASS_SNAPSHOT_RULES.maxGaps)
    .map((skill) => skill.skill);
  return { skills, gaps };
}

export function schoolAssessmentView(row: EuSchoolAssessmentRow): SchoolAssessmentView {
  return { id: row.id, session_id: row.session_id, title: row.title, score: row.score, max_score: row.max_score, comment: row.comment, created_at: row.created_at };
}
