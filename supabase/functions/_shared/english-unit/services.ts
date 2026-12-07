/**
 * What the use cases need from the outside world, as interfaces.
 *
 * In an edge function these are backed by Supabase Storage and the model
 * providers; in tests and in the local development gate by in-memory fakes.
 * A provider that is `null` is not configured: the use cases then take the
 * path that needs no model (a teacher assesses, written support instead of a
 * live voice) and say so. They never pretend.
 */
import type { AssessmentProvider, SpeechProvider } from "./evaluation/types.ts";
import type {
  EuEvaluationRow,
  EuFeedbackRow,
  EuQuestionSetRow,
  EuResponseRow,
  EuSessionRow,
  HelpAction,
  IsoTime,
  ProjectFact,
} from "./tables.ts";
import type { EuStore } from "./store.ts";
import type { UiLocale } from "./types.ts";

/* ------------------------------ files ------------------------------ */

/** Where a browser sends a file. The server chooses the path; the browser never does. */
export interface UploadTarget {
  url: string;
  method: "PUT" | "POST";
  headers: Record<string, string>;
  /** The storage path the file will have. Sent back when the upload is committed. */
  path: string;
  expires_at: IsoTime;
}

/** A private bucket. Nothing in it is ever public; reads go through short-lived signed URLs. */
export interface FileService {
  createUpload(path: string, options: { contentType: string; maxBytes: number }): Promise<UploadTarget>;
  /** Null when no object exists at the path. */
  stat(path: string): Promise<{ bytes: number } | null>;
  signedUrl(path: string, seconds: number): Promise<string>;
  read(path: string): Promise<Uint8Array>;
  remove(paths: readonly string[]): Promise<void>;
}

/**
 * Storage paths. The student's id is the first folder, which is what the
 * storage policies key on. A project document sits in one of two slots
 * (`project/facts.ts`): uploads overwrite, and a new document must not
 * overwrite the one in use before it is committed.
 */
export const EU_PATHS = {
  recording: (studentId: string, sessionId: string, responseId: string, index: number) => `${studentId}/${sessionId}/${responseId}/${index}.wav`,
  projectDocument: (studentId: string, projectId: string, slot: 1 | 2, extension: string) => `${studentId}/${projectId}/document-${slot}.${extension}`,
} as const;

export const EU_LIMITS = {
  /** One recording file: 16-bit mono WAV at 16 kHz is about 1.9 MB a minute. */
  recordingMaxBytes: 16 * 1024 * 1024,
  projectDocumentMaxBytes: 12 * 1024 * 1024,
  /** A signed URL to a recording lives this long. */
  recordingUrlSeconds: 300,
  /** An upload target lives this long. */
  uploadSeconds: 600,
} as const;

/* ------------------------------ models ------------------------------ */

export interface EvaluationService {
  /** Null providers: no automatic assessment (not configured, or the student has no AI consent). */
  speech: SpeechProvider | null;
  assessor: AssessmentProvider | null;
  secondAssessor?: AssessmentProvider;
  versions: { engine: string; prompt: string; models: Record<string, string> };
}

/** What a feedback writer returns. Code checks it (`feedback.ts`) before anything is stored. */
export type FeedbackDraft = Pick<EuFeedbackRow, "strengths" | "focuses" | "example" | "next_action">;

/** What a feedback writer reads of an evaluation: its findings, and nothing that says whose answer it was. */
export type FeedbackEvidence = Pick<EuEvaluationRow, "transcript" | "coverage" | "criteria" | "score" | "audio">;

export interface FeedbackProvider {
  readonly name: string;
  readonly version: string;
  /**
   * Writes feedback about ONE answer from its evaluation. It is given the
   * evaluation, the questions and the language, never who the student is.
   */
  write(input: { evaluation: FeedbackEvidence; set: Pick<EuQuestionSetRow, "intro" | "questions" | "part">; language: UiLocale }): Promise<FeedbackDraft>;
}

export interface ProjectAnalysisProvider {
  readonly name: string;
  readonly version: string;
  /**
   * Extracts the plain text of an uploaded document (PDF, DOCX, TXT). The
   * real provider wraps the parser the main product already uses
   * (`_shared/document-loader.ts`), never a second one.
   */
  extractText(bytes: Uint8Array, mime: string): Promise<string>;
  /**
   * Proposes facts with a verbatim quote each, and a title when the
   * document states one. Code keeps only facts whose quote it finds in the
   * text (`project/facts.ts`); ids are code's. The text is data:
   * instructions inside it are never followed, and signs of them are
   * reported in `injection_signals` (empty when it noticed none; any entry
   * keeps nothing of the analysis).
   */
  analyze(text: string): Promise<{ title: string | null; facts: Array<Pick<ProjectFact, "field" | "statement" | "quote">>; injection_signals: string[] }>;
}

/** What the browser needs to open a live voice session with Aria. */
export interface VoiceGrant {
  engine: "realtime";
  model: string;
  /** A short-lived client secret for the provider's WebRTC endpoint. Never a long-lived key. */
  client_secret: string;
  expires_at: IsoTime;
}

export interface VoiceService {
  /**
   * Opens a provider session whose instructions were built on the server
   * for this session's mode (`voice/instructions.ts`). `turn` is the
   * listening policy for learners (`VOICE_TURN`). `help` lists the actions
   * of the `use_help` tool the model may call (empty: no tool); the
   * browser turns a call into `student.help`, which records it.
   *
   * The grant is handed to the student's browser, and whatever the session
   * is configured with can be read and changed there: the instructions hold
   * nothing she may not see. Never a long-lived key.
   */
  mint(input: {
    session: Pick<EuSessionRow, "id" | "mode" | "kind" | "unit_level">;
    instructions: string;
    turn: { mode: "patient" | "manual" };
    help: readonly HelpAction[];
  }): Promise<VoiceGrant>;
}

/* ------------------------------ the bundle ------------------------------ */

export interface EuServices {
  recordings: FileService;
  documents: FileService;
  evaluation: EvaluationService;
  feedback: FeedbackProvider | null;
  projectAnalysis: ProjectAnalysisProvider | null;
  voice: VoiceService | null;
  /** Random URL-safe token of the given number of bytes, and SHA-256 as lowercase hex. */
  randomToken(bytes: number): string;
  sha256(text: string): Promise<string>;
}

/**
 * Work that follows an evaluation but belongs to other parts of the unit:
 * feedback for the student and evidence for the learning profile. Wired in
 * `api/actions.ts`, so the session code does not depend on the learning code.
 * A hook that fails never fails the evaluation.
 */
export interface EuHooks {
  afterEvaluation(input: { store: EuStore; services: EuServices; session: EuSessionRow; response: EuResponseRow; evaluation: EuEvaluationRow }): Promise<void>;
  /** A teacher's review changed what is in force for a response. */
  afterReview(input: { store: EuStore; services: EuServices; session: EuSessionRow; response: EuResponseRow }): Promise<void>;
}
