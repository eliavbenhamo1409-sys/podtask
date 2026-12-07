/**
 * Audio validation and the length of an answer.
 *
 * Runs before anything is judged. Its job is to keep three things apart
 * that look alike to a model:
 *   - a recording that failed (dead microphone, corrupt file)      -> technical failure, never a zero
 *   - a recording in which too little could be heard reliably      -> a person looks
 *   - a real answer that is short                                  -> the official length rules
 *
 * The length rules (under 20 seconds, the Part B table) are applied to a
 * length only when this module vouches for it. Both inputs are measured by
 * code in the recording itself (`wav.ts`), never reported by a model:
 *   - a recording that is itself shorter than the minimum is short
 *     (objective);
 *   - otherwise the length is the span from the first speech to the last,
 *     pauses included, and it is used only when at least the minimum was
 *     heard. A long recording with little detected speech is NOT a short
 *     answer: the student may have spoken too quietly to be detected, so it
 *     goes to review.
 */
import type { RubricVersion } from "../rubric-registry.ts";
import type { ResponseAvailability } from "../scoring.ts";
import type { AudioFindings, TranscriptSegment } from "../tables.ts";
import { EVALUATION_POLICY, type SpeechAnalysis } from "./types.ts";
import type { AudioMeasurement } from "./wav.ts";

export interface AudioDecision {
  findings: AudioFindings;
  /** What the engine is told about the response. */
  availability: ResponseAvailability;
  /** The length the official rules may be applied to. Null when no length is vouched for. */
  lengthSeconds: number | null;
  lengthUncertaintySeconds: number;
  /** Reasons a person should look. */
  flags: string[];
  /** False when nothing in the recording can be assessed (failure or review before any judgement). */
  assessable: boolean;
}

function words(text: string): string[] {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .split(/[^\p{L}\p{N}']+/u)
    .filter(Boolean);
}

/**
 * Agreement between two transcriptions of the same audio, 0..1: the share
 * of words (as a multiset) that both contain, relative to the longer one.
 * Order is ignored on purpose; this detects a transcript that is about
 * something else, not small recognition differences.
 */
export function transcriptAgreement(a: string, b: string): number {
  const wa = words(a);
  const wb = words(b);
  if (wa.length === 0 && wb.length === 0) return 1;
  if (wa.length === 0 || wb.length === 0) return 0;
  const counts = new Map<string, number>();
  for (const w of wa) counts.set(w, (counts.get(w) ?? 0) + 1);
  let shared = 0;
  for (const w of wb) {
    const n = counts.get(w) ?? 0;
    if (n > 0) {
      shared += 1;
      counts.set(w, n - 1);
    }
  }
  return shared / Math.max(wa.length, wb.length);
}

export function joinTranscript(segments: TranscriptSegment[]): string {
  return segments
    .map((s) => s.text.trim())
    .filter(Boolean)
    .join(" ");
}

/** What the recording itself says, before any transcription. */
export function assessSignal(measurement: AudioMeasurement): { quality: AudioFindings["quality"]; reasons: string[] } {
  const policy = EVALUATION_POLICY;
  if (measurement.recorded_seconds <= 0) return { quality: "unusable", reasons: ["empty_or_corrupt_file"] };
  if (measurement.peak_dbfs <= policy.deadSignalPeakDbfs) return { quality: "unusable", reasons: ["no_signal"] };
  if (measurement.clipping_ratio >= policy.poorClippingRatio) return { quality: "poor", reasons: ["clipping"] };
  if (measurement.rms_dbfs <= policy.poorSignalRmsDbfs) return { quality: "poor", reasons: ["very_low_level"] };
  return { quality: "ok", reasons: [] };
}

export function validateAudio(rubric: RubricVersion, measurement: AudioMeasurement, speech: SpeechAnalysis | null): AudioDecision {
  const policy = EVALUATION_POLICY;
  const minimum = rubric.deductions.minimumResponseSeconds;
  const regions = measurement.speech;
  const span = regions.length > 0 ? { first: regions[0].from, last: regions[regions.length - 1].to } : null;
  const voiced = regions.reduce((sum, r) => sum + (r.to - r.from), 0);
  const transcript = speech ? joinTranscript(speech.segments) : "";
  const agreement = !speech || speech.second_transcript === null ? null : transcriptAgreement(transcript, speech.second_transcript);
  const { quality, reasons } = assessSignal(measurement);

  const findings: AudioFindings = {
    quality,
    quality_reasons: reasons,
    recorded_seconds: measurement.recorded_seconds,
    speech_span: span,
    voiced_seconds: span ? voiced : null,
    answer_seconds: null,
    languages: speech ? speech.languages : [],
    transcript_agreement: agreement,
  };

  // A recording that carried no signal is a failure of the equipment.
  if (quality === "unusable") {
    return { findings, availability: "technical_failure", lengthSeconds: null, lengthUncertaintySeconds: 0, flags: reasons, assessable: false };
  }

  const flags: string[] = [];
  if (quality === "poor") flags.push("audio_poor");

  // The recording itself is shorter than the minimum: objectively a short answer.
  if (measurement.recorded_seconds < minimum) {
    const length = span ? Math.min(measurement.recorded_seconds, span.last - span.first) : 0;
    findings.answer_seconds = length;
    return { findings, availability: "recorded", lengthSeconds: length, lengthUncertaintySeconds: 0, flags, assessable: false };
  }

  // Long enough as a file, but too little speech was detected to vouch for a length.
  const spanLength = span ? span.last - span.first : 0;
  if (!span || spanLength < minimum) {
    flags.push("little_speech_detected");
    return { findings, availability: "recorded", lengthSeconds: null, lengthUncertaintySeconds: 0, flags, assessable: false };
  }

  findings.answer_seconds = spanLength;
  const vouched = { lengthSeconds: spanLength, lengthUncertaintySeconds: policy.speechSpanUncertaintySeconds };

  // Sound was detected but no words came back: noise, or a transcription failure.
  if (speech && transcript.trim().length === 0) {
    flags.push("speech_not_transcribed");
    return { findings, availability: "recorded", ...vouched, flags, assessable: false };
  }

  // Two transcriptions that do not tell the same story: nothing is judged from either.
  if (agreement !== null && agreement < policy.minTranscriptAgreement) {
    flags.push("transcript_unreliable");
    return { findings, availability: "recorded", ...vouched, flags, assessable: false };
  }

  return { findings, availability: "recorded", ...vouched, flags, assessable: true };
}

/** Share of the speech that was in English, 0..1. An empty list means unknown (treated as English). */
export function englishShare(languages: Array<{ code: string; share: number }>): number | null {
  if (languages.length === 0) return null;
  const total = languages.reduce((sum, l) => sum + l.share, 0);
  if (total <= 0) return null;
  const english = languages.filter((l) => l.code.toLowerCase().startsWith("en")).reduce((sum, l) => sum + l.share, 0);
  return english / total;
}
