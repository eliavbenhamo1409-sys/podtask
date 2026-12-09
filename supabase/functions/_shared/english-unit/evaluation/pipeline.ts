/**
 * The evaluation pipeline for one response.
 *
 *   recording -> measured by code -> validated -> transcribed
 *     -> which questions were answered (quotes)
 *     -> rubric assessment per criterion (quotes; Delivery from the audio)
 *     -> every quote located in the transcript by code
 *     -> a second, independent evaluation when the first one is not enough
 *     -> the deterministic engine
 *
 * A model proposes grades and quotes. Code decides what counts:
 *   - a grade whose evidence cannot be found in the transcript is withheld;
 *   - Delivery exists only when a model actually heard the audio;
 *   - a claim that a question went unanswered (which costs half of Topic
 *     Development) needs a second evaluation that agrees;
 *   - two evaluations that disagree are not averaged: the criterion is
 *     withheld and a person looks, with both on record;
 *   - a suspected zero condition is only ever proposed.
 * Whatever is withheld reaches the engine as "unknown", so the response
 * comes out as needs_review instead of a number nobody can stand behind.
 *
 * A recording is one thing and its automatic assessment another. When no
 * assessment runs (no AI consent, no provider, a provider that fails), the
 * recording is still measured, the objective length rules still apply, and
 * the answer waits for a teacher. It is never reported as a failed
 * recording: only a file that could not be read or carried no signal is.
 */
import { EVIDENCE_RULES, locateQuote } from "../../grading/evidence.ts";
import { hashInput } from "../../grading/hash.ts";
import { bandForScore, type RubricVersion, type ZeroConditionKey } from "../rubric-registry.ts";
import { scoreResponse, type ResponseInput, type ResponseScore } from "../scoring.ts";
import type {
  AudioFindings,
  CoverageFinding,
  CriterionFinding,
  EuEvaluationRow,
  EvaluationVersions,
  EvidenceQuote,
  TranscriptSegment,
} from "../tables.ts";
import { CRITERION_KEYS, type CriterionKey } from "../types.ts";
import { englishShare, joinTranscript, validateAudio } from "./audio.ts";
import {
  EVALUATION_POLICY,
  type AssessmentContext,
  type AssessmentProvider,
  type CriterionDraft,
  type EvaluationDeps,
  type EvaluationRequest,
  type EvidenceDraft,
  type LoadedAudio,
} from "./types.ts";
import { measureRecording, WavError, type AudioMeasurement } from "./wav.ts";

export interface EvaluationOutcome {
  input_hash: string;
  versions: EvaluationVersions;
  audio: AudioFindings;
  transcript: TranscriptSegment[];
  coverage: CoverageFinding | null;
  criteria: Record<CriterionKey, CriterionFinding> | null;
  proposed_zero: ZeroConditionKey[];
  second_pass: EuEvaluationRow["second_pass"];
  score: ResponseScore;
  review_flags: string[];
}

const NO_AUDIO: AudioFindings = {
  quality: "unusable",
  quality_reasons: [],
  recorded_seconds: 0,
  speech_span: null,
  voiced_seconds: null,
  answer_seconds: null,
  languages: [],
  transcript_agreement: null,
};

const NO_CRITERIA: Record<CriterionKey, number | null> = { topic_development: null, delivery: null, vocabulary: null, language: null };

/**
 * The hash of everything an evaluation reads, except her project. The same
 * input is never evaluated twice. The project is the one input she can
 * change after answering (content and recordings are versioned): it is read
 * as it is when the evaluation runs, and editing it later never makes an
 * ordinary call evaluate an answer again. A run a teacher asks for reads it
 * as it is then.
 */
export async function evaluationInputHash(request: EvaluationRequest, versions: EvaluationDeps["versions"]): Promise<string> {
  return await hashInput({
    response: {
      id: request.response.id,
      key: request.response.response_key,
      availability: request.response.availability,
      files: request.response.files.map((f) => ({ path: f.path, bytes: f.bytes, duration_ms: f.duration_ms })),
    },
    rubric: request.rubric.id,
    set: { ...request.set, project: null },
    mode: request.mode,
    versions,
  });
}

/* ------------------------------ evidence ------------------------------ */

function verifyQuotes(drafts: EvidenceDraft[], segments: TranscriptSegment[], transcript: string): EvidenceQuote[] {
  // Offsets of each segment inside the joined transcript, to name the segment a quote sits in.
  const bounds: Array<{ id: string; start: number; end: number }> = [];
  let cursor = 0;
  for (const segment of segments) {
    const text = segment.text.trim();
    if (!text) continue;
    bounds.push({ id: segment.id, start: cursor, end: cursor + text.length });
    cursor += text.length + 1;
  }
  return drafts.map((draft) => {
    const quote = (draft.quote ?? "").trim();
    const match = locateQuote(quote, [{ messageId: "answer", content: transcript, createdAt: "" }]);
    const verified = match.ratio >= EVIDENCE_RULES.minMatchRatio;
    const at = verified && match.start !== null ? bounds.find((b) => (match.start as number) >= b.start && (match.start as number) < b.end) : undefined;
    return { quote, verified, segment_id: at ? at.id : null };
  });
}

function hasVerified(evidence: EvidenceQuote[]): boolean {
  return evidence.some((e) => e.verified);
}

function isWholeGrade(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 100;
}

/* ------------------------------ one evaluator ------------------------------ */

interface EvaluatorPass {
  coverage: CoverageFinding;
  /** How many questions the pass says were answered, counting only claims backed by located quotes. Null when undecided. */
  answered: number | null;
  /** True when the pass says a question was NOT answered. */
  claimsUnanswered: boolean;
  findings: Record<CriterionKey, CriterionFinding>;
  proposedZero: ZeroConditionKey[];
  flags: string[];
}

function toFinding(
  rubric: RubricVersion,
  draft: CriterionDraft | null,
  basis: CriterionFinding["basis"],
  segments: TranscriptSegment[],
  transcript: string,
): CriterionFinding {
  if (!draft || !isWholeGrade(draft.score)) {
    return { score: null, band: null, rationale: draft?.rationale ?? "", evidence: [], audio_moments: [], uncertainty: "high", basis };
  }
  return {
    score: draft.score,
    band: bandForScore(rubric, draft.score),
    rationale: draft.rationale,
    evidence: verifyQuotes(draft.evidence ?? [], segments, transcript),
    audio_moments: draft.audio_moments ?? [],
    uncertainty: draft.uncertainty,
    basis,
  };
}

async function runPass(
  assessor: AssessmentProvider,
  context: AssessmentContext,
  audio: LoadedAudio[],
  canJudgeAudio: boolean,
): Promise<EvaluatorPass> {
  const flags: string[] = [];
  // Delivery is judged from the sound alone, so it is asked for while the transcript is read: the
  // answer waits for the longer of the two, not for both.
  const hearing = canJudgeAudio ? assessor.assessDelivery(context, audio) : Promise.resolve(null);
  const reading = (async () => {
    const coverage = await assessor.coverage(context);
    return { coverage, text: await assessor.assessTranscript(context, coverage) };
  })();
  const [{ coverage: draft, text }, heard] = await Promise.all([reading, hearing]);
  const expected = context.set.questions.length;
  const questions = context.set.questions.map((_, i) => {
    const q = draft.questions[i] ?? { addressed: false, evidence: [], note: "" };
    return { addressed: q.addressed === true, evidence: verifyQuotes(q.evidence ?? [], context.segments, context.transcript), note: q.note ?? "" };
  });
  // An "addressed" claim counts only with a quote that code found in the transcript.
  const unbacked = questions.some((q) => q.addressed && !hasVerified(q.evidence));
  if (draft.questions.length !== expected) flags.push("coverage_malformed");
  if (unbacked) flags.push("coverage_unverified");
  const answered = unbacked || draft.questions.length !== expected ? null : questions.filter((q) => q.addressed).length;
  const coverage: CoverageFinding = {
    questions,
    questions_answered: answered,
    elements_met: draft.elements_met ?? [],
    inaccuracies: verifyQuotes(draft.inaccuracies ?? [], context.segments, context.transcript),
  };

  const findings = {
    topic_development: toFinding(context.rubric, text.criteria.topic_development, "transcript", context.segments, context.transcript),
    vocabulary: toFinding(context.rubric, text.criteria.vocabulary, "transcript", context.segments, context.transcript),
    language: toFinding(context.rubric, text.criteria.language, "transcript", context.segments, context.transcript),
    delivery: toFinding(context.rubric, heard ? heard.delivery : null, "audio", context.segments, context.transcript),
  } satisfies Record<CriterionKey, CriterionFinding>;

  return {
    coverage,
    answered,
    claimsUnanswered: questions.some((q) => !q.addressed),
    findings,
    proposedZero: [...new Set([...(text.proposed_zero ?? []), ...(heard?.proposed_zero ?? [])])],
    flags,
  };
}

/** Grades the engine may use from one pass: a transcript grade needs located evidence. */
function usableGrades(pass: EvaluatorPass): { grades: Record<CriterionKey, number | null>; flags: string[] } {
  const grades = { ...NO_CRITERIA };
  const flags: string[] = [];
  for (const key of CRITERION_KEYS) {
    const finding = pass.findings[key];
    if (finding.score === null) continue;
    if (finding.basis === "transcript" && !hasVerified(finding.evidence)) {
      flags.push(`evidence_unverified:${key}`);
      continue;
    }
    grades[key] = finding.score;
  }
  return { grades, flags };
}

function secondPassReasons(request: EvaluationRequest, pass: EvaluatorPass, grades: Record<CriterionKey, number | null>): string[] {
  const reasons: string[] = [];
  if (request.mode === "exam") reasons.push("simulation");
  if (pass.claimsUnanswered) reasons.push("question_claimed_unanswered");
  if (pass.answered === null) reasons.push("coverage_undecided");
  for (const key of CRITERION_KEYS) {
    const finding = pass.findings[key];
    const grade = grades[key];
    if (finding.score !== null && grade === null) reasons.push(`evidence_unverified:${key}`);
    if (finding.uncertainty === "high" && finding.score !== null) reasons.push(`uncertain:${key}`);
    if (grade !== null) {
      const margin = EVALUATION_POLICY.bandBoundaryMargin;
      const nearBoundary = Object.values(request.rubric.bands).some((b) => b.min > 0 && Math.abs(grade - b.min) < margin);
      if (nearBoundary) reasons.push(`near_band_boundary:${key}`);
    }
  }
  return reasons;
}

/* ------------------------------ the pipeline ------------------------------ */

export async function evaluateResponse(deps: EvaluationDeps, request: EvaluationRequest): Promise<EvaluationOutcome> {
  const { rubric, set } = request;
  const versions: EvaluationVersions = { rubric_id: rubric.id, engine: deps.versions.engine, prompt: deps.versions.prompt, models: deps.versions.models };
  const input_hash = await evaluationInputHash(request, deps.versions);
  const base = { input_hash, versions };
  const engineInput = (over: Partial<ResponseInput>): ResponseInput => ({
    response: request.response.response_key,
    availability: request.response.availability,
    lengthSeconds: null,
    questionsAnswered: null,
    criteria: { ...NO_CRITERIA },
    ...over,
  });
  const finish = (audio: AudioFindings, transcript: TranscriptSegment[], input: ResponseInput, extra: Partial<EvaluationOutcome> = {}): EvaluationOutcome => {
    const score = scoreResponse(rubric, input);
    return {
      ...base,
      audio,
      transcript,
      coverage: null,
      criteria: null,
      proposed_zero: [],
      second_pass: null,
      score,
      review_flags: score.reviewFlags,
      ...extra,
    };
  };

  // 1. Nothing was recorded, by the session's own account.
  if (request.response.availability !== "recorded") {
    return finish(NO_AUDIO, [], engineInput({}));
  }
  if (request.response.files.length === 0) {
    return finish(NO_AUDIO, [], engineInput({ availability: "technical_failure" }));
  }

  // 2. Read and measure the recording by code. A file that cannot be read is a technical failure.
  let audio: LoadedAudio[];
  let measurement: AudioMeasurement;
  try {
    audio = [];
    for (const file of request.response.files) audio.push({ file, bytes: await deps.loadAudio(file) });
    measurement = measureRecording(audio.map((a) => a.bytes));
  } catch (error) {
    const reason = error instanceof WavError ? "unreadable_recording" : "recording_not_loaded";
    return finish({ ...NO_AUDIO, quality_reasons: [reason] }, [], engineInput({ availability: "technical_failure", reviewFlags: [reason] }));
  }

  // 3. Signal checks that need no transcription.
  const early = validateAudio(rubric, measurement, null);
  if (early.availability !== "recorded" || early.lengthSeconds === null || measurement.recorded_seconds < rubric.deductions.minimumResponseSeconds) {
    return finish(
      early.findings,
      [],
      engineInput({ availability: early.availability, lengthSeconds: early.lengthSeconds, lengthUncertaintySeconds: early.lengthUncertaintySeconds, reviewFlags: early.flags }),
    );
  }

  // 4. No automatic assessment for this response: the recording stands, measured, and waits for a teacher.
  const measured = { lengthSeconds: early.lengthSeconds, lengthUncertaintySeconds: early.lengthUncertaintySeconds };
  if (!deps.speech || !deps.assessor) {
    return finish(early.findings, [], engineInput({ ...measured, reviewFlags: [...early.flags, "awaiting_teacher_assessment"] }));
  }

  // What a provider is handed: the sound, never the storage path (it names the student and the session).
  const heard: LoadedAudio[] = audio.map((item, index) => ({ file: { ...item.file, path: `recording-${index + 1}.wav` }, bytes: item.bytes }));

  // 5. Transcribe, then validate again with the words. A transcription service that fails says nothing about the recording.
  let speech;
  try {
    speech = await deps.speech.transcribe(heard, measurement);
  } catch {
    return finish(early.findings, [], engineInput({ ...measured, reviewFlags: [...early.flags, "transcription_unavailable"] }));
  }
  const decision = validateAudio(rubric, measurement, speech);
  const transcript = joinTranscript(speech.segments);
  const lengthFacts = { lengthSeconds: decision.lengthSeconds, lengthUncertaintySeconds: decision.lengthUncertaintySeconds };
  if (!decision.assessable) {
    return finish(decision.findings, speech.segments, engineInput({ ...lengthFacts, reviewFlags: decision.flags }));
  }

  // 6. Mostly not English: proposed as a zero condition, for a person to confirm.
  const english = englishShare(speech.languages);
  if (english !== null && english < EVALUATION_POLICY.minEnglishShare) {
    return finish(decision.findings, speech.segments, engineInput({ ...lengthFacts, proposedZeroConditions: ["not_in_english"], reviewFlags: decision.flags }), {
      proposed_zero: ["not_in_english"],
    });
  }

  // 7. The first evaluation. An assessor that fails leaves the answer for a teacher, with its transcript.
  const context: AssessmentContext = { rubric, set, segments: speech.segments, transcript };
  const canJudgeAudio = decision.findings.quality === "ok";
  let first: EvaluatorPass;
  try {
    first = await runPass(deps.assessor, context, heard, canJudgeAudio);
  } catch {
    return finish(decision.findings, speech.segments, engineInput({ ...lengthFacts, reviewFlags: [...decision.flags, "assessment_unavailable"] }));
  }
  const usable = usableGrades(first);
  const flags = [...decision.flags, ...first.flags, ...usable.flags];
  if (!canJudgeAudio) flags.push("delivery_needs_clear_audio");
  const grades = { ...usable.grades };
  let answered = first.answered;
  const proposedZero = new Set<ZeroConditionKey>(first.proposedZero);

  // 8. A second, independent evaluation when the first is not enough on its own.
  const reasons = secondPassReasons(request, first, grades);
  let second_pass: EuEvaluationRow["second_pass"] = null;
  if (reasons.length > 0) {
    let second: EvaluatorPass | null = null;
    if (deps.secondAssessor) {
      try {
        second = await runPass(deps.secondAssessor, context, heard, canJudgeAudio);
      } catch {
        second = null;
      }
    }
    if (!second) {
      flags.push("second_evaluation_unavailable");
      second_pass = { ran: false, reason: reasons.join(","), agrees: null, criteria: null };
      // A deduction that rests on one evaluator's word is not applied.
      if (first.claimsUnanswered) answered = null;
      // A simulation is checked twice, always. With no second evaluation its grades are not put in
      // force: they stay in the findings for a teacher, who decides.
      if (request.mode === "exam") {
        for (const key of CRITERION_KEYS) grades[key] = null;
        flags.push("second_evaluation_required");
      }
    } else {
      const other = usableGrades(second).grades;
      for (const zero of second.proposedZero) proposedZero.add(zero);
      let agrees = true;
      for (const key of CRITERION_KEYS) {
        const a = grades[key];
        const b = other[key];
        if (a === null && b === null) continue;
        // One evaluator could support a grade and the other could not, or they landed apart: withheld, not averaged.
        const same = a !== null && b !== null && bandForScore(rubric, a) === bandForScore(rubric, b) && Math.abs(a - b) <= EVALUATION_POLICY.agreementTolerance;
        if (!same) {
          agrees = false;
          grades[key] = null;
          flags.push(`evaluators_disagree:${key}`);
        }
      }
      if (first.answered !== second.answered || first.answered === null) {
        agrees = false;
        answered = null;
        flags.push("coverage_disputed");
      }
      second_pass = { ran: true, reason: reasons.join(","), agrees, criteria: other };
    }
  }

  // 9. The engine.
  const input = engineInput({
    ...lengthFacts,
    questionsAnswered: answered,
    criteria: grades,
    proposedZeroConditions: [...proposedZero],
    reviewFlags: [...new Set(flags)],
  });
  return finish(decision.findings, speech.segments, input, {
    coverage: first.coverage,
    criteria: first.findings,
    proposed_zero: [...proposedZero],
    second_pass,
  });
}
