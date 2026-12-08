/**
 * The app-facing API of the English Unit: every call a screen can make,
 * with what it sends and what it gets back.
 *
 * One screen, one call: each `*_view` action returns everything its screen
 * shows, already shaped for it. The same action runs in an edge function in
 * production and in-process in the local development gate, so a screen never
 * knows which one it is talking to.
 *
 * What a student receives is decided HERE, by the view shapes, not by the
 * database: a student view never carries an answer key, the written support
 * before she asked for it, anything about a clip beyond what is needed to
 * play it, or (in exam mode) the questions of a part she has not reached.
 * `tests/english-unit/api-projection.test.ts` scans every student view for
 * exactly that, at every step of a session in each mode.
 *
 * The one other text of ours that reaches her browser is a live voice's
 * instructions (`voice/instructions.ts`, through `student.session_voice`).
 * In practice they hold no more than her screen at the same step, and the
 * projection test holds them to the same markers. In learning they carry
 * teaching material (the written support and, for approved content only,
 * what a good answer could include with some of the other valid ways to meet
 * it, and what happens in the clip), never an answer key's notes or
 * guidance, and never exam material.
 */
import type { ConsentState } from "../consent.ts";
import type { ResponseResult, ResultKind, ResultStanding, SessionResult } from "../results.ts";
import type { ResponseStatus } from "../scoring.ts";
import type { UploadTarget, VoiceEngine, VoiceGrant } from "../services.ts";
import type {
  AnswerKey,
  ConsentBasis,
  EuEvaluationRow,
  EuProjectRow,
  EuQuestionSetRow,
  EuReviewRow,
  EuRole,
  EuSessionRow,
  EuVideoRow,
  FeedbackPoint,
  HelpAction,
  IsoTime,
  ProjectCorrection,
  ProjectDetails,
  ProjectFact,
  QuestionSupport,
  RecordingSignal,
  ResponseEvent,
  ReviewStatus,
  PublicationStatus,
  SessionGoal,
  SessionKind,
  TranscriptSegment,
  Uuid,
  VideoProvider,
} from "../tables.ts";
import type { BandKey, Citation, CriterionKey, ExamPart, LocalizedText, ResponseKey, SessionMode, UiLocale, UnitLevel } from "../types.ts";
import type { ZeroConditionKey } from "../rubric-registry.ts";
import type { ProjectDocumentType } from "../project/facts.ts";

export type Grade = 10 | 11 | 12 | null;

/* ================================================================== */
/* Anyone signed in                                                    */
/* ================================================================== */

/** Who the caller is to the unit: which areas the shell may offer. Roles come from the server, never from the client. */
export interface WhoAmIView {
  name: string | null;
  roles: EuRole[];
  has_school: boolean;
  /** The caller's own student record, when there is one: what the shell shows next to the name. */
  student: { onboarded: boolean; unit_level: UnitLevel } | null;
}

/* ================================================================== */
/* Student                                                             */
/* ================================================================== */

/** How far the evidence goes. A level is named only when there is enough evidence; never a number. */
export type EvidenceLevel = "building" | "steady" | "strong";

export interface PartCardView {
  part: ExamPart;
  /** Points of the part in the exam (official). */
  points: number;
  sessions: number;
  answers: number;
  last_at: IsoTime | null;
  /** Null until there is enough evidence to say anything. */
  level: EvidenceLevel | null;
  available: boolean;
  /** Why it is not available, as codes ("no_published_clip", "notice_not_read"...). */
  blockers: string[];
}

/** The one thing the home screen asks the student to do next. */
export type NextStepView =
  | { kind: "onboard" }
  | { kind: "read_notice" }
  | { kind: "meet_aria"; minutes: number }
  | { kind: "resume"; session_id: Uuid; part: ExamPart | null; mode: SessionMode; minutes: number }
  | { kind: "practice"; part: ExamPart; mode: "learning" | "practice"; skill: string | null; minutes: number };

/**
 * A grant for a live conversation with Aria in one session, or why there is
 * none: "exam_mode" | "no_ai_consent" | "notice_not_read" | "not_configured"
 * (as `LiveVoiceView`), "too_many_grants" (`VOICE_RULES`),
 * "voice_unavailable" (the provider failed). Without one the screen goes on
 * with written support and the device voice.
 */
export interface VoiceGrantView {
  grant: VoiceGrant | null;
  reason: string | null;
}

export interface LiveVoiceView {
  /** Aria can speak live for this student now. */
  available: boolean;
  /** "exam_mode" | "no_ai_consent" | "notice_not_read" | "not_configured" | null */
  reason: string | null;
  /** The engine a grant opens, when one is configured: a Live session asks the browser for its WebRTC offer first. */
  engine: VoiceEngine | null;
}

/**
 * One fixed line of the step on screen, read aloud in a natural voice
 * (`student.read_aloud`), or why there is none: "no_ai_consent" |
 * "notice_not_read" | "not_configured" | "no_line" (nothing to read at that
 * index now) | "reading_unavailable" (the provider failed) | "not_recorded"
 * (a simulation, which plays only lines recorded in advance, and this one
 * is not). Without one the device voice reads the line.
 */
export interface ReadAloudView {
  clip: {
    /** The line, as the server read it from the step. The browser plays the clip only when it is the line it shows. */
    text: string;
    /** The audio, base64. */
    audio: string;
    mime: string;
  } | null;
  reason: string | null;
}

export interface StudentSummary {
  name: string | null;
  onboarded: boolean;
  unit_level: UnitLevel;
  grade: Grade;
  ui_language: UiLocale;
  feedback_language: UiLocale;
  extra_time_percent: number | null;
  /** A teacher set that questions stay written on screen in a simulation. */
  question_text: boolean;
  /** A teacher set that a clip's own captions may be turned on in a simulation. */
  clip_captions: boolean;
}

export interface HomeView {
  student: StudentSummary;
  consent: ConsentState;
  voice: LiveVoiceView;
  next: NextStepView;
  /** The goal behind the next step, one sentence. Null before there is any evidence to base one on. */
  goal: SessionGoal | null;
  /** A, B, C in order. */
  parts: PartCardView[];
  simulation: { available: boolean; blockers: string[]; taken: number };
  project: { exists: boolean; title: string | null; analysis_status: EuProjectRow["analysis_status"] };
  class: { id: Uuid; name: string } | null;
}

export interface OnboardInput {
  grade: Grade;
  unit_level: UnitLevel;
  ui_language: UiLocale;
  feedback_language?: UiLocale;
  /** Optional. A wrong code never blocks onboarding. */
  class_code?: string | null;
  /** The student confirms she read the notice. Optional here; it can be done later, before the first recording. */
  notice_read?: boolean;
}

export interface OnboardResult {
  home: HomeView;
  class_joined: boolean;
  class_code_problem: "not_found" | "other_school" | null;
}

export interface SettingsView {
  student: StudentSummary;
  consent: ConsentState;
  class: { id: Uuid; name: string } | null;
  /** A guardian link that is still open, if the student made one. The token itself is shown only when created. */
  guardian_link: { expires_at: IsoTime } | null;
}

export interface SettingsInput {
  grade?: Grade;
  unit_level?: UnitLevel;
  ui_language?: UiLocale;
  feedback_language?: UiLocale;
}

/* ---------------------------- practice ---------------------------- */

export interface PracticeView {
  part: ExamPart;
  unit_level: UnitLevel;
  card: PartCardView;
  goal: SessionGoal | null;
  voice: LiveVoiceView;
  modes: Array<{ mode: "learning" | "practice"; available: boolean; blockers: string[] }>;
  /** Part A: the life domains the student can choose from, with how many sets each has at her level. */
  topics: Array<{ id: string; label: LocalizedText; sets: number }>;
  /** Part C: the clips of the practice library at her level. */
  clips: Array<{ video_id: Uuid; title: string; creator: string; seconds: number; practiced: boolean; reviewed: boolean }>;
  /** Part B: the questions are about her own project. */
  project: { exists: boolean; title: string | null };
  /** A session of this part that was left open. */
  resume: { session_id: Uuid; mode: SessionMode } | null;
  /** About how long one session of this part takes, in minutes (a product estimate). */
  minutes: number;
}

export interface SessionStartInput {
  kind: SessionKind;
  mode: SessionMode;
  /** kind "part" and "focus". */
  part?: ExamPart;
  /** kind "focus": the learner skill to work on. */
  skill?: string;
  /** Part A in learning or practice: a domain. Left out, the server chooses. */
  topic?: string;
  /** Part C in learning or practice: a clip of the practice library. Left out, the server chooses. */
  video_id?: Uuid;
}

/* ---------------------------- a session ---------------------------- */

/** A set as a student sees it: the lead-in and the two questions. Nothing else of the set. */
export interface SetPromptView {
  set_id: Uuid;
  intro: string;
  questions: [string, string];
  /** Per question: the words that stay on screen where the question is spoken and not shown. Null: none. */
  keywords: [string[], string[]] | null;
  topic: LocalizedText | null;
  /** A personal topic: in practice the student may ask for a different set. */
  sensitive: boolean;
}

/** What the player needs to play a clip. Nothing of the analysis. */
export interface ClipView {
  video_id: Uuid;
  provider: VideoProvider;
  provider_ref: string;
  title: string;
  creator: string;
  source_url: string;
  /** Seconds. A null end plays to the end. */
  start: number;
  end: number | null;
}

export interface RecordingRules {
  /** Official: at most two files per answer. */
  max_files: number;
  /** Official: an answer under this many seconds scores zero. */
  min_seconds: number;
  /** Part B, official: the speaking time asked for. Null elsewhere. */
  target_seconds: { min: number; max: number } | null;
  /** Product cap on one file's length. */
  max_seconds: number;
}

export type SessionStep =
  /** Created, not begun: what the session is, the equipment check, then "begin". */
  | { kind: "ready"; say: string[] }
  /** Part A: two sets are offered, the student chooses one. */
  | { kind: "choose"; response: ResponseKey; say: string[]; options: SetPromptView[] }
  | {
      kind: "answer";
      response: ResponseKey;
      response_id: Uuid;
      attempt: number;
      /** The lines to read aloud, exactly as written, before the student answers. */
      say: string[];
      set: SetPromptView;
      /** Part C: the clip to watch before answering (and again, while `replay` allows). */
      clip: ClipView | null;
      /**
       * Whether the lines, and the clip in Part C, may be heard and watched
       * again on this device. Always outside an exam. In an exam the questions
       * are heard once, except in Part C, where the clip and its questions may
       * be viewed again, time permitting (`COBE_EXAM.clipMayBeReplayed`).
       */
      replay: boolean;
      rules: RecordingRules;
      /** Files recorded so far for this answer. */
      files: number;
      /** Written support, only what the student asked for, never in exam mode. */
      support: Partial<QuestionSupport> | null;
      /** Help already used on this answer. */
      help_used: HelpAction[];
    }
  | { kind: "finished"; results_ready: boolean };

export interface SessionView {
  id: Uuid;
  mode: SessionMode;
  kind: SessionKind;
  status: EuSessionRow["status"];
  unit_level: UnitLevel;
  part: ExamPart | null;
  goal: SessionGoal | null;
  /** Help the student may ask for in this mode. Empty in exam mode. */
  help: HelpAction[];
  /**
   * How the questions are put on screen. "shown": their wording is visible.
   * "keywords": they are spoken (and can be heard again) and only their
   * keywords are visible, as in the exam; the wording appears only when the
   * device cannot speak, and the screen then reports it (`student.prompt_fallback`).
   */
  question_text: "shown" | "keywords";
  /**
   * Whether the clip's own captions may be turned on. True in learning and
   * practice; in a simulation only when a teacher set it as an
   * accommodation, and otherwise the player keeps captions off.
   */
  clip_captions: boolean;
  voice: LiveVoiceView;
  /**
   * A simulation every line of which was recorded in advance in Aria's
   * voice: `student.read_aloud` hands the recordings out, and no provider is
   * called. False for every other session, and for a simulation with any
   * line not recorded: there the device's voice reads all of it.
   */
  recorded_reading: boolean;
  /** The content was not yet reviewed by a person: shown as practice material. */
  practice_material: boolean;
  clock: {
    /** Exam mode: seconds allowed, accommodations included. Null otherwise. */
    limit_seconds: number | null;
    started_at: IsoTime | null;
    now: IsoTime;
    remaining_seconds: number | null;
  };
  progress: Array<{ response: ResponseKey; state: "upcoming" | "current" | "done" }>;
  step: SessionStep;
}

export interface RecordingStartResult {
  upload: UploadTarget;
  /** 1 or 2. */
  file_index: number;
}

export interface RecordingCommitInput {
  response_id: Uuid;
  path: string;
  bytes: number;
  duration_ms: number;
  signal: RecordingSignal | null;
}

export type SubmitReason = "done" | "skipped" | "time_expired";

/* ---------------------------- results ---------------------------- */

export interface CriterionView {
  key: CriterionKey;
  /** Official weight, percent. */
  weight: number;
  score: number | null;
  band: BandKey | null;
  /** What the band means at this level, in our words. */
  descriptor: string[];
  rationale: string;
  /** The student's own words the grade rests on (located in the transcript by code). */
  evidence: string[];
}

export interface DeductionView {
  rule: "one_question_answered" | "part_b_length";
  /** What the percentage was taken from. */
  scope: "topic_development" | "all_criteria";
  percent: number;
  source: Citation;
}

export interface FeedbackView {
  language: UiLocale;
  strengths: FeedbackPoint[];
  focuses: FeedbackPoint[];
  example: { instead_of: string | null; try: string } | null;
  next_action: { text: string; skill: string };
}

export type ResponseState =
  /** Recorded, its assessment has not finished. */
  | "pending"
  | "scored"
  | "zero"
  /** Waiting for a teacher: no automatic assessment ran, or it was withheld. */
  | "awaiting_teacher"
  /** A technical failure or unavailable content: never counted against the student. */
  | "not_assessed";

export interface ResponseResultView {
  response: ResponseKey;
  part: ExamPart;
  response_id: Uuid;
  state: ResponseState;
  /** Whole number 0..100 for display, when there is a score. */
  display: number | null;
  /** Points out of the response's 25, when there is a score. */
  points: number | null;
  max_points: number;
  set: SetPromptView;
  /** The length the official rules were applied to. */
  answer_seconds: number | null;
  criteria: CriterionView[] | null;
  deductions: DeductionView[];
  zero_reasons: ZeroConditionKey[];
  /** Why a person has to look, or why there is no score, as codes. */
  flags: string[];
  feedback: FeedbackView | null;
  transcript: TranscriptSegment[] | null;
  /** Whose score is in force. */
  source: "evaluation" | "teacher" | null;
  /** A teacher's last word on the evaluation in force. Her reason is written for the record and is not sent to the student. */
  teacher: { decision: EuReviewRow["decision"]; at: IsoTime } | null;
  assistance: ResponseResult["assistance"];
  review_requested: boolean;
  can_request_review: boolean;
  /** A new evaluation should be asked for (the page does it without blocking). */
  needs_evaluation: boolean;
}

export interface ResultsView {
  session: { id: Uuid; kind: SessionKind; mode: SessionMode; unit_level: UnitLevel; part: ExamPart | null; ended_at: IsoTime | null; goal: SessionGoal | null };
  /** False while results may not be shown (an exam that is still running). Everything below is then empty. */
  visible: boolean;
  kind: ResultKind;
  standing: ResultStanding;
  /** The exam total, only for a full simulation. */
  total: number | null;
  /** Why there is no total, as codes. */
  withheld: string[];
  assessed_points: number;
  assessed_out_of: number;
  /** The content behind the session was not yet reviewed by a person. */
  practice_material: boolean;
  responses: ResponseResultView[];
  /** The one action at the bottom: what to practise next with Aria. */
  next: { part: ExamPart | null; skill: string | null; statement: LocalizedText | null };
}

/* ---------------------------- progress ---------------------------- */

export interface SessionSummaryView {
  session_id: Uuid;
  at: IsoTime;
  kind: SessionKind;
  mode: SessionMode;
  part: ExamPart | null;
  status: EuSessionRow["status"];
  result: { kind: ResultKind; standing: ResultStanding; display: number | null; assessed_points: number; assessed_out_of: number } | null;
  /** Answers still waiting for an assessment or a teacher. */
  waiting: number;
}

export interface ProgressView {
  goal: SessionGoal | null;
  parts: PartCardView[];
  skills: Array<{ skill: string; label: LocalizedText; criterion: CriterionKey; level: EvidenceLevel | null; sessions: number }>;
  history: SessionSummaryView[];
  simulations: number;
}

/* ---------------------------- the project ---------------------------- */

export interface ProjectView {
  project: {
    id: Uuid;
    title: string;
    details: ProjectDetails;
    document_name: string | null;
    analysis_status: EuProjectRow["analysis_status"];
    /** Facts found in the document, each with the excerpt it rests on. */
    facts: ProjectFact[];
    /** What the student said herself; always kept apart from the document's facts. */
    corrections: ProjectCorrection[];
    updated_at: IsoTime;
  } | null;
  /** Documents can be analysed for this student (AI consent and a provider). */
  analysis_available: boolean;
  /** Why `student.project_analyze` would not run now; null when it would. */
  analysis_blocker: "notice_not_read" | "no_ai_consent" | "analysis_not_configured" | "no_document" | "analysis_running" | "already_analyzed" | null;
  /** Why the last analysis failed: no text could be read from the file (a scan), or a service failed. */
  analysis_problem: "unreadable" | "error" | null;
  /** There is enough about the project to practise Part B on it. */
  ready_for_practice: boolean;
}

/* ---------------------------- guardian (public) ---------------------------- */

export interface GuardianLinkView {
  valid: boolean;
  /** Only the first name, so that a guardian can tell whose request this is. */
  student_first_name: string | null;
  notice_version: string;
  already: "granted" | "declined" | null;
}

/* ================================================================== */
/* Teacher                                                             */
/* ================================================================== */

export interface TeacherHomeView {
  teacher: { name: string | null; has_school: boolean };
  classes: Array<{ id: Uuid; name: string; unit_level: UnitLevel; grade: Grade; status: "active" | "archived"; students: number; awaiting_review: number }>;
  awaiting_review: number;
}

/**
 * One student as her teacher's lists show her. Every count follows the
 * definitions in `views/shared.ts`, the same ones her own screens use.
 */
export interface TeacherStudentRow {
  student_id: Uuid;
  name: string | null;
  unit_level: UnitLevel;
  joined_at: IsoTime;
  /** The latest time she opened, began or ended a session, or submitted an answer. */
  last_activity_at: IsoTime | null;
  /** Practice sessions (one part or one skill) that ended with at least one answer submitted. */
  sessions: number;
  /** Simulations she finished, or that the clock or a lost connection cut short. */
  simulations: number;
  /** Her answers in the review queue, by the queue's own rules. */
  awaiting_review: number;
  ai_consent: ConsentState["ai"];
  ai_basis: ConsentBasis | null;
  extra_time_percent: number | null;
  question_text: boolean;
  clip_captions: boolean;
}

export interface TeacherClassView {
  class: { id: Uuid; name: string; unit_level: UnitLevel; grade: Grade; status: "active" | "archived"; has_join_code: boolean };
  /** Empty for an archived class: it teaches nobody. */
  students: TeacherStudentRow[];
  /** Students with at least one practice session behind them (`sessions` above zero). */
  students_with_practice: number;
  /** Answers of the class in the review queue. */
  awaiting_review: number;
  /** The class's evidence, skill by skill: how many students it shows at each level, and how many it says nothing about yet. */
  skills: Array<{ skill: string; label: LocalizedText; criterion: CriterionKey; building: number; steady: number; strong: number; unknown: number }>;
  /** Skills most of the class is still building (`CLASS_SNAPSHOT_RULES` in `views/teacher.ts`), widest first. Empty when the evidence shows none. */
  gaps: string[];
}

export interface TeacherSessionRow extends SessionSummaryView {
  student_id: Uuid;
  student_name: string | null;
  class_id: Uuid | null;
  class_name: string | null;
}

export interface TeacherActivityView {
  classes: Array<{ id: Uuid; name: string }>;
  sessions: TeacherSessionRow[];
}

export interface ReviewQueueView {
  items: Array<{
    response_id: Uuid;
    session_id: Uuid;
    student_id: Uuid;
    student_name: string | null;
    class_name: string | null;
    session_kind: SessionKind;
    response: ResponseKey;
    submitted_at: IsoTime | null;
    /** Why it is in the queue, as codes. */
    reasons: string[];
  }>;
}

/** A school's own assessment of a session, on its own scale. Never a COBE score, and never mixed into one. */
export interface SchoolAssessmentView {
  id: Uuid;
  session_id: Uuid;
  title: string;
  score: number;
  max_score: number;
  comment: string | null;
  created_at: IsoTime;
}

/**
 * One student, for her teacher: what her own progress screen shows her
 * (the goal and the skills come from the same builders), her sessions, and
 * the school's own assessments. Nothing about her project.
 */
export interface TeacherStudentView {
  student: TeacherStudentRow;
  class: { id: Uuid; name: string } | null;
  goal: SessionGoal | null;
  skills: ProgressView["skills"];
  /** Her history, newest first: sessions that ended with at least one answer submitted (the rule of her own history). */
  sessions: SessionSummaryView[];
  /** Newest first. */
  school_assessments: SchoolAssessmentView[];
}

/**
 * One session of a student, for her teacher: the result as the results page
 * builds it (scores, criteria, deductions; no transcript and no recording:
 * those are in `teacher.response_view`, which logs the access).
 */
export interface TeacherSessionView {
  student: { id: Uuid; name: string | null };
  session: { id: Uuid; kind: SessionKind; mode: SessionMode; unit_level: UnitLevel; part: ExamPart | null; status: EuSessionRow["status"]; started_at: IsoTime | null; ended_at: IsoTime | null };
  /** Null for a session whose mode is never assessed (learning). */
  result: SessionResult | null;
  /** The attempt of each answer that counts. `status` is null in a session that is never assessed. */
  responses: Array<{ response_id: Uuid; response: ResponseKey; status: ResponseStatus | "pending" | null }>;
  /** Oldest first. */
  school_assessments: SchoolAssessmentView[];
  /** A school assessment may be added: the session ended and its mode is assessed. */
  can_assess: boolean;
}

/**
 * A report on one student, for her teacher to print or keep as a PDF, in
 * Hebrew (§20). It is built from the same reading of each session as the
 * student and session pages, so a number here and there cannot differ, and
 * it makes no number of its own: no average, no trend, no conversion.
 * Never in it: recordings, transcripts, evidence quotes, the questions'
 * text, a teacher's reasons, a student's request, anything about her
 * project. Those stay on the answer page, which logs the access.
 */
export interface TeacherStudentReport {
  /** When the server made it, and for whom: both are printed on it. */
  produced: { at: IsoTime; by: string | null };
  student: { id: Uuid; name: string | null; unit_level: UnitLevel };
  class: { id: Uuid; name: string };
  goal: SessionGoal | null;
  skills: ProgressView["skills"];
  /** Her history, newest first, by the rule of `TeacherStudentView.sessions`. */
  sessions: ReportSessionView[];
  /** Her history is longer than a report holds: only the newest sessions are in it. */
  cut: boolean;
  /** Newest first. */
  school_assessments: SchoolAssessmentView[];
}

export interface ReportSessionView {
  session_id: Uuid;
  at: IsoTime;
  kind: SessionKind;
  mode: SessionMode;
  part: ExamPart | null;
  status: EuSessionRow["status"];
  /** Null for a session whose mode is never assessed (learning). `withheld` leaves out "not_a_simulation": a practice says so by its kind. */
  result: { kind: ResultKind; standing: ResultStanding; total: number | null; total_display: number | null; withheld: string[] } | null;
  answers: ReportAnswerView[];
}

export interface ReportAnswerView {
  response: ResponseKey;
  /** Null in a session that is never assessed. */
  status: ResponseStatus | "pending" | null;
  /** The score in force, as the session page shows it; null without one (waiting, sent back, never assessed). */
  display: number | null;
  points: number | null;
  max_points: number;
  source: "evaluation" | "teacher" | null;
  reviewed: boolean;
  returned: boolean;
  /** The criterion grades of a score in force, in the rubric's order; null without one. */
  criteria: Array<{ key: CriterionKey; score: number | null; weight: number }> | null;
  deductions: Array<{ rule: string; percent: number }>;
  zero_reasons: ZeroConditionKey[];
}

/** Whom a teacher can make a report on: the students of her active classes, by class. */
export interface TeacherReportIndexView {
  classes: Array<{ id: Uuid; name: string; unit_level: UnitLevel; students: Array<{ id: Uuid; name: string | null }> }>;
}

export interface RubricCriterionView {
  key: CriterionKey;
  weight: number;
  bands: Array<{ band: BandKey; min: number; max: number; descriptor: string[] }>;
}

export interface TeacherResponseView {
  student: { id: Uuid; name: string | null };
  session: { id: Uuid; kind: SessionKind; mode: SessionMode; unit_level: UnitLevel; rubric_id: string; started_at: IsoTime | null; ended_at: IsoTime | null };
  response: { id: Uuid; response: ResponseKey; attempt: number; submitted_at: IsoTime | null; status: string; log: ResponseEvent[]; help: HelpAction[]; review_requested: { at: IsoTime; reason: string } | null };
  set: SetPromptView & { answer_key: AnswerKey | null };
  clip: ClipView | null;
  /** Short-lived signed URLs. Asking for this view is recorded in the audit log. */
  recordings: Array<{ index: number; url: string; duration_ms: number }>;
  evaluation: EuEvaluationRow | null;
  /** `zero_conditions`: the official conditions a teacher may confirm (an answer that meets one scores zero). */
  rubric: { id: string; level: UnitLevel; criteria: RubricCriterionView[]; zero_conditions: ZeroConditionKey[] };
  in_force: ResponseResult | null;
  reviews: Array<EuReviewRow & { reviewer_name: string | null }>;
  /** The AI assessment can be run (again) for this response. */
  can_rerun: boolean;
}

export interface ReviewDecideInput {
  response_id: Uuid;
  evaluation_id: Uuid;
  decision: EuReviewRow["decision"];
  /** Whole grades 0..100 for the four criteria: required for "adjusted" and "assessed". */
  criteria?: Record<CriterionKey, number>;
  facts?: NonNullable<EuReviewRow["facts"]>;
  /** Required for "adjusted" and "returned". */
  reason?: string;
}

/* ================================================================== */
/* Content                                                             */
/* ================================================================== */

export interface ContentStatusView {
  review_status: ReviewStatus;
  publication_status: PublicationStatus;
  /** What stands between this content and being published; and between it and a scored simulation. */
  publish_blockers: string[];
  simulation_blockers: string[];
}

export interface ContentHomeView {
  videos: Array<ContentStatusView & { id: Uuid; key: string; title: string; creator: string; seconds: number | null; levels: UnitLevel[]; bank: string; sets: number; content_version: number }>;
  sets: Array<ContentStatusView & { id: Uuid; key: string; part: ExamPart; set_no: 1 | 2 | null; video_id: Uuid | null; levels: UnitLevel[]; topic: string; bank: string; origin: string; content_version: number }>;
  builtin: { available: number; installed: number; outdated: number };
  /**
   * For each level: whether a simulation can be built (`blockers`: what is
   * missing), and whether one built now would count as a full one
   * (`full_blockers`: the parts without enough approved content).
   */
  simulation: Array<{ level: UnitLevel; ready: boolean; blockers: string[]; full_blockers: string[] }>;
  /** Automatic video analysis is configured (`content.video_analyze` has a service to ask). */
  analysis_available: boolean;
}

/**
 * The recorded voice of the simulation, as the content area shows it: how
 * much of what a simulation reads aloud is recorded. Counts only, never a
 * line's wording.
 */
export interface RecordedVoiceView {
  /** The recorded voice the counts are of (`RECORDED_VOICE.id`). */
  voice: string;
  /** The script's spoken lines. */
  script: { total: number; recorded: number };
  /** The lines of the approved sets a simulation may use, at any level. */
  sets: { total: number; recorded: number };
  /**
   * Why nothing can be recorded now: "not_configured" (no reading provider)
   * | "voice_changed" (the provider is not the one this voice is recorded
   * with), or null.
   */
  blocker: string | null;
  /** The person looking may record: an administrator of the unit. */
  may_record: boolean;
}

/** What one call to `content.voice_record` did, and where the recorded voice stands after it. */
export interface RecordedVoiceResult extends RecordedVoiceView {
  recorded_now: number;
  /** The provider failed on a line: nothing more was asked of it in this call. */
  failed: boolean;
}

/** What came of asking a model to draft a clip's analysis. */
export interface VideoAnalyzeResult {
  /** A draft was stored. */
  stored: boolean;
  /** The row that holds the draft: the same row for a draft clip, a new version of a published one. The clip's own id when nothing was stored. */
  video_id: Uuid;
  /** Why nothing was stored: the draft's problems, or `analysis_unavailable` when the service failed. Empty when stored. */
  problems: string[];
}

/** One review decision on a row, from the audit log: the only place its note is kept. */
export interface ContentReviewEntry {
  at: IsoTime;
  decision: "in_review" | "approved" | "rejected";
  note: string;
  reviewer_name: string | null;
}

/** One version of a piece of content: a row that shares its key. */
export interface ContentVersionRef {
  id: Uuid;
  content_version: number;
  review_status: ReviewStatus;
  publication_status: PublicationStatus;
}

export interface ContentVideoView {
  video: EuVideoRow;
  /** The clip as a student's player gets it, built as a session builds it: the content screen plays exactly that. */
  clip: ClipView;
  /** Every set that describes this video row, all versions, by set number. */
  sets: EuQuestionSetRow[];
  /** The sets the clip offers, in order: for each key its latest version that is neither disabled nor rejected. They go out with the clip. */
  offered: Uuid[];
  status: ContentStatusView;
  reviews: ContentReviewEntry[];
  /** Every version of the clip (its key), newest first. Only the newest is edited: a save from an older one is refused while a draft exists. */
  versions: ContentVersionRef[];
}

export interface ContentSetView {
  set: EuQuestionSetRow;
  video: Pick<EuVideoRow, "id" | "title" | "provider" | "provider_ref" | "playback_start" | "playback_end"> | null;
  /** A Part C set: its clip as a student's player gets it. Null for Parts A and B, and when the clip does not exist. */
  clip: ClipView | null;
  status: ContentStatusView;
  reviews: ContentReviewEntry[];
  /** Every version of the set (its key, on any version of its clip), newest first. */
  versions: ContentVersionRef[];
}

/** The fields of a video an editor may change. Status fields change only through review and publish. */
export type VideoFields = Partial<
  Pick<
    EuVideoRow,
    | "key"
    | "title"
    | "source_url"
    | "provider"
    | "provider_ref"
    | "creator"
    | "rights_status"
    | "rights_notes"
    | "official_reference"
    | "duration_seconds"
    | "playback_start"
    | "playback_end"
    | "cefr_level"
    | "levels"
    | "transcript"
    | "transcript_status"
    | "events"
    | "visual_summary"
    | "spoken_summary"
    | "main_idea"
    | "key_facts"
    | "vocabulary"
    | "bank"
  >
>;

export type SetFields = Partial<
  Pick<EuQuestionSetRow, "key" | "part" | "set_no" | "video_id" | "levels" | "topic" | "skills" | "intro" | "questions" | "keywords" | "answer_key" | "support" | "sensitive" | "bank">
>;

export type ContentRef = { kind: "video" | "set"; id: Uuid };

/* ================================================================== */
/* The action table                                                    */
/* ================================================================== */

type Ok = { ok: true };

/** `results`: the ended session has answers to show (an answered attempt, or what an exam closed). Nothing at all: false. */
export interface SessionFinishResult {
  ok: true;
  results: boolean;
}

/**
 * Every action: its input and its output. `api/actions.ts` must implement
 * exactly these names; the registry refuses anything else.
 */
export interface EuApi {
  /* ---- anyone signed in ---- */
  "account.whoami": { input: Record<string, never>; output: WhoAmIView };

  /* ---- student: account ---- */
  "student.home": { input: Record<string, never>; output: HomeView };
  "student.onboard": { input: OnboardInput; output: OnboardResult };
  "student.settings_view": { input: Record<string, never>; output: SettingsView };
  "student.settings_save": { input: SettingsInput; output: SettingsView };
  "student.class_join": { input: { code: string }; output: { joined: boolean; problem: "not_found" | "other_school" | null; class: { id: Uuid; name: string } | null } };
  "student.class_leave": { input: Record<string, never>; output: Ok };
  "student.notice_ack": { input: Record<string, never>; output: ConsentState };
  "student.guardian_link": { input: Record<string, never>; output: { token: string; expires_at: IsoTime } };
  "student.ai_consent_withdraw": { input: Record<string, never>; output: ConsentState };
  "student.data_delete": { input: { scope: "recordings" | "everything" }; output: { recordings_removed: number } };

  /* ---- student: practice and sessions ---- */
  "student.practice_view": { input: { part: ExamPart }; output: PracticeView };
  /** `full`: a simulation started now would count as a full one (every piece of content approved); otherwise its result has no total. */
  "student.simulation_view": { input: Record<string, never>; output: { available: boolean; blockers: string[]; full: boolean; limit_seconds: number; extra_time_percent: number | null; history: SessionSummaryView[]; resume: { session_id: Uuid } | null } };
  "student.session_start": { input: SessionStartInput; output: { session_id: Uuid } };
  "student.session_view": { input: { session_id: Uuid }; output: SessionView };
  "student.session_begin": { input: { session_id: Uuid }; output: SessionView };
  "student.set_choose": { input: { session_id: Uuid; set_id: Uuid }; output: SessionView };
  "student.set_swap": { input: { session_id: Uuid }; output: SessionView };
  "student.recording_start": { input: { response_id: Uuid }; output: RecordingStartResult };
  "student.recording_commit": { input: RecordingCommitInput; output: { files: number } };
  "student.recording_failed": { input: { response_id: Uuid; detail: string }; output: Ok };
  "student.answer_discard": { input: { response_id: Uuid }; output: { files: number } };
  "student.answer_submit": { input: { response_id: Uuid; reason: SubmitReason }; output: SessionView };
  "student.clip_failed": { input: { session_id: Uuid; detail: string }; output: SessionView };
  /** A simulation had to show a question in writing (the device could not speak it). Recorded for the teacher; changes nothing else. */
  "student.prompt_fallback": { input: { response_id: Uuid; detail: string }; output: Ok };
  "student.help": { input: { response_id: Uuid; action: HelpAction }; output: SessionView };
  /**
   * Ends a session. In an exam with parts still unanswered the student has to
   * say so (`skip_rest`): those parts then count as not answered. Without it
   * the call is refused, so a part is never skipped by accident.
   */
  "student.session_finish": { input: { session_id: Uuid; skip_rest?: boolean }; output: SessionFinishResult };
  "student.session_voice": { input: { session_id: Uuid; sdp?: string }; output: VoiceGrantView };
  "student.read_aloud": { input: { session_id: Uuid; index: number }; output: ReadAloudView };
  "student.voice_metric": { input: { session_id: Uuid; metric: "connect_ms" | "first_audio_ms" | "response_start_ms" | "reconnects"; value: number }; output: Ok };

  /* ---- student: results, progress, project ---- */
  "student.evaluate": { input: { response_id: Uuid }; output: { status: "evaluated" | "busy" | "skipped" } };
  "student.results_view": { input: { session_id: Uuid }; output: ResultsView };
  "student.review_request": { input: { response_id: Uuid; reason: string }; output: Ok };
  "student.progress_view": { input: Record<string, never>; output: ProgressView };
  "student.project_view": { input: Record<string, never>; output: ProjectView };
  "student.project_save": { input: { title: string; details: ProjectDetails }; output: ProjectView };
  "student.project_document_start": { input: { name: string; mime: ProjectDocumentType; bytes: number }; output: { upload: UploadTarget } };
  "student.project_document_commit": { input: { path: string; name: string }; output: ProjectView };
  "student.project_analyze": { input: Record<string, never>; output: ProjectView };
  "student.project_correct": { input: { fact_id: string | null; field: ProjectCorrection["field"]; correction: string }; output: ProjectView };
  "student.project_delete": { input: Record<string, never>; output: Ok };

  /* ---- guardian: public, by token ---- */
  "guardian.view": { input: { token: string }; output: GuardianLinkView };
  "guardian.decide": { input: { token: string; guardian_name: string; relation: string; decision: "granted" | "declined" }; output: Ok };

  /* ---- teacher ---- */
  "teacher.home": { input: Record<string, never>; output: TeacherHomeView };
  "teacher.class_create": { input: { name: string; unit_level: UnitLevel; grade: Grade }; output: { class_id: Uuid; join_code: string } };
  "teacher.class_update": { input: { class_id: Uuid; name?: string; status?: "active" | "archived" }; output: Ok };
  "teacher.class_code_reset": { input: { class_id: Uuid }; output: { join_code: string } };
  "teacher.class_view": { input: { class_id: Uuid }; output: TeacherClassView };
  "teacher.member_remove": { input: { class_id: Uuid; student_id: Uuid }; output: Ok };
  "teacher.consent_record": { input: { class_id: Uuid; student_ids: Uuid[]; reference: string }; output: { recorded: number } };
  "teacher.consent_withdraw": { input: { student_id: Uuid }; output: Ok };
  "teacher.accommodation_set": { input: { student_id: Uuid; extra_time_percent: number | null; question_text?: boolean; clip_captions?: boolean }; output: Ok };
  "teacher.activity_view": { input: { class_id?: Uuid; kind?: "practice" | "simulation" }; output: TeacherActivityView };
  "teacher.student_view": { input: { student_id: Uuid }; output: TeacherStudentView };
  "teacher.session_view": { input: { session_id: Uuid }; output: TeacherSessionView };
  "teacher.student_report": { input: { student_id: Uuid }; output: TeacherStudentReport };
  "teacher.report_index": { input: Record<string, never>; output: TeacherReportIndexView };
  "teacher.review_queue": { input: Record<string, never>; output: ReviewQueueView };
  "teacher.response_view": { input: { response_id: Uuid }; output: TeacherResponseView };
  "teacher.review_decide": { input: ReviewDecideInput; output: { in_force: ResponseResult | null } };
  "teacher.evaluation_rerun": { input: { response_id: Uuid }; output: { status: "evaluated" | "busy" | "skipped" } };
  "teacher.school_assessment_create": { input: { session_id: Uuid; title: string; score: number; max_score: number; comment: string | null }; output: Ok };

  /* ---- content ---- */
  "content.home": { input: Record<string, never>; output: ContentHomeView };
  "content.install_builtin": { input: Record<string, never>; output: { installed: number; updated: number } };
  "content.voice_view": { input: Record<string, never>; output: RecordedVoiceView };
  "content.voice_record": { input: Record<string, never>; output: RecordedVoiceResult };
  "content.video_view": { input: { video_id: Uuid }; output: ContentVideoView };
  /** Without `video_id`: a new clip. With it: `updated_at` is the row's as the editor's screen showed it. */
  "content.video_save": { input: { video_id?: Uuid; updated_at?: IsoTime; fields: VideoFields }; output: { video_id: Uuid } };
  /** The result of playing the clip in the provider's own player, for the video the editor's screen pointed it at (`provider_ref`). */
  "content.video_playback": { input: { video_id: Uuid; provider_ref: string; embeddable: boolean; detail: string }; output: Ok };
  /**
   * Asks the configured analysis service to draft the clip's analysis from what is seen and heard in the part a student is
   * shown (never a transcript), for the row as the editor's screen showed it (`updated_at`). Refused before any call when no
   * service is configured or the clip may not be played; a stored draft is an AI draft until a person checks it.
   */
  "content.video_analyze": { input: { video_id: Uuid; updated_at: IsoTime }; output: VideoAnalyzeResult };
  "content.set_view": { input: { set_id: Uuid }; output: ContentSetView };
  "content.set_save": { input: { set_id?: Uuid; updated_at?: IsoTime; fields: SetFields }; output: { set_id: Uuid } };
  /** `updated_at`: the row as the reviewer saw it. A row changed since is refused, so nobody approves text she did not read. */
  "content.review": { input: ContentRef & { decision: "in_review" | "approved" | "rejected"; note: string; updated_at: IsoTime }; output: Ok };
  /** `published`: whether the row is published once the call returns. `blockers`: what kept the call from doing what it asked. */
  "content.publish": { input: ContentRef & { publish: boolean; updated_at: IsoTime }; output: { published: boolean; blockers: string[] } };
}

export type EuActionName = keyof EuApi;
export type EuInput<N extends EuActionName> = EuApi[N]["input"];
export type EuOutput<N extends EuActionName> = EuApi[N]["output"];

/** Actions a student screen calls. The projection test scans the output of each `*_view` among them. */
export const STUDENT_VIEW_ACTIONS = [
  "student.home",
  "student.settings_view",
  "student.practice_view",
  "student.simulation_view",
  "student.session_view",
  "student.results_view",
  "student.progress_view",
  "student.project_view",
] as const satisfies readonly EuActionName[];
