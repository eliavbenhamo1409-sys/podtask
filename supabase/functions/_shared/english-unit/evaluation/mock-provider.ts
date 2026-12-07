/**
 * Scripted providers and synthetic recordings, for tests, the calibration
 * bench and the local development gate. Nothing here judges anything: a
 * scripted assessor returns exactly what it was given, so a test states
 * what a model said and checks what the pipeline does with it.
 */
import type { ZeroConditionKey } from "../rubric-registry.ts";
import type { FeedbackDraft, FeedbackProvider } from "../services.ts";
import type { TranscriptSegment } from "../tables.ts";
import type {
  AssessmentProvider,
  CoverageDraft,
  CriterionDraft,
  SpeechAnalysis,
  SpeechProvider,
  TranscriptAssessment,
  TranscriptCriterion,
} from "./types.ts";
import { encodeWav } from "./wav.ts";

export interface SynthOptions {
  /** Length of the recording in seconds. */
  seconds: number;
  /** Stretches of "speech" (a tone), as [from, to] in seconds. */
  speech: Array<[number, number]>;
  sampleRate?: number;
  /** Amplitude of the speech, 0..1. */
  level?: number;
  /** Amplitude of the room noise between speech, 0..1. Zero gives digital silence. */
  noise?: number;
}

/** A WAV recording with tone bursts where speech should be and faint noise elsewhere. Deterministic. */
export function synthRecording(options: SynthOptions): Uint8Array {
  const rate = options.sampleRate ?? 8000;
  const level = options.level ?? 0.3;
  const noise = options.noise ?? 0.002;
  const samples = new Float32Array(Math.round(options.seconds * rate));
  let seed = 1234567;
  const random = () => {
    seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
  for (let i = 0; i < samples.length; i++) {
    const t = i / rate;
    const speaking = options.speech.some(([from, to]) => t >= from && t < to);
    samples[i] = speaking ? level * Math.sin(2 * Math.PI * 220 * t) : noise * (random() * 2 - 1);
  }
  return encodeWav(samples, rate);
}

export interface SpeechScript {
  /** The words of the answer. Timed over the detected speech when no times are given. */
  text: string;
  segments?: TranscriptSegment[];
  languages?: Array<{ code: string; share: number }>;
  /** What a second, independent transcription returned. Defaults to the same words. */
  second_transcript?: string | null;
}

export function scriptedSpeech(script: SpeechScript): SpeechProvider {
  return {
    name: "scripted-speech",
    async transcribe(_audio, measurement): Promise<SpeechAnalysis> {
      const first = measurement.speech[0]?.from ?? 0;
      const last = measurement.speech[measurement.speech.length - 1]?.to ?? measurement.recorded_seconds;
      const segments = script.segments ?? splitIntoSegments(script.text, first, last);
      return {
        segments,
        languages: script.languages ?? [{ code: "en", share: 1 }],
        second_transcript: script.second_transcript === undefined ? script.text : script.second_transcript,
      };
    },
  };
}

/** Splits a text into sentence segments spread evenly over a time span. */
export function splitIntoSegments(text: string, from: number, to: number): TranscriptSegment[] {
  const sentences = text
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (sentences.length === 0) return [];
  const step = (to - from) / sentences.length;
  return sentences.map((sentence, i) => ({ id: `s${i + 1}`, from: from + i * step, to: from + (i + 1) * step, text: sentence }));
}

export interface AssessorScript {
  coverage: CoverageDraft;
  criteria: Record<TranscriptCriterion, CriterionDraft>;
  /** Null: this assessor cannot hear audio. */
  delivery: CriterionDraft | null;
  proposed_zero?: ZeroConditionKey[];
}

export interface ScriptedAssessor extends AssessmentProvider {
  /** How many times each method was called. */
  readonly calls: { coverage: number; transcript: number; delivery: number };
}

export function scriptedAssessor(script: AssessorScript, name = "scripted-assessor"): ScriptedAssessor {
  const calls = { coverage: 0, transcript: 0, delivery: 0 };
  return {
    name,
    calls,
    async coverage() {
      calls.coverage += 1;
      return structuredClone(script.coverage);
    },
    async assessTranscript(): Promise<TranscriptAssessment> {
      calls.transcript += 1;
      return { criteria: structuredClone(script.criteria), proposed_zero: script.proposed_zero ?? [] };
    },
    async assessDelivery() {
      calls.delivery += 1;
      return script.delivery ? { delivery: structuredClone(script.delivery), proposed_zero: [] } : null;
    },
  };
}

export interface ScriptedFeedback extends FeedbackProvider {
  /** Every input the writer was given, in order. */
  readonly inputs: Array<Parameters<FeedbackProvider["write"]>[0]>;
}

/** A feedback writer that returns the given draft (or what the function makes of the input), as a model would. */
export function scriptedFeedback(draft: unknown | ((input: Parameters<FeedbackProvider["write"]>[0]) => unknown), name = "scripted-feedback"): ScriptedFeedback {
  const inputs: Array<Parameters<FeedbackProvider["write"]>[0]> = [];
  return {
    name,
    version: "scripted-1",
    inputs,
    async write(input) {
      inputs.push(structuredClone(input));
      // What a model returns is unchecked data: the draft is handed over as it is, malformed or not.
      return structuredClone(typeof draft === "function" ? (draft as (i: typeof input) => unknown)(input) : draft) as FeedbackDraft;
    },
  };
}

/** A criterion draft with one quote, for scripts. */
export function draft(score: number, quote: string, over: Partial<CriterionDraft> = {}): CriterionDraft {
  return { score, rationale: "scripted", evidence: quote ? [{ quote }] : [], audio_moments: [], uncertainty: "low", ...over };
}
