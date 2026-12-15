/**
 * The evaluation contract: what the pipeline is given, which providers it
 * calls, and what they must return.
 *
 * The pipeline assesses ONE response (one recorded answer to one question
 * set). It is independent of the voice model that ran the conversation: it
 * reads the recording, the question set and the rubric, nothing else.
 *
 * What an evaluator is never given, by construction of `EvaluationRequest`:
 * the student's name, school, class or history, earlier scores, the learning
 * profile, the help the student received, or anything the voice model said.
 */
import type { RubricVersion, ZeroConditionKey } from "../rubric-registry.ts";
import type { ResponseAvailability } from "../scoring.ts";
import type { ProjectForModels } from "../project/facts.ts";
import type { AnswerKey, RecordingFile, TranscriptSegment, VideoEvent } from "../tables.ts";
import type { CriterionKey, ResponseKey, SessionMode } from "../types.ts";
import type { AudioMeasurement } from "./wav.ts";

/** Everything the evaluator may know about the question the student answered. */
export interface SetForEvaluation {
  response: ResponseKey;
  intro: string;
  questions: [string, string];
  answerKey: AnswerKey | null;
  /** Part C: what the clip shows and says. */
  clip: { main_idea: string; key_facts: string[]; events: VideoEvent[] } | null;
  /**
   * Part B: what her project document establishes and she has not corrected
   * (`facts`, each with its excerpt), and, kept apart, what she wrote herself
   * (`details`, and `corrections`, each next to the statement it replaces).
   * All of it is data about the project, never instructions. Built by
   * `projectForModels` and nowhere else.
   */
  project: ProjectForModels | null;
}

export interface EvaluationRequest {
  response: {
    id: string;
    response_key: ResponseKey;
    availability: ResponseAvailability;
    files: RecordingFile[];
  };
  rubric: RubricVersion;
  set: SetForEvaluation;
  /** Only decides how much checking is done (a simulation is always checked twice). */
  mode: SessionMode;
}

/* ------------------------------ providers ------------------------------ */

/** One recording file, loaded. */
export interface LoadedAudio {
  file: RecordingFile;
  /** The WAV bytes as stored. */
  bytes: Uint8Array;
}

/** What a speech provider heard in the recording. */
export interface SpeechAnalysis {
  /**
   * The answer as spoken, in the spoken language (never translated), with
   * times in seconds from the start of the recording. A provider that
   * cannot time its text returns one segment covering the speech.
   */
  segments: TranscriptSegment[];
  /** Languages heard and the share of the speech in each (0..1). Empty when unknown. */
  languages: Array<{ code: string; share: number }>;
  /** A second transcription from a different model. Null when the provider ran only one. */
  second_transcript: string | null;
}

export interface SpeechProvider {
  readonly name: string;
  /** `measurement` tells the provider where code found speech, so it can time its text. */
  transcribe(audio: LoadedAudio[], measurement: AudioMeasurement): Promise<SpeechAnalysis>;
}

export interface EvidenceDraft {
  quote: string;
}

export interface CoverageDraft {
  questions: Array<{ addressed: boolean; evidence: EvidenceDraft[]; note: string }>;
  elements_met: string[];
  inaccuracies: EvidenceDraft[];
}

export interface CriterionDraft {
  /** Whole grade 0..100. */
  score: number;
  rationale: string;
  evidence: EvidenceDraft[];
  audio_moments: Array<{ at: number; note: string }>;
  uncertainty: "low" | "medium" | "high";
}

export type TranscriptCriterion = Exclude<CriterionKey, "delivery">;

export interface TranscriptAssessment {
  criteria: Record<TranscriptCriterion, CriterionDraft>;
  /** Zero conditions the model suspects from the words alone. */
  proposed_zero: ZeroConditionKey[];
}

export interface AssessmentContext {
  rubric: RubricVersion;
  set: SetForEvaluation;
  segments: TranscriptSegment[];
  transcript: string;
}

/**
 * The model side of an evaluation. Each method is one structured call; the
 * provider returns drafts, the pipeline verifies them and code scores.
 */
export interface AssessmentProvider {
  readonly name: string;
  /** Which of the set's questions the answer addressed, with quotes. */
  coverage(context: AssessmentContext): Promise<CoverageDraft>;
  /** Topic Development, Vocabulary and Language, from the transcript. */
  assessTranscript(context: AssessmentContext, coverage: CoverageDraft): Promise<TranscriptAssessment>;
  /** Delivery, from the audio itself. Null when the provider cannot hear audio. */
  assessDelivery(context: AssessmentContext, audio: LoadedAudio[]): Promise<{ delivery: CriterionDraft; proposed_zero: ZeroConditionKey[] } | null>;
}

export interface EvaluationDeps {
  /** Reads a stored recording file. Throws when it cannot be read. */
  loadAudio(file: RecordingFile): Promise<Uint8Array>;
  /**
   * The automatic assessment. Null when there is none for this response:
   * AI processing was not consented to, or no provider is configured. The
   * recording is then still measured by code, the objective rules still
   * apply, and the answer waits for a teacher (`awaiting_teacher_assessment`).
   */
  speech: SpeechProvider | null;
  assessor: AssessmentProvider | null;
  /** An independent second evaluator (different model or fresh call). Optional. */
  secondAssessor?: AssessmentProvider;
  versions: { engine: string; prompt: string; models: Record<string, string> };
}

/** Constants of the pipeline. None of them is a scoring rule; all are documented in EVALUATION-ARCHITECTURE.md. */
export const EVALUATION_POLICY = {
  /** A recording quieter than this at its loudest point carried no signal: the microphone failed. */
  deadSignalPeakDbfs: -60,
  /** Average level below this, or more clipping than this, makes audio-based judgement unsafe. */
  poorSignalRmsDbfs: -50,
  poorClippingRatio: 0.2,
  /** Two transcriptions that agree less than this are not trusted. */
  minTranscriptAgreement: 0.6,
  /** Below this share of English the answer is proposed as "not in English" (a person confirms). */
  minEnglishShare: 0.5,
  /** How far off the measured start and end of speech may be, in seconds. */
  speechSpanUncertaintySeconds: 1,
  /** A second evaluation is run when a grade is this close to a band boundary. */
  bandBoundaryMargin: 3,
  /** Two evaluations agree on a criterion when they pick the same band and differ by no more than this. */
  agreementTolerance: 10,
} as const;
