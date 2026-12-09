/**
 * The evaluation's OpenAI adapters against a stubbed `fetch`: the
 * transcription (`openai-speech.ts`), the assessor and its instructions
 * (`openai-assessor.ts`, `assessment-prompts.ts`), and the whole service
 * through the pipeline.
 *
 * What these tests hold the code to:
 *  - each file is sent alone, as its sound, to the transcription model and
 *    to a second model; nothing names the student or the storage path;
 *  - times and language shares are code's: one segment per file over the
 *    speech code found in it, words counted by their alphabet;
 *  - the instructions carry the registry's descriptors word for word and
 *    the set's guidance, with the data inside tags; Delivery is sent the
 *    sound and the rubric, never the transcript;
 *  - code checks every answer: a grade outside the band it names, or a
 *    rationale about the person, is asked for once more and then withheld;
 *    an answer of the wrong shape is asked for once more and then fails;
 *    a note about the person is dropped;
 *  - a failure is a short code with the status, never the body or the key;
 *  - through the pipeline, answers of the providers' shape make a scored
 *    evaluation whose versions name the models and the prompt.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { activeRubric } from "../../supabase/functions/_shared/english-unit/rubric-registry.ts";
import { BAND_KEYS } from "../../supabase/functions/_shared/english-unit/types.ts";
import { evaluateResponse } from "../../supabase/functions/_shared/english-unit/evaluation/pipeline.ts";
import { measureRecording } from "../../supabase/functions/_shared/english-unit/evaluation/wav.ts";
import { synthRecording } from "../../supabase/functions/_shared/english-unit/evaluation/mock-provider.ts";
import { EVALUATION_PROMPT_VERSION, transcriptPrompt } from "../../supabase/functions/_shared/english-unit/evaluation/assessment-prompts.ts";
import { languageShares, OPENAI_SPEECH, openAiSpeech } from "../../supabase/functions/_shared/english-unit/evaluation/openai-speech.ts";
import { OPENAI_ASSESSOR, oneRecording, openAiAssessor, openAiEvaluation } from "../../supabase/functions/_shared/english-unit/evaluation/openai-assessor.ts";
import type { AssessmentContext, CoverageDraft, EvaluationRequest, LoadedAudio, SetForEvaluation } from "../../supabase/functions/_shared/english-unit/evaluation/types.ts";

const KEY = "sk-test-EVAL-KEY-5c1a7e";
const ANSWER =
  "I think homework helps students learn when it is not too much. For example, before my last math test I solved the questions from the book and I understood the formulas. " +
  "If I had no homework, I would play basketball after school with my friends.";
const SECOND =
  "I think homework helps students learn when it's not too much. For example before my last math test I solved the questions from the book and I understood the formulas. " +
  "If I had no homework I would play basketball after school with my friends.";

const SET: SetForEvaluation = {
  response: "A",
  intro: "Today I'd like you to talk about homework.",
  questions: ["Do you think homework helps students learn? Explain.", "How would your afternoons change if you had no homework at all? Give an example."],
  answerKey: {
    questions: [
      { expected: [{ id: "q1.position", element: "Takes a position on whether homework helps learning", alternatives: ["Says it depends on the kind of homework"], open: true }], notes: "" },
      { expected: [{ id: "q2.example", element: "Gives a concrete example of how the time would be used", alternatives: [], open: true }], notes: "" },
    ],
    guidance: ["A personal question has no correct content: never grade the opinion itself."],
  },
  clip: null,
  project: null,
};

interface Sent {
  url: string;
  init: RequestInit;
  // A provider's JSON body, read field by field in the tests.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  json: any;
  form: FormData | null;
}

/** A `fetch` that answers from a script and keeps what it was sent. */
function stubFetch(reply: (sent: Sent) => Response | Promise<Response>): { fetch: typeof fetch; sent: Sent[] } {
  const sent: Sent[] = [];
  const stub = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const body = init?.body;
    const one: Sent = { url: String(input), init: init ?? {}, json: typeof body === "string" ? JSON.parse(body) : null, form: body instanceof FormData ? body : null };
    sent.push(one);
    return reply(one);
  };
  return { fetch: stub as typeof fetch, sent };
}

function ok(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
}

function responsesReply(payload: unknown): Response {
  return ok({ status: "completed", output: [{ type: "reasoning", summary: [] }, { type: "message", content: [{ type: "output_text", text: JSON.stringify(payload) }] }] });
}

function toolReply(payload: unknown): Response {
  return ok({ choices: [{ message: { role: "assistant", content: null, tool_calls: [{ id: "call_1", type: "function", function: { name: "record_delivery", arguments: JSON.stringify(payload) } }] } }] });
}

const COVERAGE = {
  question_1: { addressed: true, evidence: [{ quote: "homework helps students learn when it is not too much" }], note: "Takes a position and explains it." },
  question_2: { addressed: true, evidence: [{ quote: "I would play basketball after school with my friends" }], note: "Gives an example of the afternoon." },
  elements_met: ["q1.position", "q2.example", "q9.invented"],
  inaccuracies: [],
};

/** What the pipeline hands `assessTranscript`: the coverage as a draft. */
const DRAFT: CoverageDraft = {
  questions: [
    { addressed: true, evidence: [{ quote: "homework helps students learn when it is not too much" }], note: "" },
    { addressed: true, evidence: [{ quote: "I would play basketball after school with my friends" }], note: "" },
  ],
  elements_met: [],
  inaccuracies: [],
};

function criterion(band: string, score: number, quote: string, rationale = "The answer explains its point with an example.") {
  return { rationale, evidence: [{ quote }], band, score, uncertainty: "low" };
}

const CRITERIA = {
  topic_development: criterion("band_1", 84, "For example, before my last math test"),
  vocabulary: criterion("band_1", 80, "I understood the formulas"),
  language: criterion("band_2", 70, "If I had no homework, I would play basketball"),
  proposed_zero: [],
};

const DELIVERY = { moments: [{ at: 3, note: "steady pace" }], rationale: "The speech is clear at a steady pace, with few hesitations.", band: "band_1", score: 82, uncertainty: "low", proposed_zero: [] };

interface Script {
  coverage?: unknown[];
  criteria?: unknown[];
  delivery?: unknown[];
  primary?: () => Response;
  second?: () => Response;
  responses?: () => Response;
}

/** The three endpoints, answering in their own shapes. Queued answers go first, then the defaults. */
function provider(script: Script = {}): { fetch: typeof fetch; sent: Sent[] } {
  const queues = { coverage: [...(script.coverage ?? [])], criteria: [...(script.criteria ?? [])], delivery: [...(script.delivery ?? [])] };
  return stubFetch((sent) => {
    if (sent.url === OPENAI_SPEECH.url) {
      if (sent.form?.get("model") === OPENAI_SPEECH.model) return script.primary ? script.primary() : ok({ text: ANSWER, languages: [{ code: "en" }] });
      return script.second ? script.second() : ok({ text: SECOND });
    }
    if (sent.url === OPENAI_ASSESSOR.responsesUrl) {
      if (script.responses) return script.responses();
      const coverage = sent.json.text.format.name === "coverage";
      const queue = coverage ? queues.coverage : queues.criteria;
      return responsesReply(queue.length > 0 ? queue.shift() : coverage ? COVERAGE : CRITERIA);
    }
    if (sent.url === OPENAI_ASSESSOR.chatUrl) return toolReply(queues.delivery.length > 0 ? queues.delivery.shift() : DELIVERY);
    return new Response("not found", { status: 404 });
  });
}

function loaded(...files: Uint8Array[]): LoadedAudio[] {
  return files.map((bytes, index) => ({ file: { path: `recording-${index + 1}.wav`, mime: "audio/wav", bytes: bytes.byteLength, duration_ms: 0 }, bytes }));
}

function contextOf(transcript = ANSWER): AssessmentContext {
  return { rubric: activeRubric(5), set: SET, segments: [{ id: "s1", from: 1, to: 39, text: transcript }], transcript };
}

async function failsWith(promise: Promise<unknown>, code: string): Promise<void> {
  await assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof Error);
    assert.equal(error.message, code);
    assert.equal(error.message.includes(KEY), false);
    return true;
  });
}

/* ------------------------------ transcription ------------------------------ */

test("transcription: each file alone, as its sound, to two models; one segment per file over the speech code found; the second transcription is the other model's", async () => {
  const { fetch, sent } = provider();
  const a = synthRecording({ seconds: 30, speech: [[2, 28]] });
  const b = synthRecording({ seconds: 25, speech: [[1, 20]] });
  const result = await openAiSpeech({ apiKey: KEY, fetch }).transcribe(loaded(a, b), measureRecording([a, b]));

  assert.equal(sent.length, 4);
  assert.deepEqual(sent.map((one) => one.form?.get("model")).sort(), ["gpt-transcribe", "gpt-transcribe", "whisper-1", "whisper-1"]);
  for (const one of sent) {
    assert.equal(one.url, OPENAI_SPEECH.url);
    assert.equal((one.init.headers as Record<string, string>).Authorization, `Bearer ${KEY}`);
    const fields: string[] = [];
    one.form!.forEach((_, key) => fields.push(key));
    assert.deepEqual(fields.sort(), ["file", "model", "response_format"]);
    assert.equal(one.form!.get("response_format"), "json");
    const file = one.form!.get("file") as File;
    assert.match(file.name, /^answer-[12]\.wav$/);
    assert.deepEqual(new Uint8Array(await file.arrayBuffer()), file.name === "answer-1.wav" ? a : b);
  }

  assert.equal(result.segments.length, 2);
  assert.deepEqual(result.segments.map((segment) => segment.text), [ANSWER, ANSWER]);
  // The second file's speech is placed after the first file, as code measured them.
  const [first, second] = result.segments;
  assert.ok(Math.abs(first.from - 2) < 0.5 && Math.abs(first.to - 28) < 0.5, JSON.stringify(first));
  assert.ok(Math.abs(second.from - 31) < 0.5 && Math.abs(second.to - 50) < 0.5, JSON.stringify(second));
  assert.equal(result.second_transcript, `${SECOND} ${SECOND}`);
  assert.deepEqual(result.languages, [{ code: "en", share: 1 }]);
});

test("languages are counted by alphabet; a second model that fails leaves no second transcription; the first one's failure is a short code", async () => {
  const shares = languageShares("I like Friday אני אוהב לנוח so I rest 2026");
  assert.deepEqual(shares.map((entry) => entry.code), ["en", "he"]);
  assert.ok(Math.abs(shares[0].share - 6 / 9) < 1e-9 && Math.abs(shares[1].share - 3 / 9) < 1e-9);
  assert.deepEqual(languageShares("12 34"), []);

  const audio = synthRecording({ seconds: 30, speech: [[2, 28]] });
  const measurement = measureRecording([audio]);
  const noSecond = provider({ second: () => new Response("{}", { status: 400 }) });
  const alone = await openAiSpeech({ apiKey: KEY, fetch: noSecond.fetch }).transcribe(loaded(audio), measurement);
  assert.equal(alone.second_transcript, null);
  assert.equal(alone.segments[0].text, ANSWER);

  const off = provider({ second: () => new Response("{}", { status: 400 }) });
  const single = await openAiSpeech({ apiKey: KEY, fetch: off.fetch, secondModel: null }).transcribe(loaded(audio), measurement);
  assert.equal(single.second_transcript, null);
  assert.equal(off.sent.length, 1);

  const refused = provider({ primary: () => new Response(`{"error":"bad key ${KEY}"}`, { status: 401 }) });
  await failsWith(openAiSpeech({ apiKey: KEY, fetch: refused.fetch }).transcribe(loaded(audio), measurement), "transcription_failed:401");
  const garbled = provider({ primary: () => ok({ nothing: true }) });
  await failsWith(openAiSpeech({ apiKey: KEY, fetch: garbled.fetch }).transcribe(loaded(audio), measurement), "transcription_malformed");
});

test("a passing refusal or a dropped connection is tried once more", async () => {
  let calls = 0;
  const busy = provider({
    primary: () => {
      calls += 1;
      return calls === 1 ? new Response("{}", { status: 503 }) : ok({ text: ANSWER });
    },
  });
  const audio = synthRecording({ seconds: 30, speech: [[2, 28]] });
  const result = await openAiSpeech({ apiKey: KEY, fetch: busy.fetch, secondModel: null }).transcribe(loaded(audio), measureRecording([audio]));
  assert.equal(calls, 2);
  assert.equal(result.segments[0].text, ANSWER);

  let tries = 0;
  const down = stubFetch(() => {
    tries += 1;
    throw new TypeError("network down");
  });
  await failsWith(openAiAssessor({ apiKey: KEY, fetch: down.fetch }).coverage(contextOf()), "assessment_unreachable");
  assert.equal(tries, 2);
});

/* ------------------------------ what the assessor is told ------------------------------ */

test("the transcript criteria are asked with the registry's descriptors word for word and the data inside tags", async () => {
  const { fetch, sent } = provider();
  const assessor = openAiAssessor({ apiKey: KEY, fetch });
  const context = contextOf();
  const coverage = await assessor.coverage(context);
  const criteria = await assessor.assessTranscript(context, coverage);

  assert.equal(sent.length, 2);
  const [asked, graded] = sent;
  for (const one of sent) {
    assert.equal(one.url, OPENAI_ASSESSOR.responsesUrl);
    assert.equal(one.json.model, "gpt-6.2-sol");
    assert.equal(one.json.store, false);
    assert.deepEqual(one.json.reasoning, { effort: "low" });
    assert.equal(one.json.text.format.type, "json_schema");
    assert.equal(one.json.text.format.strict, true);
    assert.equal((one.init.headers as Record<string, string>).Authorization, `Bearer ${KEY}`);
  }
  assert.equal(asked.json.text.format.name, "coverage");
  assert.equal(graded.json.text.format.name, "transcript_criteria");

  const rubric = activeRubric(5);
  const instructions: string = graded.json.instructions;
  for (const key of ["topic_development", "vocabulary", "language"] as const) {
    for (const band of BAND_KEYS) for (const point of rubric.criteria[key].descriptors[band].points) assert.ok(instructions.includes(point), point);
  }
  for (const band of BAND_KEYS) assert.ok(instructions.includes(`grades ${rubric.bands[band].min} to ${rubric.bands[band].max}`));
  // Delivery is graded from the sound, in its own call.
  assert.equal(instructions.includes(rubric.criteria.delivery.descriptors.band_1.points[0]), false);
  const note = (id: string) => rubric.notes.find((entry) => entry.id === id)!.note;
  assert.ok(instructions.includes(note("compensation_strategies")));
  assert.equal(instructions.includes(note("part_c_based_on_clip")), false, "a Part C note in a Part A answer");
  assert.equal(instructions.includes("was read as not addressed"), false);

  const input: string = graded.json.input[0].content[0].text;
  assert.ok(input.includes(`<transcript>\n${ANSWER}\n</transcript>`));
  assert.ok(input.includes("[q1.position]") && input.includes(SET.answerKey!.guidance[0]) && input.includes(SET.questions[1]));

  // An element the set does not list is not met.
  assert.deepEqual(coverage.elements_met, ["q1.position", "q2.example"]);
  assert.equal(coverage.questions.length, 2);
  assert.equal(criteria.criteria.topic_development.score, 84);
  assert.deepEqual(criteria.criteria.topic_development.audio_moments, []);
});

test("a question read as not addressed: Topic Development is graded on what was said, and the deduction is not taken twice", () => {
  const context = contextOf();
  const prompt = transcriptPrompt(context, {
    questions: [
      { addressed: true, evidence: [{ quote: "homework helps students learn" }], note: "" },
      { addressed: false, evidence: [], note: "" },
    ],
    elements_met: [],
    inaccuracies: [],
  });
  assert.match(prompt.instructions, /Question 2 was read as not addressed\. Grade Topic Development on what the answer says\./);
  assert.match(prompt.instructions, /do not take it off again/);
});

test("Delivery is sent the sound and its rubric, never the transcript, as a forced call of a strict tool", async () => {
  const { fetch, sent } = provider();
  const bytes = synthRecording({ seconds: 40, speech: [[1, 39]] });
  const heard = await openAiAssessor({ apiKey: KEY, fetch }).assessDelivery(contextOf(), loaded(bytes));

  assert.equal(sent.length, 1);
  const [call] = sent;
  assert.equal(call.url, OPENAI_ASSESSOR.chatUrl);
  assert.equal(call.json.model, "gpt-audio-1.5");
  assert.equal(call.json.temperature, 0);
  assert.equal(call.json.store, false);
  assert.deepEqual(call.json.tool_choice, { type: "function", function: { name: "record_delivery" } });
  assert.equal(call.json.tools[0].function.strict, true);
  const audio = call.json.messages[1].content.find((part: { type: string }) => part.type === "input_audio");
  assert.equal(audio.input_audio.format, "wav");
  assert.deepEqual(new Uint8Array(Buffer.from(audio.input_audio.data, "base64")), bytes);
  assert.equal(JSON.stringify(call.json).includes("homework helps students learn"), false, "the transcript was sent to Delivery");
  const rubric = activeRubric(5);
  for (const band of BAND_KEYS) for (const point of rubric.criteria.delivery.descriptors[band].points) assert.ok(call.json.messages[0].content.includes(point), point);
  assert.match(call.json.messages[0].content, /it is 40 seconds long/);

  assert.ok(heard);
  assert.equal(heard.delivery.score, 82);
  assert.deepEqual(heard.delivery.audio_moments, [{ at: 3, note: "steady pace" }]);

  // Two files are heard as one recording, one after the other.
  const two = oneRecording(loaded(synthRecording({ seconds: 10, speech: [[1, 9]] }), synthRecording({ seconds: 12, speech: [[1, 11]] })));
  assert.ok(Math.abs(two.seconds - 22) < 0.01);
  assert.throws(() => oneRecording(loaded(synthRecording({ seconds: 5, speech: [] }), synthRecording({ seconds: 5, speech: [], sampleRate: 16_000 }))), /delivery_mixed_rates/);
});

/* ------------------------------ what code checks ------------------------------ */

test("a grade outside the band it names, or a rationale about the person, is asked for once more, then withheld", async () => {
  const fixed = provider({ criteria: [{ ...CRITERIA, topic_development: criterion("band_1", 70, "For example, before my last math test") }] });
  const once = await openAiAssessor({ apiKey: KEY, fetch: fixed.fetch }).assessTranscript(contextOf(), DRAFT);
  assert.equal(once.criteria.topic_development.score, 84);
  assert.equal(fixed.sent.length, 2);

  const wrong = { ...CRITERIA, vocabulary: criterion("band_2", 90, "I understood the formulas") };
  const twice = provider({ criteria: [wrong, wrong] });
  const withheld = await openAiAssessor({ apiKey: KEY, fetch: twice.fetch }).assessTranscript(contextOf(), DRAFT);
  assert.equal(twice.sent.length, 2);
  assert.ok(Number.isNaN(withheld.criteria.vocabulary.score));
  assert.equal(withheld.criteria.vocabulary.rationale, "");
  assert.equal(withheld.criteria.topic_development.score, 84, "the other grades stand");

  const personal = { ...DELIVERY, rationale: "Her accent is strong, but the speech is clear." };
  const accent = provider({ delivery: [personal, personal] });
  const heard = await openAiAssessor({ apiKey: KEY, fetch: accent.fetch }).assessDelivery(contextOf(), loaded(synthRecording({ seconds: 40, speech: [[1, 39]] })));
  assert.equal(accent.sent.length, 2);
  assert.ok(heard && Number.isNaN(heard.delivery.score));
  assert.equal(heard.delivery.rationale, "");
  assert.deepEqual(heard.delivery.audio_moments, []);

  // A note about the person, or a moment outside the recording, is dropped; the grade stands.
  const notes = provider({ delivery: [{ ...DELIVERY, moments: [{ at: 5, note: "sounds nervous here" }, { at: 99, note: "a pause" }, { at: 12, note: "a long pause before the example" }] }] });
  const kept = await openAiAssessor({ apiKey: KEY, fetch: notes.fetch }).assessDelivery(contextOf(), loaded(synthRecording({ seconds: 40, speech: [[1, 39]] })));
  assert.equal(notes.sent.length, 1);
  assert.equal(kept?.delivery.score, 82);
  assert.deepEqual(kept?.delivery.audio_moments, [{ at: 12, note: "a long pause before the example" }]);
});

test("an answer of the wrong shape is asked for once more, then fails; a refusal or an HTTP error is a short code, never the body", async () => {
  const garbled = provider({ coverage: [{ nope: 1 }, { nope: 2 }] });
  await failsWith(openAiAssessor({ apiKey: KEY, fetch: garbled.fetch }).coverage(contextOf()), "assessment_malformed");
  assert.equal(garbled.sent.length, 2);

  const recovered = provider({ coverage: [{ nope: 1 }] });
  const coverage = await openAiAssessor({ apiKey: KEY, fetch: recovered.fetch }).coverage(contextOf());
  assert.equal(coverage.questions[0].addressed, true);

  const deliveryGarbled = provider({ delivery: [{ score: "high" }, { score: "high" }] });
  await failsWith(openAiAssessor({ apiKey: KEY, fetch: deliveryGarbled.fetch }).assessDelivery(contextOf(), loaded(synthRecording({ seconds: 40, speech: [[1, 39]] }))), "delivery_malformed");

  const refusal = provider({ responses: () => ok({ status: "completed", output: [{ type: "message", content: [{ type: "refusal", refusal: "no" }] }] }) });
  await failsWith(openAiAssessor({ apiKey: KEY, fetch: refusal.fetch }).coverage(contextOf()), "assessment_refused");

  const unfinished = provider({ responses: () => ok({ status: "incomplete", output: [] }) });
  await failsWith(openAiAssessor({ apiKey: KEY, fetch: unfinished.fetch }).coverage(contextOf()), "assessment_incomplete");

  const denied = provider({ responses: () => new Response(`{"error":{"message":"Incorrect API key ${KEY}"}}`, { status: 401 }) });
  await failsWith(openAiAssessor({ apiKey: KEY, fetch: denied.fetch }).coverage(contextOf()), "assessment_failed:401");
});

/* ------------------------------ the whole service ------------------------------ */

function requestFor(bytes: Uint8Array, mode: EvaluationRequest["mode"]): EvaluationRequest {
  return {
    response: {
      id: "r-1",
      response_key: "A",
      availability: "recorded",
      files: [{ path: "responses/11111111-1111-4111-8111-111111111111/s-1/r-1/1.wav", mime: "audio/wav", bytes: bytes.byteLength, duration_ms: 40_000 }],
    },
    rubric: activeRubric(5),
    set: SET,
    mode,
  };
}

test("through the pipeline: a scored evaluation on located quotes, with versions that name the models and the prompt; nothing names the student", async () => {
  const { fetch, sent } = provider();
  const service = openAiEvaluation({ apiKey: KEY, fetch });
  const bytes = synthRecording({ seconds: 40, speech: [[1, 39]] });
  const outcome = await evaluateResponse({ loadAudio: async () => bytes, ...service }, requestFor(bytes, "practice"));

  assert.equal(outcome.score.status, "scored");
  assert.deepEqual(outcome.review_flags, []);
  assert.equal(outcome.second_pass, null);
  assert.ok(outcome.criteria && outcome.coverage);
  for (const key of ["topic_development", "vocabulary", "language"] as const) assert.ok(outcome.criteria[key].evidence.every((quote) => quote.verified), key);
  assert.equal(outcome.criteria.delivery.basis, "audio");
  assert.equal(outcome.coverage.questions_answered, 2);
  assert.equal(outcome.audio.transcript_agreement !== null && outcome.audio.transcript_agreement >= 0.6, true);
  assert.equal(outcome.versions.prompt, EVALUATION_PROMPT_VERSION);
  assert.deepEqual(outcome.versions.models, {
    transcription: "gpt-transcribe",
    second_transcription: "whisper-1",
    assessor: "gpt-6.2-sol",
    assessor_effort: "low",
    second_assessor: "gpt-6.2-sol",
    delivery: "gpt-audio-1.5",
  });

  // Two transcriptions, two text calls, one hearing; the storage path (her ids) reaches no provider.
  assert.equal(sent.length, 5);
  assert.equal(JSON.stringify(sent.map((one) => one.json)).includes("11111111-1111-4111-8111-111111111111"), false);
  for (const one of sent) if (one.form) assert.equal((one.form.get("file") as File).name, "answer-1.wav");
});

test("a simulation asks the second evaluator afresh: nothing of the first answer is sent to it", async () => {
  const { fetch, sent } = provider();
  const service = openAiEvaluation({ apiKey: KEY, fetch });
  const bytes = synthRecording({ seconds: 40, speech: [[1, 39]] });
  const outcome = await evaluateResponse({ loadAudio: async () => bytes, ...service }, requestFor(bytes, "exam"));

  assert.equal(outcome.second_pass?.ran, true);
  assert.equal(outcome.second_pass?.agrees, true);
  assert.equal(outcome.score.status, "scored");
  const text = sent.filter((one) => one.url === OPENAI_ASSESSOR.responsesUrl);
  const heard = sent.filter((one) => one.url === OPENAI_ASSESSOR.chatUrl);
  assert.equal(text.length, 4);
  assert.equal(heard.length, 2);
  // The second evaluator's requests are the first one's, word for word: it is told nothing of what the first answered.
  assert.deepEqual(text[2].json, text[0].json);
  assert.deepEqual(text[3].json, text[1].json);
});
