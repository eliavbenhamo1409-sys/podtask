/**
 * The automatic assessment of a recorded answer: the `AssessmentProvider`
 * and the whole `EvaluationService` that the local development gate wires
 * with the developer's own key. The unit's edge function does not wire
 * them (`eu/index.ts`): turning on an automatic assessment in production
 * is the owner's decision, and nothing here has been calibrated against
 * teachers' grades (CALIBRATION-PROTOCOL.md).
 *
 * Three calls per evaluator, each a structured answer that code checks:
 * - which questions were addressed, with quotes, and Topic Development,
 *   Vocabulary and Language, each from the transcript: `gpt-6.2-sol`
 *   through the Responses API, with a strict JSON schema;
 * - Delivery from the sound itself: `gpt-audio-1.5` through Chat
 *   Completions, the recording as `input_audio`, the answer as a forced
 *   call of a strict tool (that model takes no JSON schema). It is never
 *   given the transcript, only the sound and the rubric.
 * The instructions are `assessment-prompts.ts`.
 *
 * What code checks in each answer before the pipeline sees it:
 * - the shape; an answer of the wrong shape is asked for once more, then
 *   the call fails (`assessment_malformed`);
 * - every grade is a whole number inside the band the model chose;
 * - no rationale or note talks about the person (`speaksAboutThePerson`,
 *   the list feedback is held to: an accent, feelings, traits).
 * A grade that fails either is asked for once more; when the second answer
 * fails too, that grade is withheld (no grade, no rationale), so the answer
 * goes to a person. A note that talks about the person is dropped.
 *
 * The second evaluator is a fresh call to the same models, with nothing of
 * the first evaluator's answer (the contract allows "another model or a
 * fresh call").
 *
 * Nothing here reads the environment or logs. Every call has a timeout and
 * `store: false`. A failure throws a short code with the provider's status,
 * never its body; the pipeline turns it into `assessment_unavailable` and
 * asks again on the next call.
 */
import { speaksAboutThePerson } from "../feedback.ts";
import { bandForScore, type RubricVersion, type ZeroConditionKey } from "../rubric-registry.ts";
import type { EvaluationService } from "../services.ts";
import { BAND_KEYS, PART_OF_RESPONSE, type BandKey } from "../types.ts";
import {
  COVERAGE_SCHEMA,
  coveragePrompt,
  DELIVERY_SCHEMA,
  DELIVERY_ZERO_PROPOSALS,
  deliveryPrompt,
  EVALUATION_PROMPT_VERSION,
  TRANSCRIPT_SCHEMA,
  TRANSCRIPT_ZERO_PROPOSALS,
  transcriptPrompt,
  type PromptPair,
} from "./assessment-prompts.ts";
import { OPENAI_SPEECH, openAiSpeech } from "./openai-speech.ts";
import type {
  AssessmentContext,
  AssessmentProvider,
  CoverageDraft,
  CriterionDraft,
  LoadedAudio,
  TranscriptAssessment,
  TranscriptCriterion,
} from "./types.ts";
import { encodeWav, parseWav } from "./wav.ts";

export const OPENAI_ASSESSOR = {
  responsesUrl: "https://api.openai.com/v1/responses",
  chatUrl: "https://api.openai.com/v1/chat/completions",
  model: "gpt-6.2-sol",
  /** How much the model reasons before it answers. A grade waits on it: a low effort keeps the results page quick. */
  effort: "low",
  /** What `gpt-6.2-sol` accepts (it takes no temperature). */
  efforts: ["low", "medium", "high"],
  audioModel: "gpt-audio-1.5",
  /** Reasoning counts toward it. */
  maxOutputTokens: 8000,
  timeoutMs: 90_000,
  audioTimeoutMs: 60_000,
  /** Larger than any answer the browser records (16 kHz, mono, a few minutes). */
  maxAudioBytes: 20 * 1024 * 1024,
  retryStatuses: [429, 500, 502, 503, 504],
  retryAfterMs: 1_500,
  /** A grade that breaks a rule code checks is asked for this many times in all, then withheld. */
  attempts: 2,
  deliveryTool: "record_delivery",
  maxMoments: 3,
} as const;

export interface OpenAiAssessorOptions {
  apiKey: string;
  fetch?: typeof fetch;
  model?: string;
  effort?: string;
  audioModel?: string;
  /** Names this evaluator in `name` ("first", "second"). */
  label?: string;
}

const UNCERTAINTY = ["low", "medium", "high"] as const;

function modelId(value: string | undefined, fallback: string): string {
  return value && /^[a-z0-9][a-z0-9.-]{1,60}$/.test(value) ? value : fallback;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** One POST with a timeout and one more try after a passing refusal. Returns the parsed body; throws a short code. */
async function postJson(send: typeof fetch, url: string, apiKey: string, body: unknown, timeoutMs: number, code: string): Promise<unknown> {
  for (let attempt = 1; ; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response: Response;
    try {
      response = await send(url, {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
    } catch {
      clearTimeout(timer);
      if (attempt === 1 && !controller.signal.aborted) {
        await wait(OPENAI_ASSESSOR.retryAfterMs);
        continue;
      }
      throw new Error(controller.signal.aborted ? `${code}_timeout` : `${code}_unreachable`);
    }
    clearTimeout(timer);
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      if (attempt === 1 && (OPENAI_ASSESSOR.retryStatuses as readonly number[]).includes(response.status)) {
        await wait(OPENAI_ASSESSOR.retryAfterMs);
        continue;
      }
      throw new Error(`${code}_failed:${response.status}`);
    }
    const parsed: unknown = await response.json().catch(() => null);
    if (parsed === null || typeof parsed !== "object") throw new Error(`${code}_malformed`);
    return parsed;
  }
}

/** The JSON a Responses call answered with, or null when it is not there. Throws on a refusal or an unfinished answer. */
function responsesOutput(body: unknown): unknown {
  const reply = body as { status?: unknown; output?: Array<{ type?: unknown; content?: Array<{ type?: unknown; text?: unknown }> }> };
  if (reply.status !== undefined && reply.status !== "completed") throw new Error("assessment_incomplete");
  const parts = (Array.isArray(reply.output) ? reply.output : []).filter((item) => item?.type === "message").flatMap((item) => (Array.isArray(item.content) ? item.content : []));
  if (parts.some((part) => part?.type === "refusal")) throw new Error("assessment_refused");
  const text = parts
    .filter((part) => part?.type === "output_text" && typeof part.text === "string")
    .map((part) => part.text as string)
    .join("");
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** The arguments of the forced tool call, or null when they are not there. */
function toolOutput(body: unknown, name: string): unknown {
  const reply = body as { choices?: Array<{ message?: { refusal?: unknown; tool_calls?: Array<{ function?: { name?: unknown; arguments?: unknown } }> } }> };
  const message = Array.isArray(reply.choices) ? reply.choices[0]?.message : undefined;
  if (typeof message?.refusal === "string" && message.refusal) throw new Error("delivery_refused");
  const call = (Array.isArray(message?.tool_calls) ? message.tool_calls : []).find((item) => item?.function?.name === name);
  if (typeof call?.function?.arguments !== "string") return null;
  try {
    return JSON.parse(call.function.arguments);
  } catch {
    return null;
  }
}

/* ------------------------------ what code checks ------------------------------ */

type Raw = Record<string, unknown>;

function isObject(value: unknown): value is Raw {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function quotesOf(value: unknown): Array<{ quote: string }> | null {
  if (!Array.isArray(value)) return null;
  const out: Array<{ quote: string }> = [];
  for (const item of value) {
    if (!isObject(item) || typeof item.quote !== "string") return null;
    if (item.quote.trim()) out.push({ quote: item.quote.trim() });
  }
  return out;
}

function zerosOf(value: unknown, allowed: readonly ZeroConditionKey[]): ZeroConditionKey[] | null {
  if (!Array.isArray(value)) return null;
  return [...new Set(value.filter((item): item is ZeroConditionKey => typeof item === "string" && (allowed as readonly string[]).includes(item)))];
}

/** A grade nobody can stand behind: no score, no rationale. The pipeline then leaves the criterion to a person. */
const WITHHELD: CriterionDraft = { score: Number.NaN, rationale: "", evidence: [], audio_moments: [], uncertainty: "high" };

interface Checked<T> {
  value: T;
  /** False when a grade was withheld: worth asking once more. */
  clean: boolean;
}

/** A criterion's answer: its draft, or WITHHELD when its grade is outside the band it named or its rationale is about the person. Null: wrong shape. */
function criterionOf(rubric: RubricVersion, value: unknown): Checked<CriterionDraft> | null {
  if (!isObject(value)) return null;
  const evidence = value.evidence === undefined ? [] : quotesOf(value.evidence);
  const { rationale, band, score, uncertainty } = value;
  if (evidence === null || typeof rationale !== "string" || typeof band !== "string" || typeof score !== "number" || typeof uncertainty !== "string") return null;
  if (!(BAND_KEYS as readonly string[]).includes(band) || !(UNCERTAINTY as readonly string[]).includes(uncertainty)) return null;
  const consistent = Number.isInteger(score) && score >= 0 && score <= 100 && bandForScore(rubric, score) === (band as BandKey);
  if (!consistent || speaksAboutThePerson(rationale)) return { value: WITHHELD, clean: false };
  return { value: { score, rationale: rationale.trim(), evidence, audio_moments: [], uncertainty: uncertainty as CriterionDraft["uncertainty"] }, clean: true };
}

export function readCoverage(context: AssessmentContext, value: unknown): Checked<CoverageDraft> | null {
  if (!isObject(value)) return null;
  const questions: CoverageDraft["questions"] = [];
  for (const key of ["question_1", "question_2"]) {
    const item = value[key];
    if (!isObject(item) || typeof item.addressed !== "boolean" || typeof item.note !== "string") return null;
    const evidence = quotesOf(item.evidence);
    if (evidence === null) return null;
    questions.push({ addressed: item.addressed, evidence, note: speaksAboutThePerson(item.note) ? "" : item.note.trim() });
  }
  const inaccuracies = quotesOf(value.inaccuracies);
  if (!Array.isArray(value.elements_met) || inaccuracies === null) return null;
  const known = new Set((context.set.answerKey?.questions ?? []).flatMap((question) => question.expected.map((element) => element.id)));
  const elements_met = [...new Set(value.elements_met.filter((id): id is string => typeof id === "string" && known.has(id)))];
  return { value: { questions: questions.slice(0, context.set.questions.length), elements_met, inaccuracies }, clean: true };
}

export function readTranscriptAssessment(rubric: RubricVersion, value: unknown): Checked<TranscriptAssessment> | null {
  if (!isObject(value)) return null;
  const proposed_zero = zerosOf(value.proposed_zero, TRANSCRIPT_ZERO_PROPOSALS);
  if (proposed_zero === null) return null;
  const criteria = {} as Record<TranscriptCriterion, CriterionDraft>;
  let clean = true;
  for (const key of ["topic_development", "vocabulary", "language"] as const) {
    const checked = criterionOf(rubric, value[key]);
    if (checked === null) return null;
    criteria[key] = checked.value;
    clean &&= checked.clean;
  }
  return { value: { criteria, proposed_zero }, clean };
}

export function readDelivery(rubric: RubricVersion, recordedSeconds: number, value: unknown): Checked<{ delivery: CriterionDraft; proposed_zero: ZeroConditionKey[] }> | null {
  if (!isObject(value) || !Array.isArray(value.moments)) return null;
  const proposed_zero = zerosOf(value.proposed_zero, DELIVERY_ZERO_PROPOSALS);
  const checked = criterionOf(rubric, { ...value, evidence: [] });
  if (proposed_zero === null || checked === null) return null;
  const moments: CriterionDraft["audio_moments"] = [];
  for (const moment of value.moments) {
    if (!isObject(moment) || typeof moment.at !== "number" || typeof moment.note !== "string") return null;
    // A moment outside the recording, or a note about the person, is dropped: it changes no grade.
    if (!Number.isFinite(moment.at) || moment.at < 0 || moment.at > recordedSeconds || !moment.note.trim() || speaksAboutThePerson(moment.note)) continue;
    if (moments.length < OPENAI_ASSESSOR.maxMoments) moments.push({ at: Math.round(moment.at * 10) / 10, note: moment.note.trim() });
  }
  const delivery = checked.clean ? { ...checked.value, audio_moments: moments } : checked.value;
  return { value: { delivery, proposed_zero }, clean: checked.clean };
}

/** Asks until code accepts an answer whole, at most `attempts` times. The last readable answer stands, its failed grades withheld. */
async function askChecked<T>(ask: () => Promise<unknown>, read: (value: unknown) => Checked<T> | null, malformed: string): Promise<T> {
  let last: T | null = null;
  for (let attempt = 0; attempt < OPENAI_ASSESSOR.attempts; attempt++) {
    const checked = read(await ask());
    if (checked === null) continue;
    last = checked.value;
    if (checked.clean) return checked.value;
  }
  if (last === null) throw new Error(malformed);
  return last;
}

/* ------------------------------ the sound ------------------------------ */

/** The answer as one WAV file: its files one after another, as code measured them (`measureRecording`). */
export function oneRecording(audio: LoadedAudio[]): { bytes: Uint8Array; seconds: number } {
  if (audio.length === 0) throw new Error("delivery_no_audio");
  const parsed = audio.map((item) => parseWav(item.bytes));
  const rate = parsed[0].sampleRate;
  if (parsed.some((file) => file.sampleRate !== rate)) throw new Error("delivery_mixed_rates");
  const total = parsed.reduce((sum, file) => sum + file.samples.length, 0);
  if (parsed.length === 1) return { bytes: audio[0].bytes, seconds: total / rate };
  const samples = new Float32Array(total);
  let at = 0;
  for (const file of parsed) {
    samples.set(file.samples, at);
    at += file.samples.length;
  }
  return { bytes: encodeWav(samples, rate), seconds: total / rate };
}

function base64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/* ------------------------------ the requests ------------------------------ */

/** The body of one structured Responses call. Exported for the tests: they check what is sent. */
export function textRequest(model: string, effort: string, prompt: PromptPair, name: string, schema: unknown): Record<string, unknown> {
  return {
    model,
    store: false,
    reasoning: { effort },
    instructions: prompt.instructions,
    input: [{ role: "user", content: [{ type: "input_text", text: prompt.input }] }],
    text: { format: { type: "json_schema", name, schema, strict: true } },
    max_output_tokens: OPENAI_ASSESSOR.maxOutputTokens,
  };
}

/** The body of the Delivery call. Exported for the tests. */
export function deliveryRequest(model: string, instructions: string, wav: Uint8Array): Record<string, unknown> {
  return {
    model,
    store: false,
    modalities: ["text"],
    temperature: 0,
    messages: [
      { role: "system", content: instructions },
      { role: "user", content: [{ type: "text", text: "The recording of the answer:" }, { type: "input_audio", input_audio: { data: base64(wav), format: "wav" } }] },
    ],
    tools: [{ type: "function", function: { name: OPENAI_ASSESSOR.deliveryTool, description: "Records the Delivery assessment of the recording.", parameters: DELIVERY_SCHEMA, strict: true } }],
    tool_choice: { type: "function", function: { name: OPENAI_ASSESSOR.deliveryTool } },
  };
}

export function openAiAssessor(options: OpenAiAssessorOptions): AssessmentProvider {
  const send = options.fetch ?? fetch;
  const model = modelId(options.model, OPENAI_ASSESSOR.model);
  const effort = options.effort && (OPENAI_ASSESSOR.efforts as readonly string[]).includes(options.effort) ? options.effort : OPENAI_ASSESSOR.effort;
  const audioModel = modelId(options.audioModel, OPENAI_ASSESSOR.audioModel);
  const text = (prompt: PromptPair, name: string, schema: unknown) => async () =>
    responsesOutput(await postJson(send, OPENAI_ASSESSOR.responsesUrl, options.apiKey, textRequest(model, effort, prompt, name, schema), OPENAI_ASSESSOR.timeoutMs, "assessment"));
  return {
    name: `openai:${model}+${audioModel}${options.label ? `:${options.label}` : ""}`,
    async coverage(context) {
      return await askChecked(text(coveragePrompt(context), "coverage", COVERAGE_SCHEMA), (value) => readCoverage(context, value), "assessment_malformed");
    },
    async assessTranscript(context, coverage) {
      return await askChecked(
        text(transcriptPrompt(context, coverage), "transcript_criteria", TRANSCRIPT_SCHEMA),
        (value) => readTranscriptAssessment(context.rubric, value),
        "assessment_malformed",
      );
    },
    async assessDelivery(context, audio) {
      const recording = oneRecording(audio);
      if (recording.bytes.byteLength > OPENAI_ASSESSOR.maxAudioBytes) throw new Error("delivery_audio_too_large");
      const body = deliveryRequest(audioModel, deliveryPrompt(context.rubric, PART_OF_RESPONSE[context.set.response], recording.seconds), recording.bytes);
      return await askChecked(
        async () => toolOutput(await postJson(send, OPENAI_ASSESSOR.chatUrl, options.apiKey, body, OPENAI_ASSESSOR.audioTimeoutMs, "delivery"), OPENAI_ASSESSOR.deliveryTool),
        (value) => readDelivery(context.rubric, recording.seconds, value),
        "delivery_malformed",
      );
    },
  };
}

/* ------------------------------ the whole service ------------------------------ */

export interface OpenAiEvaluationOptions {
  apiKey: string;
  fetch?: typeof fetch;
  transcriptionModel?: string;
  secondTranscriptionModel?: string | null;
  model?: string;
  effort?: string;
  audioModel?: string;
}

/** Transcription, two evaluators and the versions that name them: what an evaluation stores as "which evaluator". */
export function openAiEvaluation(options: OpenAiEvaluationOptions): EvaluationService {
  const transcription = modelId(options.transcriptionModel, OPENAI_SPEECH.model);
  const secondTranscription = options.secondTranscriptionModel === null ? null : modelId(options.secondTranscriptionModel ?? undefined, OPENAI_SPEECH.secondModel);
  const model = modelId(options.model, OPENAI_ASSESSOR.model);
  const effort = options.effort && (OPENAI_ASSESSOR.efforts as readonly string[]).includes(options.effort) ? options.effort : OPENAI_ASSESSOR.effort;
  const audioModel = modelId(options.audioModel, OPENAI_ASSESSOR.audioModel);
  const common = { apiKey: options.apiKey, fetch: options.fetch, model, effort, audioModel };
  return {
    speech: openAiSpeech({ apiKey: options.apiKey, fetch: options.fetch, model: transcription, secondModel: secondTranscription }),
    assessor: openAiAssessor({ ...common, label: "first" }),
    secondAssessor: openAiAssessor({ ...common, label: "second" }),
    versions: {
      engine: "eu-engine-1",
      prompt: EVALUATION_PROMPT_VERSION,
      models: {
        transcription,
        ...(secondTranscription ? { second_transcription: secondTranscription } : {}),
        assessor: model,
        assessor_effort: effort,
        second_assessor: model,
        delivery: audioModel,
      },
    },
  };
}
