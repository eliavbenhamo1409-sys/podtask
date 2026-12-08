/**
 * How each `eu_*` table is stored in Postgres, column by column.
 *
 * `tables.ts` says what a row is; this file says how the SQL store reads and
 * writes it: the column's kind (and so its cast), whether it may be null,
 * and, for a closed set of values, which ones. The type below makes the
 * compiler refuse a table or a column that `tables.ts` has and this file
 * does not (or the other way round), and a closed set that leaves a value
 * out. The migration has the same columns and checks; a test compares the
 * live database with this file.
 */
import { AUDIT_ACTIONS, type EuTable, type EuTables } from "./tables.ts";

export type ColumnKind = "uuid" | "text" | "int" | "float" | "bool" | "time" | "json";

export interface ColumnSpec {
  kind: ColumnKind;
  nullable: boolean;
  /** A closed set of values (a CHECK in the migration). */
  values?: readonly (string | number)[];
  /** The column names a user (`auth.users`); the row goes when the account goes. */
  user?: true;
}

type Columns<R> = { [C in keyof R]-?: ColumnSpec };

/** Every value of a union, and nothing else: leaving one out does not compile. */
function oneOf<U extends string | number>() {
  return <const A extends readonly U[]>(values: A & ([U] extends [A[number]] ? unknown : { missing: Exclude<U, A[number]> })): readonly (string | number)[] => values;
}

const col = (kind: ColumnKind, more: Partial<ColumnSpec> = {}): ColumnSpec => ({ kind, nullable: false, ...more });
const maybe = (kind: ColumnKind, more: Partial<ColumnSpec> = {}): ColumnSpec => ({ kind, nullable: true, ...more });
const userId = (): ColumnSpec => ({ kind: "uuid", nullable: false, user: true });

type Row<T extends EuTable> = EuTables[T];
const LEVEL = oneOf<Row<"eu_students">["unit_level"]>()([4, 5]);
const GRADE = oneOf<NonNullable<Row<"eu_students">["grade"]>>()([10, 11, 12]);
const LOCALE = oneOf<Row<"eu_students">["ui_language"]>()(["he", "en"]);
const BANK = oneOf<Row<"eu_question_sets">["bank"]>()(["practice", "confidential"]);
const REVIEW = oneOf<Row<"eu_question_sets">["review_status"]>()(["ai_draft", "in_review", "approved", "rejected"]);
const PUBLICATION = oneOf<Row<"eu_question_sets">["publication_status"]>()(["draft", "published", "disabled"]);

export const EU_SCHEMA: { [T in EuTable]: Columns<EuTables[T]> } = {
  eu_students: {
    user_id: userId(),
    institution_id: maybe("uuid"),
    grade: maybe("int", { values: GRADE }),
    unit_level: col("int", { values: LEVEL }),
    ui_language: col("text", { values: LOCALE }),
    feedback_language: col("text", { values: LOCALE }),
    onboarded_at: maybe("time"),
    accommodations: col("json"),
    created_at: col("time"),
    updated_at: col("time"),
  },
  eu_classes: {
    id: col("uuid"),
    institution_id: col("uuid"),
    teacher_id: userId(),
    name: col("text"),
    unit_level: col("int", { values: LEVEL }),
    grade: maybe("int", { values: GRADE }),
    join_code_hash: maybe("text"),
    status: col("text", { values: oneOf<Row<"eu_classes">["status"]>()(["active", "archived"]) }),
    created_at: col("time"),
    updated_at: col("time"),
  },
  eu_class_members: {
    id: col("uuid"),
    class_id: col("uuid"),
    student_id: userId(),
    status: col("text", { values: oneOf<Row<"eu_class_members">["status"]>()(["active", "removed"]) }),
    joined_at: col("time"),
    removed_at: maybe("time"),
  },
  eu_staff: {
    user_id: userId(),
    role: col("text", { values: oneOf<Row<"eu_staff">["role"]>()(["content_admin", "eu_admin"]) }),
    granted_by: maybe("uuid"),
    granted_at: col("time"),
  },
  eu_consents: {
    id: col("uuid"),
    student_id: userId(),
    scope: col("text", { values: oneOf<Row<"eu_consents">["scope"]>()(["notice", "ai_processing"]) }),
    decision: col("text", { values: oneOf<Row<"eu_consents">["decision"]>()(["granted", "withdrawn"]) }),
    basis: col("text", { values: oneOf<Row<"eu_consents">["basis"]>()(["student", "guardian", "school", "staff"]) }),
    notice_version: col("text"),
    recorded_by: maybe("uuid"),
    evidence: col("json"),
    created_at: col("time"),
  },
  eu_guardian_links: {
    id: col("uuid"),
    student_id: userId(),
    token_hash: col("text"),
    expires_at: col("time"),
    used_at: maybe("time"),
    created_at: col("time"),
  },
  eu_projects: {
    id: col("uuid"),
    student_id: userId(),
    title: col("text"),
    details: col("json"),
    document_path: maybe("text"),
    document_name: maybe("text"),
    analysis_status: col("text", { values: oneOf<Row<"eu_projects">["analysis_status"]>()(["none", "pending", "ready", "failed", "flagged"]) }),
    facts: col("json"),
    analysis_meta: maybe("json"),
    corrections: col("json"),
    created_at: col("time"),
    updated_at: col("time"),
  },
  eu_question_sets: {
    id: col("uuid"),
    key: col("text"),
    part: col("text", { values: oneOf<Row<"eu_question_sets">["part"]>()(["A", "B", "C"]) }),
    set_no: maybe("int", { values: oneOf<NonNullable<Row<"eu_question_sets">["set_no"]>>()([1, 2]) }),
    video_id: maybe("uuid"),
    levels: col("json"),
    topic: col("text"),
    skills: col("json"),
    intro: col("text"),
    questions: col("json"),
    keywords: maybe("json"),
    answer_key: maybe("json"),
    support: maybe("json"),
    sensitive: col("bool"),
    bank: col("text", { values: BANK }),
    origin: col("text", { values: oneOf<Row<"eu_question_sets">["origin"]>()(["builtin", "authored", "ai_generated"]) }),
    review_status: col("text", { values: REVIEW }),
    publication_status: col("text", { values: PUBLICATION }),
    content_version: col("int"),
    created_by: maybe("uuid"),
    reviewed_by: maybe("uuid"),
    reviewed_at: maybe("time"),
    created_at: col("time"),
    updated_at: col("time"),
  },
  eu_videos: {
    id: col("uuid"),
    key: col("text"),
    title: col("text"),
    source_url: col("text"),
    provider: col("text", { values: oneOf<Row<"eu_videos">["provider"]>()(["youtube", "private"]) }),
    provider_ref: col("text"),
    creator: col("text"),
    rights_status: col("text", { values: oneOf<Row<"eu_videos">["rights_status"]>()(["embed_only", "licensed", "unverified", "not_permitted"]) }),
    rights_notes: col("text"),
    official_reference: maybe("text"),
    duration_seconds: maybe("float"),
    playback_start: col("float"),
    playback_end: maybe("float"),
    cefr_level: maybe("text", { values: oneOf<NonNullable<Row<"eu_videos">["cefr_level"]>>()(["A2", "B1", "B2"]) }),
    levels: col("json"),
    transcript: maybe("text"),
    transcript_status: col("text", { values: oneOf<Row<"eu_videos">["transcript_status"]>()(["not_stored", "stored_with_permission", "own_recording"]) }),
    events: col("json"),
    visual_summary: col("text"),
    spoken_summary: col("text"),
    main_idea: col("text"),
    key_facts: col("json"),
    vocabulary: col("json"),
    analysis_meta: maybe("json"),
    availability: maybe("json"),
    bank: col("text", { values: BANK }),
    review_status: col("text", { values: REVIEW }),
    publication_status: col("text", { values: PUBLICATION }),
    content_version: col("int"),
    created_by: maybe("uuid"),
    reviewed_by: maybe("uuid"),
    reviewed_at: maybe("time"),
    created_at: col("time"),
    updated_at: col("time"),
  },
  eu_sessions: {
    id: col("uuid"),
    student_id: userId(),
    mode: col("text", { values: oneOf<Row<"eu_sessions">["mode"]>()(["learning", "practice", "exam"]) }),
    kind: col("text", { values: oneOf<Row<"eu_sessions">["kind"]>()(["intro", "part", "focus", "simulation"]) }),
    unit_level: col("int", { values: LEVEL }),
    rubric_id: col("text"),
    form: col("json"),
    goal: maybe("json"),
    status: col("text", { values: oneOf<Row<"eu_sessions">["status"]>()(["created", "active", "completed", "abandoned", "interrupted"]) }),
    voice_engine: col("text", { values: oneOf<Row<"eu_sessions">["voice_engine"]>()(["realtime", "live", "none"]) }),
    time_limit_seconds: maybe("float"),
    started_at: maybe("time"),
    ended_at: maybe("time"),
    created_at: col("time"),
  },
  eu_responses: {
    id: col("uuid"),
    session_id: col("uuid"),
    student_id: userId(),
    response_key: col("text", { values: oneOf<Row<"eu_responses">["response_key"]>()(["A", "B", "C1", "C2"]) }),
    question_set_id: col("uuid"),
    content_version: col("int"),
    attempt: col("int"),
    files: col("json"),
    signal: maybe("json"),
    assistance: col("json"),
    log: col("json"),
    availability: col("text", { values: oneOf<Row<"eu_responses">["availability"]>()(["recorded", "missing", "technical_failure", "content_unavailable"]) }),
    review_requested: maybe("json"),
    status: col("text", { values: oneOf<Row<"eu_responses">["status"]>()(["open", "submitted", "evaluating", "evaluated", "needs_review", "not_assessed"]) }),
    claimed_at: maybe("time"),
    current_evaluation_id: maybe("uuid"),
    created_at: col("time"),
    submitted_at: maybe("time"),
  },
  eu_evaluations: {
    id: col("uuid"),
    response_id: col("uuid"),
    student_id: userId(),
    run: col("int"),
    input_hash: col("text"),
    versions: col("json"),
    audio: col("json"),
    transcript: col("json"),
    coverage: maybe("json"),
    criteria: maybe("json"),
    proposed_zero: col("json"),
    second_pass: maybe("json"),
    score: col("json"),
    review_flags: col("json"),
    created_at: col("time"),
  },
  eu_feedback: {
    id: col("uuid"),
    response_id: col("uuid"),
    evaluation_id: col("uuid"),
    session_id: col("uuid"),
    student_id: userId(),
    language: col("text", { values: LOCALE }),
    strengths: col("json"),
    focuses: col("json"),
    example: maybe("json"),
    next_action: col("json"),
    versions: col("json"),
    created_at: col("time"),
  },
  eu_reviews: {
    id: col("uuid"),
    response_id: col("uuid"),
    evaluation_id: col("uuid"),
    student_id: userId(),
    reviewer_id: col("uuid"),
    decision: col("text", { values: oneOf<Row<"eu_reviews">["decision"]>()(["approved", "adjusted", "assessed", "returned"]) }),
    criteria: maybe("json"),
    facts: maybe("json"),
    score: maybe("json"),
    reason: maybe("text"),
    created_at: col("time"),
  },
  eu_school_assessments: {
    id: col("uuid"),
    session_id: col("uuid"),
    student_id: userId(),
    teacher_id: col("uuid"),
    title: col("text"),
    score: col("float"),
    max_score: col("float"),
    comment: maybe("text"),
    created_at: col("time"),
  },
  eu_skill_evidence: {
    id: col("uuid"),
    student_id: userId(),
    skill: col("text"),
    session_id: col("uuid"),
    response_id: maybe("uuid"),
    level: col("float"),
    weight: col("float"),
    basis: col("json"),
    created_at: col("time"),
  },
  eu_learning_profiles: {
    student_id: userId(),
    skills: col("json"),
    goal: maybe("json"),
    updated_at: col("time"),
  },
  eu_audit_log: {
    id: col("uuid"),
    at: col("time"),
    actor_id: maybe("uuid"),
    actor_role: col("text", { values: oneOf<Row<"eu_audit_log">["actor_role"]>()(["student", "teacher", "content_admin", "eu_admin", "system"]) }),
    action: col("text", { values: oneOf<Row<"eu_audit_log">["action"]>()(AUDIT_ACTIONS) }),
    target_type: col("text"),
    target_id: maybe("text"),
    details: col("json"),
  },
  eu_voice_metrics: {
    id: col("uuid"),
    session_id: col("uuid"),
    student_id: userId(),
    metric: col("text", { values: oneOf<Row<"eu_voice_metrics">["metric"]>()(["connect_ms", "first_audio_ms", "response_start_ms", "reconnects"]) }),
    value: col("float"),
    at: col("time"),
  },
  eu_reading_audio: {
    id: col("uuid"),
    audio: col("text"),
  },
  eu_readings: {
    id: col("uuid"),
    voice: col("text"),
    line_hash: col("text"),
    chars: col("int"),
    mime: col("text"),
    bytes: col("int"),
    source: col("text"),
    created_at: col("time"),
  },
};

/** The Postgres type of each kind, as the migration declares it and as a parameter is cast. */
export const SQL_TYPE: Record<ColumnKind, string> = {
  uuid: "uuid",
  text: "text",
  int: "integer",
  float: "double precision",
  bool: "boolean",
  time: "timestamp with time zone",
  json: "jsonb",
};

/**
 * Children before parents: the order in which a student's rows can be
 * deleted without a cascade doing it first (so that every table's count is
 * its own), and the order the erasure function in the migration follows.
 */
export const EU_DELETE_ORDER: readonly EuTable[] = [
  "eu_voice_metrics",
  "eu_skill_evidence",
  "eu_school_assessments",
  "eu_reviews",
  "eu_feedback",
  "eu_evaluations",
  "eu_responses",
  "eu_sessions",
  "eu_learning_profiles",
  "eu_projects",
  "eu_guardian_links",
  "eu_consents",
  "eu_class_members",
  "eu_students",
];
