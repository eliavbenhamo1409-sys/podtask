/**
 * Who may call each action. One table, so that it can be read in one go.
 *
 * A role is necessary, never sufficient: every action also has a scope
 * check (`scope.ts`) that proves the caller may touch the rows the input
 * names. The server resolves roles from the signed-in account; a client
 * never states its own role.
 *
 *   student        her own account, sessions, recordings, results, project
 *   teacher        the classes she teaches and the students in them
 *   content_admin  the content library (videos, question sets)
 *   eu_admin       the same as content_admin, plus installing built-in content
 *                  and recording the simulation's voice
 *   "public"       no account: a guardian acting through a one-time link
 */
import type { EuRole } from "../tables.ts";
import type { EuActionName } from "./types.ts";

export type ActionRoles = readonly EuRole[] | "public";

const STUDENT = ["student"] as const;
const TEACHER = ["teacher"] as const;
const CONTENT = ["content_admin", "eu_admin"] as const;
const ANYONE = ["student", "teacher", "content_admin", "eu_admin"] as const;

export const ACTION_ROLES: Record<EuActionName, ActionRoles> = {
  "account.whoami": ANYONE,
  "student.home": STUDENT,
  "student.onboard": STUDENT,
  "student.settings_view": STUDENT,
  "student.settings_save": STUDENT,
  "student.class_join": STUDENT,
  "student.class_leave": STUDENT,
  "student.notice_ack": STUDENT,
  "student.guardian_link": STUDENT,
  "student.ai_consent_withdraw": STUDENT,
  "student.data_delete": STUDENT,
  "student.practice_view": STUDENT,
  "student.simulation_view": STUDENT,
  "student.session_start": STUDENT,
  "student.session_view": STUDENT,
  "student.session_begin": STUDENT,
  "student.set_choose": STUDENT,
  "student.set_swap": STUDENT,
  "student.recording_start": STUDENT,
  "student.recording_commit": STUDENT,
  "student.recording_failed": STUDENT,
  "student.answer_discard": STUDENT,
  "student.answer_submit": STUDENT,
  "student.clip_failed": STUDENT,
  "student.prompt_fallback": STUDENT,
  "student.help": STUDENT,
  "student.session_finish": STUDENT,
  "student.session_voice": STUDENT,
  "student.read_aloud": STUDENT,
  "student.voice_metric": STUDENT,
  "student.evaluate": STUDENT,
  "student.results_view": STUDENT,
  "student.review_request": STUDENT,
  "student.progress_view": STUDENT,
  "student.project_view": STUDENT,
  "student.project_save": STUDENT,
  "student.project_document_start": STUDENT,
  "student.project_document_commit": STUDENT,
  "student.project_analyze": STUDENT,
  "student.project_correct": STUDENT,
  "student.project_delete": STUDENT,
  "guardian.view": "public",
  "guardian.decide": "public",
  "teacher.home": TEACHER,
  "teacher.class_create": TEACHER,
  "teacher.class_update": TEACHER,
  "teacher.class_code_reset": TEACHER,
  "teacher.class_view": TEACHER,
  "teacher.member_remove": TEACHER,
  "teacher.consent_record": TEACHER,
  "teacher.consent_withdraw": TEACHER,
  "teacher.accommodation_set": TEACHER,
  "teacher.activity_view": TEACHER,
  "teacher.student_view": TEACHER,
  "teacher.session_view": TEACHER,
  "teacher.student_report": TEACHER,
  "teacher.report_index": TEACHER,
  "teacher.review_queue": TEACHER,
  "teacher.response_view": TEACHER,
  "teacher.review_decide": TEACHER,
  "teacher.evaluation_rerun": TEACHER,
  "teacher.school_assessment_create": TEACHER,
  "content.home": CONTENT,
  "content.install_builtin": ["eu_admin"],
  "content.voice_view": CONTENT,
  "content.voice_record": ["eu_admin"],
  "content.video_view": CONTENT,
  "content.video_save": CONTENT,
  "content.video_playback": CONTENT,
  "content.video_analyze": CONTENT,
  "content.set_view": CONTENT,
  "content.set_save": CONTENT,
  "content.review": CONTENT,
  "content.publish": CONTENT,
};

export const EU_ACTION_NAMES = Object.keys(ACTION_ROLES) as EuActionName[];
