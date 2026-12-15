/**
 * The data contract of the English Unit: one interface per `eu_*` table.
 *
 * This file is the single description of the stored shapes. The SQL
 * migration mirrors it column for column (snake_case on both sides), the
 * store (`store.ts`) is typed by it, and the app reads rows through it.
 * Change a shape here first, then in the migration and its tests.
 *
 * Conventions: ids are uuids as strings, times are ISO-8601 strings, jsonb
 * columns are the object types named here. A column that only the server
 * may write is marked "server".
 *
 * Deliberately not stored anywhere: emotion or personality inferences,
 * anything derived from an accent, camera images, and the learning profile
 * inside anything the evaluator reads.
 */
import type { ZeroConditionKey } from "./rubric-registry.ts";
import type { ResponseAvailability, ResponseScore } from "./scoring.ts";
import type { CefrLevel, CriterionKey, ResponseKey, SessionMode, UiLocale, UnitLevel } from "./types.ts";

export type Uuid = string;
export type IsoTime = string;

/* ------------------------------------------------------------------ */
/* People                                                              */
/* ------------------------------------------------------------------ */

/** Who is acting. Resolved by the server from the signed-in user, never sent by a client. */
export type EuRole = "student" | "teacher" | "content_admin" | "eu_admin";

export interface EuActor {
  userId: Uuid;
  roles: EuRole[];
  institutionId: Uuid | null;
  /** From the account's profile. Shown on screens, never sent to an evaluator. */
  displayName: string | null;
}

export interface EuStudentRow {
  user_id: Uuid;
  /** Set when the student joins a class; a student belongs to one school. server */
  institution_id: Uuid | null;
  grade: 10 | 11 | 12 | null;
  unit_level: UnitLevel;
  ui_language: UiLocale;
  /** Language of written feedback. English examples are always in English. */
  feedback_language: UiLocale;
  onboarded_at: IsoTime | null;
  /**
   * Granted by a teacher only. `extra_time_percent`: the official exam gives
   * extra time as an accommodation. `question_text`: a product accommodation,
   * the full wording of a question stays on screen in a simulation (the exam
   * itself speaks the question and shows only keywords). `clip_captions`: a
   * product accommodation, the clip's own captions (its provider's) may be
   * turned on in a simulation, where a clip otherwise plays without them.
   */
  accommodations: { extra_time_percent?: number; question_text?: boolean; clip_captions?: boolean };
  created_at: IsoTime;
  updated_at: IsoTime;
}

export interface EuClassRow {
  id: Uuid;
  institution_id: Uuid;
  teacher_id: Uuid;
  name: string;
  unit_level: UnitLevel;
  grade: 10 | 11 | 12 | null;
  /** SHA-256 of the join code. The code itself is shown once to the teacher. server */
  join_code_hash: string | null;
  status: "active" | "archived";
  created_at: IsoTime;
  updated_at: IsoTime;
}

export interface EuClassMemberRow {
  id: Uuid;
  class_id: Uuid;
  student_id: Uuid;
  status: "active" | "removed";
  joined_at: IsoTime;
  removed_at: IsoTime | null;
}

/** English Unit staff beyond teachers. Granted by the service role only. */
export interface EuStaffRow {
  user_id: Uuid;
  role: "content_admin" | "eu_admin";
  granted_by: Uuid | null;
  granted_at: IsoTime;
}

/* ------------------------------------------------------------------ */
/* Consent                                                             */
/* ------------------------------------------------------------------ */

/**
 * What a consent decision covers.
 *  - "notice": the student read the notice (what is recorded, who can
 *    listen, how AI is used, how long things are kept, how to delete).
 *    Needed before the first recording.
 *  - "ai_processing": the student's voice may be sent to AI services (the
 *    live voice and the automatic assessment). Students are minors, so the
 *    student's own click is not enough: a guardian or the school stands
 *    behind it. Without it the unit still works, with a teacher assessing.
 */
export type ConsentScope = "notice" | "ai_processing";
/**
 * Who stands behind a decision. "staff" is an adult staff account (a teacher
 * or an administrator) trying the unit with her own voice; it is never
 * available to a student account.
 */
export type ConsentBasis = "student" | "guardian" | "school" | "staff";

/** Append-only. The latest row per student and scope decides. */
export interface EuConsentRow {
  id: Uuid;
  student_id: Uuid;
  scope: ConsentScope;
  decision: "granted" | "withdrawn";
  basis: ConsentBasis;
  /** The version of the notice that was shown (`consent.ts`). */
  notice_version: string;
  /** Who recorded it: the student, a teacher (school basis), or null for a guardian link. */
  recorded_by: Uuid | null;
  /** Guardian basis: the name and relation the guardian gave. School basis: the school's reference. */
  evidence: { guardian_name?: string; relation?: string; reference?: string };
  created_at: IsoTime;
}

/** A one-time link a student passes to a guardian. Only its hash is stored. */
export interface EuGuardianLinkRow {
  id: Uuid;
  student_id: Uuid;
  token_hash: string;
  expires_at: IsoTime;
  used_at: IsoTime | null;
  created_at: IsoTime;
}

/* ------------------------------------------------------------------ */
/* The personal project (Part B)                                       */
/* ------------------------------------------------------------------ */

/** What the student typed about the project. All optional: a project can start empty. */
export interface ProjectDetails {
  topic?: string;
  why_chosen?: string;
  research_question?: string;
  goals?: string;
  key_information?: string;
  conclusions?: string;
  sources?: string;
  process?: string;
  challenges?: string;
}

/** One fact the analysis found in the uploaded document, with where it was found. */
export interface ProjectFact {
  id: string;
  field: keyof ProjectDetails | "example" | "insight";
  statement: string;
  /** A short verbatim excerpt of the document that supports the statement. */
  quote: string;
  /** True when `quote` was located in the document text by code. */
  verified: boolean;
}

export interface ProjectCorrection {
  fact_id: string | null;
  field: keyof ProjectDetails | "example" | "insight" | "general";
  /** The student's own words. Kept apart from document facts. */
  correction: string;
  at: IsoTime;
}

export interface EuProjectRow {
  id: Uuid;
  student_id: Uuid;
  title: string;
  details: ProjectDetails;
  document_path: string | null;
  document_name: string | null;
  /** server */
  analysis_status: "none" | "pending" | "ready" | "failed" | "flagged";
  /** Facts from the document only. Never from conversation. server */
  facts: ProjectFact[];
  /**
   * server. While the analysis runs ("pending"), `analyzed_at` is when it
   * started: it is the analysis's claim on the row, which only the analysis
   * writes. `problem` says why a "failed" analysis failed.
   */
  analysis_meta: { model: string; prompt_version: string; analyzed_at: IsoTime; injection_signals: string[]; problem?: "unreadable" | "error" } | null;
  corrections: ProjectCorrection[];
  created_at: IsoTime;
  updated_at: IsoTime;
}

/* ------------------------------------------------------------------ */
/* Content: question sets and videos                                   */
/* ------------------------------------------------------------------ */

export type ContentBank = "practice" | "confidential";
/** Who has stood behind the content. Nothing an AI drafted is ever self-approved. */
export type ReviewStatus = "ai_draft" | "in_review" | "approved" | "rejected";
export type PublicationStatus = "draft" | "published" | "disabled";

/** What a question asks the student to do (the question bank's tags). */
export const QUESTION_SKILLS = [
  "description",
  "explanation",
  "opinion",
  "justification",
  "comparison",
  "reflection",
  "examples",
  "future_planning",
  "comprehension",
  "interpretation",
] as const;
export type QuestionSkill = (typeof QUESTION_SKILLS)[number];

export interface ExpectedElement {
  id: string;
  /** What a full answer should include, as an idea, never as a sentence to repeat. */
  element: string;
  /** Other ways the same idea can validly be met. */
  alternatives: string[];
  /**
   * Part C: where this is established, in seconds of the provider's video
   * (as its player shows them, not from the start of the playback range).
   * Always inside the clip's playback range (`validate-video.ts`).
   */
  video_time?: { from: number; to: number } | null;
  /** True when the element is personal (opinion, reaction): any reasoned position meets it. */
  open: boolean;
}

/** Evaluator-only knowledge about a set. Never sent to a voice model in exam mode. */
export interface AnswerKey {
  /** Per question of the set, in order. */
  questions: Array<{ expected: ExpectedElement[]; notes: string }>;
  /** Reminders for the evaluator, in our words (for example: do not grade the opinion itself). */
  guidance: string[];
}

/**
 * Help written in advance for a set, used in learning and practice when the
 * student asks for it. It is content like the questions themselves (authored,
 * reviewed, versioned), so help never depends on what a voice model happens
 * to say. Never shown, spoken or sent to any model in exam mode.
 */
export interface QuestionSupport {
  /** Each question again in simpler English: same meaning, easier words. */
  simpler: [string, string];
  /** Directions an answer could take, as ideas, never as sentences to repeat. */
  ideas: string[];
  /** Useful words and sentence openers for the topic. */
  language: string[];
}

export interface EuQuestionSetRow {
  id: Uuid;
  /** Stable human key, unique per content version ("a.school.homework-load"). */
  key: string;
  part: "A" | "B" | "C";
  /** Part C only: 1 = basic understanding, 2 = understanding and interpretation. */
  set_no: 1 | 2 | null;
  video_id: Uuid | null;
  levels: UnitLevel[];
  topic: string;
  skills: QuestionSkill[];
  /** The examiner's lead-in line, read before the questions. */
  intro: string;
  /** Exactly two prompts, answered together in one recording. */
  questions: [string, string];
  /**
   * Words of each question that stay on screen in a simulation, where the
   * question itself is spoken and not shown (as in the exam). Product
   * content, reviewed with the set; every keyword is taken from the
   * question's own words, so it can never add a hint. Null: none are shown.
   */
  keywords: [string[], string[]] | null;
  answer_key: AnswerKey | null;
  support: QuestionSupport | null;
  /** A personal topic: in practice the student may ask for a different set. */
  sensitive: boolean;
  bank: ContentBank;
  origin: "builtin" | "authored" | "ai_generated";
  review_status: ReviewStatus;
  publication_status: PublicationStatus;
  content_version: number;
  created_by: Uuid | null;
  reviewed_by: Uuid | null;
  reviewed_at: IsoTime | null;
  created_at: IsoTime;
  updated_at: IsoTime;
}

export type VideoProvider = "youtube" | "private";
export type RightsStatus =
  /** Public on the provider with embedding enabled; played only through the provider's own player. */
  | "embed_only"
  /** Written permission or a licence covers use in this product. */
  | "licensed"
  /** Not established yet. Cannot be published. */
  | "unverified"
  /** Use is not allowed. Must be disabled. */
  | "not_permitted";

export interface VideoEvent {
  /** Seconds from the start of the provider's video. */
  from: number;
  to: number;
  /** What is seen. */
  visual: string;
  /** What is said, summarised in our words. */
  spoken: string;
}

export interface VideoVocabularyItem {
  term: string;
  meaning: string;
  /** Seconds from the start, when the term is heard. */
  at: number | null;
}

export interface VideoAnalysisMeta {
  /** How the analysis was produced. A transcript alone is never enough. */
  basis: "multimodal_model" | "captions_and_frames" | "human";
  model: string | null;
  prompt_version: string | null;
  analyzed_at: IsoTime;
  /** What the analysis could not establish (for example: audio not heard directly). */
  limitations: string[];
}

export interface EuVideoRow {
  id: Uuid;
  /** Stable human key ("water-changes-everything"). */
  key: string;
  title: string;
  source_url: string;
  provider: VideoProvider;
  /** The provider's id for the video (YouTube id) or the storage path of a private file. */
  provider_ref: string;
  creator: string;
  rights_status: RightsStatus;
  rights_notes: string;
  /** Whether this clip appears in an official Ministry document, and where. It is never "official exam material". */
  official_reference: string | null;
  duration_seconds: number | null;
  /** The approved playback range, in seconds. Null end = to the end. */
  playback_start: number;
  playback_end: number | null;
  cefr_level: CefrLevel | null;
  levels: UnitLevel[];
  /** Full transcript, only when the rights allow storing it. */
  transcript: string | null;
  transcript_status: "not_stored" | "stored_with_permission" | "own_recording";
  events: VideoEvent[];
  visual_summary: string;
  spoken_summary: string;
  main_idea: string;
  key_facts: string[];
  vocabulary: VideoVocabularyItem[];
  analysis_meta: VideoAnalysisMeta | null;
  /** Last availability check of the provider's player. server */
  availability: { checked_at: IsoTime; embeddable: boolean; detail: string } | null;
  bank: ContentBank;
  review_status: ReviewStatus;
  publication_status: PublicationStatus;
  content_version: number;
  created_by: Uuid | null;
  reviewed_by: Uuid | null;
  reviewed_at: IsoTime | null;
  created_at: IsoTime;
  updated_at: IsoTime;
}

/* ------------------------------------------------------------------ */
/* Sessions, responses, evaluations                                    */
/* ------------------------------------------------------------------ */

export type SessionKind =
  /** The short first conversation with Aria. Never scored. */
  | "intro"
  /** Practice or learning of one exam part. */
  | "part"
  /** A short session on one skill, offered after feedback. */
  | "focus"
  /** The whole exam form, in exam mode. */
  | "simulation";

/** One slot of a session's form: which set (and clip) a response is answered on. */
export interface FormSlot {
  response: ResponseKey;
  /** Part A offers two sets; the student chooses one. Otherwise one entry. */
  offered: Array<{ question_set_id: Uuid; content_version: number }>;
  /** The set actually answered. Null until chosen (Part A). */
  chosen: { question_set_id: Uuid; content_version: number } | null;
  video: { video_id: Uuid; content_version: number } | null;
}

export interface SessionGoal {
  /** A learner skill from `memory/skills.ts`. */
  skill: string;
  /** One sentence, shown to the student in her language. */
  statement: { he: string; en: string };
  secondary: string[];
}

export interface EuSessionRow {
  id: Uuid;
  student_id: Uuid;
  /** Fixed at creation. A session never changes mode. server */
  mode: SessionMode;
  kind: SessionKind;
  /** Snapshot of the student's level and of the rubric in force. server */
  unit_level: UnitLevel;
  rubric_id: string;
  /** The locked form. In exam mode nothing in it changes after creation. server */
  form: FormSlot[];
  goal: SessionGoal | null;
  /** server */
  status: "created" | "active" | "completed" | "abandoned" | "interrupted";
  /**
   * The engine Aria speaks with in this session: set when the session is
   * created with a live voice available, or when its first grant is handed
   * out (`student.session_voice`). "none": no live voice has been available
   * to it, as in every exam. Whether a voice may be used NOW is decided by
   * the mode and the consent on record, never by this field.
   */
  voice_engine: "realtime" | "live" | "none";
  /** Exam mode: the time allowed, accommodations included. server */
  time_limit_seconds: number | null;
  started_at: IsoTime | null;
  ended_at: IsoTime | null;
  created_at: IsoTime;
}

export type HelpAction = "repeat_question" | "explain_question" | "help" | "retry";
export type AssistanceLevel = "independent" | "light" | "significant";

export interface RecordingFile {
  path: string;
  mime: string;
  bytes: number;
  duration_ms: number;
}

/**
 * Signal measurements taken in the browser while recording. They describe
 * the recording, not the speaker, and are used only to tell a broken
 * recording from an answer.
 */
export interface RecordingSignal {
  /** Loudest sample, dB relative to full scale (0 is the maximum). */
  peak_dbfs: number;
  /** Average level over the recording. */
  rms_dbfs: number;
  /** Share of samples at full scale. */
  clipping_ratio: number;
}

/**
 * What the server saw happen to an answer. This is the evidence behind
 * `availability`: an answer is "missing" only when the student skipped it or
 * its time ran out with no recording ever started. The absence of a file is
 * never evidence of anything.
 */
export interface ResponseEvent {
  type:
    | "recording_started"
    | "upload_failed"
    | "discarded"
    | "clip_failed"
    | "skipped"
    | "time_expired"
    | "session_interrupted"
    /**
     * A simulation showed the question in writing because the device could
     * not speak it. Information for a teacher only: it never changes a
     * score, the clock or what the answer is.
     */
    | "prompt_shown_in_writing";
  at: IsoTime;
  detail?: string;
}

export interface EuResponseRow {
  id: Uuid;
  session_id: Uuid;
  student_id: Uuid;
  response_key: ResponseKey;
  question_set_id: Uuid;
  content_version: number;
  /** 1 in exam mode. Practice retries count up. */
  attempt: number;
  /** At most two files per answer, as in the exam. */
  files: RecordingFile[];
  signal: RecordingSignal | null;
  /** Help the student received on this answer. server */
  assistance: { level: AssistanceLevel; events: Array<{ action: HelpAction; at: IsoTime }> };
  /** server */
  log: ResponseEvent[];
  /** server */
  availability: ResponseAvailability;
  /** The student asked for a person to look at the assessment. */
  review_requested: { at: IsoTime; reason: string } | null;
  /** server */
  status: "open" | "submitted" | "evaluating" | "evaluated" | "needs_review" | "not_assessed";
  /** When a worker claimed the evaluation; a stale claim may be taken over. server */
  claimed_at: IsoTime | null;
  /** server */
  current_evaluation_id: Uuid | null;
  created_at: IsoTime;
  submitted_at: IsoTime | null;
}

/** What validating and analysing the audio established. No judgement of the person. */
export interface AudioFindings {
  quality: "ok" | "poor" | "unusable";
  quality_reasons: string[];
  /** Total length of the recording file(s). */
  recorded_seconds: number;
  /** First and last speech in the recording, in seconds. Null when no speech was found. */
  speech_span: { first: number; last: number } | null;
  /** Seconds of detected speech inside the span. */
  voiced_seconds: number | null;
  /** The length the official length rules were applied to. Null when no length is vouched for. */
  answer_seconds: number | null;
  /** Languages heard, with the share of the speech in each. */
  languages: Array<{ code: string; share: number }>;
  /** Agreement between two independent transcriptions, 0..1. Null when only one ran. */
  transcript_agreement: number | null;
}

export interface TranscriptSegment {
  id: string;
  from: number;
  to: number;
  text: string;
}

export interface EvidenceQuote {
  quote: string;
  /** Located in the transcript by code. An unlocated quote never supports a score. */
  verified: boolean;
  segment_id: string | null;
}

export interface CriterionFinding {
  /** Whole grade 0..100, or null when the criterion could not be assessed. */
  score: number | null;
  band: string | null;
  rationale: string;
  evidence: EvidenceQuote[];
  /** For delivery: moments in the audio, in seconds, that the judgement rests on. */
  audio_moments: Array<{ at: number; note: string }>;
  uncertainty: "low" | "medium" | "high";
  /** "audio" for delivery; "transcript" otherwise. Delivery is never judged from a transcript. */
  basis: "audio" | "transcript";
}

export interface CoverageFinding {
  /** Per question of the set: was it addressed, and the evidence. */
  questions: Array<{ addressed: boolean; evidence: EvidenceQuote[]; note: string }>;
  questions_answered: number | null;
  /** Part C: expected elements the answer met, by id. */
  elements_met: string[];
  /** Part C: statements that contradict the clip, in the student's words. */
  inaccuracies: EvidenceQuote[];
}

export interface EvaluationVersions {
  rubric_id: string;
  engine: string;
  prompt: string;
  models: Record<string, string>;
}

export interface EuEvaluationRow {
  id: Uuid;
  response_id: Uuid;
  student_id: Uuid;
  /** 1, 2, ... per response. Earlier runs are kept. */
  run: number;
  /** Hash of everything the evaluation read; the same input is never evaluated twice. */
  input_hash: string;
  versions: EvaluationVersions;
  audio: AudioFindings;
  transcript: TranscriptSegment[];
  coverage: CoverageFinding | null;
  criteria: Record<CriterionKey, CriterionFinding> | null;
  /** Zero conditions the evaluator suspects. They never zero a response on their own. */
  proposed_zero: ZeroConditionKey[];
  /** The second, independent evaluation, when one ran, and whether it agreed. */
  second_pass: { ran: boolean; reason: string; agrees: boolean | null; criteria: Record<CriterionKey, number | null> | null } | null;
  /** The engine's output for this evaluation. */
  score: ResponseScore;
  review_flags: string[];
  created_at: IsoTime;
}

export interface FeedbackPoint {
  /** The learner skill it concerns. */
  skill: string;
  /** One or two sentences, about this answer, never about the person. */
  text: string;
  /** The student's own words this refers to, when there are any. */
  quote: string | null;
}

export interface EuFeedbackRow {
  id: Uuid;
  /** Feedback is per response; a session's feedback is the set of its responses' rows. */
  response_id: Uuid;
  /** The evaluation it was written on, once. Shown only while that evaluation's own result is in force. */
  evaluation_id: Uuid;
  session_id: Uuid;
  student_id: Uuid;
  language: UiLocale;
  /** One or two. */
  strengths: FeedbackPoint[];
  /** At most two. */
  focuses: FeedbackPoint[];
  /** One concrete example in English, when it helps. */
  example: { instead_of: string | null; try: string } | null;
  /** What to do next, and the skill a follow-up session would work on. */
  next_action: { text: string; skill: string };
  versions: { prompt: string; model: string };
  created_at: IsoTime;
}

/** A teacher's decision on an evaluation. Append-only; the evaluation itself never changes. */
export interface EuReviewRow {
  id: Uuid;
  response_id: Uuid;
  evaluation_id: Uuid;
  student_id: Uuid;
  reviewer_id: Uuid;
  /**
   * approved: the evaluation stands. adjusted: the teacher changed grades or
   * facts (a reason is required). assessed: the evaluation carried no score
   * (no automatic assessment ran, or it was withheld) and the teacher graded
   * the answer from the recording. returned: sent back, nothing in force.
   */
  decision: "approved" | "adjusted" | "assessed" | "returned";
  /** The teacher's criterion grades, when adjusted or assessed. Weights are never editable. */
  criteria: Record<CriterionKey, number> | null;
  /** Facts the teacher corrected after listening. */
  facts: { length_seconds?: number; questions_answered?: number; confirmed_zero?: ZeroConditionKey[]; rejected_zero?: ZeroConditionKey[] } | null;
  /** The engine's output for the teacher's grades and facts. */
  score: ResponseScore | null;
  /** Required for "adjusted" and "returned". */
  reason: string | null;
  created_at: IsoTime;
}

/** A school's own assessment with its own scale. Never shown as a COBE score. */
export interface EuSchoolAssessmentRow {
  id: Uuid;
  session_id: Uuid;
  student_id: Uuid;
  teacher_id: Uuid;
  title: string;
  score: number;
  max_score: number;
  comment: string | null;
  created_at: IsoTime;
}

/* ------------------------------------------------------------------ */
/* Learning memory (never read by the evaluator)                       */
/* ------------------------------------------------------------------ */

export interface EuSkillEvidenceRow {
  id: Uuid;
  student_id: Uuid;
  skill: string;
  session_id: Uuid;
  response_id: Uuid | null;
  /** 0..1: how well the skill showed in this piece of evidence. */
  level: number;
  /** 0..1: how much this evidence counts (assistance, novelty of the question, evidence quality). */
  weight: number;
  basis: { source: "evaluation" | "teacher_review" | "session_observation"; assistance: AssistanceLevel; new_question: boolean };
  created_at: IsoTime;
}

export interface SkillEstimate {
  /** 0..1, null until there is enough evidence. */
  estimate: number | null;
  /** Total weight of the evidence behind the estimate. */
  support: number;
  sessions: number;
  updated_at: IsoTime | null;
}

export interface EuLearningProfileRow {
  student_id: Uuid;
  skills: Record<string, SkillEstimate>;
  /** The goal the next practice works on. */
  goal: SessionGoal | null;
  updated_at: IsoTime;
}

/* ------------------------------------------------------------------ */
/* Audit and measurements                                              */
/* ------------------------------------------------------------------ */

export const AUDIT_ACTIONS = [
  "recording.access",
  "review.decide",
  "school_assessment.create",
  "class.create",
  "class.member_add",
  "class.member_remove",
  "accommodation.set",
  "content.review",
  "content.publish",
  "content.disable",
  "project.delete",
  "data.delete",
  "consent.record",
  "consent.withdraw",
  "content.install",
  "evaluation.rerun",
  "review.request",
  "class.update",
  "class.code_reset",
  "content.save",
  "content.playback",
  "voice.grant",
  "content.analyze",
  "voice.record",
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

/** Append-only. */
export interface EuAuditRow {
  id: Uuid;
  at: IsoTime;
  actor_id: Uuid | null;
  actor_role: EuRole | "system";
  action: AuditAction;
  target_type: string;
  target_id: string | null;
  details: Record<string, unknown>;
}

/** Client-side timings of a voice session, for the P50/P95 targets. No audio, no text. */
export interface EuVoiceMetricRow {
  id: Uuid;
  session_id: Uuid;
  student_id: Uuid;
  metric: "connect_ms" | "first_audio_ms" | "response_start_ms" | "reconnects";
  value: number;
  at: IsoTime;
}

/**
 * The sound of one line recorded in advance (`voice/recorded.ts`), apart
 * from its row (`eu_readings`), so that asking "is this line recorded?"
 * never loads the sound.
 */
export interface EuReadingAudioRow {
  id: Uuid;
  /** The clip, base64. */
  audio: string;
}

/**
 * One line recorded in advance in Aria's voice: what a simulation plays in
 * place of the device's voice. It holds no words: a line is found by a hash
 * of its text, so the wording of a set (the confidential bank included)
 * stays in its own table. It names nobody and belongs to no student.
 */
export interface EuReadingRow {
  /** Its sound has the same id (`eu_reading_audio`), written first: a row here always has a sound. */
  id: Uuid;
  /** The recorded voice it belongs to (`RECORDED_VOICE.id`). Lines of another voice are never played. */
  voice: string;
  /** SHA-256 of the line as it is read (`readingKey`). */
  line_hash: string;
  chars: number;
  mime: string;
  bytes: number;
  /** What made the sound: provider, model and voice (`ReadingService.name`). */
  source: string;
  created_at: IsoTime;
}

/** Table name to row type. The store and the migration use exactly these names. */
export interface EuTables {
  eu_students: EuStudentRow;
  eu_classes: EuClassRow;
  eu_class_members: EuClassMemberRow;
  eu_staff: EuStaffRow;
  eu_consents: EuConsentRow;
  eu_guardian_links: EuGuardianLinkRow;
  eu_projects: EuProjectRow;
  eu_question_sets: EuQuestionSetRow;
  eu_videos: EuVideoRow;
  eu_sessions: EuSessionRow;
  eu_responses: EuResponseRow;
  eu_evaluations: EuEvaluationRow;
  eu_feedback: EuFeedbackRow;
  eu_reviews: EuReviewRow;
  eu_school_assessments: EuSchoolAssessmentRow;
  eu_skill_evidence: EuSkillEvidenceRow;
  eu_learning_profiles: EuLearningProfileRow;
  eu_audit_log: EuAuditRow;
  eu_voice_metrics: EuVoiceMetricRow;
  eu_reading_audio: EuReadingAudioRow;
  eu_readings: EuReadingRow;
}
export type EuTable = keyof EuTables;

/** The primary key column of each table. */
export const EU_PRIMARY_KEYS: { [T in EuTable]: keyof EuTables[T] & string } = {
  eu_students: "user_id",
  eu_classes: "id",
  eu_class_members: "id",
  eu_staff: "user_id",
  eu_consents: "id",
  eu_guardian_links: "id",
  eu_projects: "id",
  eu_question_sets: "id",
  eu_videos: "id",
  eu_sessions: "id",
  eu_responses: "id",
  eu_evaluations: "id",
  eu_feedback: "id",
  eu_reviews: "id",
  eu_school_assessments: "id",
  eu_skill_evidence: "id",
  eu_learning_profiles: "student_id",
  eu_audit_log: "id",
  eu_voice_metrics: "id",
  eu_reading_audio: "id",
  eu_readings: "id",
};

/**
 * The column that names the student in each table that holds a student's
 * data. Erasure on request (`EuStore.purgeStudent`) works from this list.
 * The audit log is not in it: its rows stay, and they hold no content.
 */
export const EU_STUDENT_COLUMNS: Partial<Record<EuTable, string>> = {
  eu_students: "user_id",
  eu_class_members: "student_id",
  eu_consents: "student_id",
  eu_guardian_links: "student_id",
  eu_projects: "student_id",
  eu_sessions: "student_id",
  eu_responses: "student_id",
  eu_evaluations: "student_id",
  eu_feedback: "student_id",
  eu_reviews: "student_id",
  eu_school_assessments: "student_id",
  eu_skill_evidence: "student_id",
  eu_learning_profiles: "student_id",
  eu_voice_metrics: "student_id",
};

/** Tables whose rows are never updated or deleted once written. */
export const EU_APPEND_ONLY: readonly EuTable[] = ["eu_evaluations", "eu_reviews", "eu_audit_log", "eu_skill_evidence", "eu_voice_metrics", "eu_consents"];

/**
 * The unique rules besides each primary key, exactly as the migration
 * declares them (`sql-store.test.ts` compares the two). Two rows break a
 * rule when both pass its `where` and every column holds the same non-null
 * value; a null never equals anything, as in Postgres. The in-memory store
 * enforces the same rules, so both stores refuse the same rows.
 */
export const EU_UNIQUE_RULES: ReadonlyArray<{ name: string; table: EuTable; columns: readonly string[]; where?: { column: string; equals: string } }> = [
  { name: "eu_question_sets_key_version", table: "eu_question_sets", columns: ["key", "content_version"] },
  { name: "eu_videos_key_version", table: "eu_videos", columns: ["key", "content_version"] },
  { name: "eu_responses_slot_attempt", table: "eu_responses", columns: ["session_id", "response_key", "attempt"] },
  { name: "eu_evaluations_response_run", table: "eu_evaluations", columns: ["response_id", "run"] },
  { name: "eu_feedback_evaluation", table: "eu_feedback", columns: ["evaluation_id"] },
  { name: "eu_class_members_active", table: "eu_class_members", columns: ["class_id", "student_id"], where: { column: "status", equals: "active" } },
  { name: "eu_classes_join_code", table: "eu_classes", columns: ["join_code_hash"] },
  { name: "eu_guardian_links_token", table: "eu_guardian_links", columns: ["token_hash"] },
  { name: "eu_projects_student", table: "eu_projects", columns: ["student_id"] },
  { name: "eu_readings_voice_line", table: "eu_readings", columns: ["voice", "line_hash"] },
];
