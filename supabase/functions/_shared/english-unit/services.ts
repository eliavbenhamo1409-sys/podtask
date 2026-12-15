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
  EuVideoRow,
  HelpAction,
  IsoTime,
  ProjectFact,
  VideoEvent,
  VideoVocabularyItem,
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

/* ------------------------------ clip analysis ------------------------------ */

/**
 * What a model is asked to analyse: where a clip plays from and the part of
 * it a student is shown. Never the clip itself: nothing is downloaded,
 * copied or uploaded to our servers. The adapter has the model reach the
 * video where it lives, and only a clip whose record claims rights that
 * allow playing it (`embed_only`, `licensed`) is ever sent.
 */
export interface VideoAnalysisRequest {
  provider: EuVideoRow["provider"];
  /** The provider's id for the video (a YouTube id), or the storage path of a licensed private file. */
  provider_ref: string;
  source_url: string;
  rights_status: "embed_only" | "licensed";
  /** The part a student is shown, in seconds. Every time the draft gives lies inside it. */
  window: { from: number; to: number };
}

/**
 * A model's draft analysis of one clip, in the record's own fields. Code
 * checks it before anything is stored (`usecases/content-analysis.ts`), and
 * a person checks every line against the video before it is approved.
 */
export interface VideoAnalysisDraft {
  /** What is seen and what is said, moment by moment. `spoken` says briefly, in the model's words, what is said: never a transcript. */
  events: VideoEvent[];
  visual_summary: string;
  spoken_summary: string;
  main_idea: string;
  key_facts: string[];
  vocabulary: VideoVocabularyItem[];
  /** What the model could not establish (a moment it could not hear, text too small to read). */
  limitations: string[];
  /**
   * Signs of instructions inside the clip: spoken, shown on screen or in
   * the captions. What a clip says is data and is never followed; any entry
   * keeps nothing of the draft.
   */
  injection_signals: string[];
  /**
   * What the model was given, set by the adapter from the request it sent,
   * never from what the model says it perceived. Frames are required, and
   * the sound: the audio track, or failing that the captions. A transcript
   * alone is never an analysis.
   */
  inputs: { frames: boolean; audio: boolean; captions: boolean };
}

export interface VideoAnalysisProvider {
  readonly name: string;
  /** The model, as the clip's analysis record names it. */
  readonly model: string;
  /** The version of the prompt the model is asked with. */
  readonly prompt_version: string;
  /**
   * Watches and listens to the part of the clip a student is shown, and
   * drafts its analysis. Facts only from the clip: nothing it does not show
   * or say, and a moment the model is unsure of goes into `limitations`
   * rather than into the facts.
   */
  analyze(request: VideoAnalysisRequest): Promise<VideoAnalysisDraft>;
}

/** What the browser needs to open a live voice session with Aria, by engine. */
export type VoiceGrant = RealtimeVoiceGrant | LiveVoiceGrant;
export type VoiceEngine = VoiceGrant["engine"];

/** A Realtime session: the browser connects with a short-lived client secret. */
export interface RealtimeVoiceGrant {
  engine: "realtime";
  model: string;
  /** A short-lived client secret for the provider's WebRTC endpoint. Never a long-lived key. */
  client_secret: string;
  expires_at: IsoTime;
}

/**
 * A GPT-Live session: the server already exchanged the browser's WebRTC
 * offer with the provider. No secret reaches the browser, only the
 * provider's answer to its offer; the connection it opens is the session.
 */
export interface LiveVoiceGrant {
  engine: "live";
  model: string;
  /** The provider's id for the session. */
  session_id: string;
  /** The provider's SDP answer to the browser's offer. */
  sdp: string;
}

export interface VoiceService {
  /** Which engine this service opens. A Live session needs the browser's offer before it is opened. */
  readonly engine: VoiceEngine;
  /**
   * Opens a provider session whose instructions were built on the server
   * for this session's mode (`voice/instructions.ts`). `turn` is the
   * listening policy for learners (`VOICE_TURN`). `help` lists the actions
   * of the `use_help` tool the model may call (empty: no tool); the
   * browser turns a call into `student.help`, which records it.
   *
   * For a Live session `backend` is the prompt of the model behind the
   * voice (it holds the tools), `greeting` the line that opens
   * the conversation, and `offer` the browser's WebRTC offer. `choice`
   * says a set is still to be chosen: the backend is then given the
   * `choose_set` tool too, and the browser turns a call into what the
   * screen's own buttons do (`student.set_choose`, `student.set_swap`).
   * `safety_id` is a one-way hash that lets the provider tell one
   * student's requests from another's, never who she is.
   *
   * Whatever the session is configured with can reach the student's
   * browser: the instructions hold nothing she may not see. Never a
   * long-lived key.
   */
  mint(input: {
    session: Pick<EuSessionRow, "id" | "mode" | "kind" | "unit_level">;
    instructions: string;
    backend: string | null;
    greeting: string | null;
    offer: string | null;
    safety_id: string;
    turn: { mode: "patient" | "manual" };
    help: readonly HelpAction[];
    choice: boolean;
  }): Promise<VoiceGrant>;
}

/**
 * Reads one fixed line aloud in a natural voice, word for word: a speech
 * synthesis, never a generative model that could change the words. It is
 * given the line and nothing about the student. The browser checks the
 * clip's text against its own line and falls back to the device voice
 * when anything differs or fails.
 */
export interface ReadingService {
  /** The provider, model and voice, for the record. */
  readonly name: string;
  read(text: string): Promise<{ audio: Uint8Array; mime: string }>;
}

/* ------------------------------ the bundle ------------------------------ */

export interface EuServices {
  recordings: FileService;
  documents: FileService;
  evaluation: EvaluationService;
  feedback: FeedbackProvider | null;
  projectAnalysis: ProjectAnalysisProvider | null;
  /** Drafts a clip's analysis for an editor (`content.video_analyze`). No provider is wired yet: a person writes every analysis. */
  videoAnalysis: VideoAnalysisProvider | null;
  voice: VoiceService | null;
  /** Reads a step's fixed lines in a natural voice (`student.read_aloud`). Null: the device voice reads them. */
  reading: ReadingService | null;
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
