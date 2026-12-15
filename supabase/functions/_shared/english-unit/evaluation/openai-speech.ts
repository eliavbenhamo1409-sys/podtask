/**
 * Transcription of a recorded answer: the `SpeechProvider` the local
 * development gate wires with the developer's own key. The unit's edge
 * function does not wire it (`eu/index.ts`): turning on an automatic
 * assessment in production is the owner's decision.
 *
 * Two models hear each file, at the same time:
 * - the transcript is `gpt-transcribe`'s (`POST /v1/audio/transcriptions`).
 *   It keeps the words as spoken, mistakes, repetitions and fillers
 *   included, and writes speech in another language in that language,
 *   never translated;
 * - `whisper-1` gives the second transcription the pipeline compares it
 *   with (`transcriptAgreement`). A transcript the two do not agree on is
 *   not graded. Whisper translates speech in another language into
 *   English, so an answer with much Hebrew in it fails that check and goes
 *   to a person before the share of English is looked at. When the second
 *   model fails, there is no second transcription (`null`) and the answer
 *   is judged on the first alone.
 *
 * What comes back that code decides, not a model:
 * - times: the transcription model gives none, so each file is one segment
 *   over the speech that code found in it (`measurement.speech`), as the
 *   contract says (`SpeechAnalysis.segments`);
 * - languages: each word's alphabet is counted (Latin letters as English,
 *   Hebrew, Arabic, Cyrillic). The model's own language list names one
 *   language for a whole file, even half in Hebrew, so it is not used.
 *
 * Each file is sent alone, as its sound and nothing else: no storage path
 * (the pipeline hands over `recording-N.wav`), no student, no session.
 * Nothing here reads the environment or logs. A failure throws a short code
 * with the provider's status, never its body; the pipeline turns it into
 * `transcription_unavailable` and asks again on the next call.
 */
import type { TranscriptSegment } from "../tables.ts";
import type { LoadedAudio, SpeechAnalysis, SpeechProvider } from "./types.ts";
import { parseWav, type AudioMeasurement } from "./wav.ts";

export const OPENAI_SPEECH = {
  url: "https://api.openai.com/v1/audio/transcriptions",
  model: "gpt-transcribe",
  secondModel: "whisper-1",
  /** The endpoint's limit for one file. */
  maxFileBytes: 25 * 1024 * 1024,
  timeoutMs: 60_000,
  /** One more try after a refusal of this kind or a dropped connection, after this pause. */
  retryStatuses: [429, 500, 502, 503, 504],
  retryAfterMs: 1_500,
} as const;

export interface OpenAiSpeechOptions {
  apiKey: string;
  fetch?: typeof fetch;
  model?: string;
  /** Null: no second transcription. */
  secondModel?: string | null;
}

function modelId(value: string | null | undefined, fallback: string): string {
  return value && /^[a-z0-9][a-z0-9.-]{1,60}$/.test(value) ? value : fallback;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** One transcription of one file. Throws a short code. */
async function transcribeFile(send: typeof fetch, apiKey: string, model: string, bytes: Uint8Array, name: string): Promise<string> {
  if (bytes.byteLength > OPENAI_SPEECH.maxFileBytes) throw new Error("transcription_file_too_large");
  for (let attempt = 1; ; attempt++) {
    const form = new FormData();
    form.append("model", model);
    form.append("response_format", "json");
    form.append("file", new Blob([new Uint8Array(bytes)], { type: "audio/wav" }), name);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), OPENAI_SPEECH.timeoutMs);
    let response: Response;
    try {
      response = await send(OPENAI_SPEECH.url, { method: "POST", headers: { Authorization: `Bearer ${apiKey}` }, body: form, signal: controller.signal });
    } catch {
      clearTimeout(timer);
      if (attempt === 1 && !controller.signal.aborted) {
        await wait(OPENAI_SPEECH.retryAfterMs);
        continue;
      }
      throw new Error(controller.signal.aborted ? "transcription_timeout" : "transcription_unreachable");
    }
    clearTimeout(timer);
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      if (attempt === 1 && (OPENAI_SPEECH.retryStatuses as readonly number[]).includes(response.status)) {
        await wait(OPENAI_SPEECH.retryAfterMs);
        continue;
      }
      throw new Error(`transcription_failed:${response.status}`);
    }
    const body = (await response.json().catch(() => null)) as { text?: unknown } | null;
    if (!body || typeof body.text !== "string") throw new Error("transcription_malformed");
    return body.text.replace(/\s+/g, " ").trim();
  }
}

/** Seconds of sound in a WAV file, read from the file itself. */
function wavSeconds(bytes: Uint8Array): number {
  const audio = parseWav(bytes);
  return audio.samples.length / audio.sampleRate;
}

const SCRIPTS: ReadonlyArray<{ code: string; letters: RegExp }> = [
  { code: "he", letters: /[֐-׿]/ },
  { code: "ar", letters: /[؀-ۿݐ-ݿ]/ },
  { code: "ru", letters: /[Ѐ-ӿ]/ },
  { code: "en", letters: /[A-Za-z]/ },
];

/**
 * The share of the words written in each alphabet, Latin letters counted as
 * English. Words with no letters (numbers) are left out; a word in another
 * alphabet counts as `und`. Empty when the text has no words.
 */
export function languageShares(text: string): Array<{ code: string; share: number }> {
  const counts = new Map<string, number>();
  let total = 0;
  for (const word of text.split(/\s+/)) {
    if (!/\p{L}/u.test(word)) continue;
    const code = SCRIPTS.find((script) => script.letters.test(word))?.code ?? "und";
    counts.set(code, (counts.get(code) ?? 0) + 1);
    total += 1;
  }
  if (total === 0) return [];
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([code, count]) => ({ code, share: count / total }));
}

/** One segment per file over the speech code found in it, or over the whole file when none was found. */
function segmentFor(id: string, text: string, from: number, to: number, measurement: AudioMeasurement): TranscriptSegment {
  const inside = measurement.speech.filter((region) => region.to > from && region.from < to);
  if (inside.length === 0) return { id, from, to, text };
  return { id, from: Math.max(from, inside[0].from), to: Math.min(to, inside[inside.length - 1].to), text };
}

export function openAiSpeech(options: OpenAiSpeechOptions): SpeechProvider {
  const send = options.fetch ?? fetch;
  const model = modelId(options.model, OPENAI_SPEECH.model);
  const secondModel = options.secondModel === null ? null : modelId(options.secondModel, OPENAI_SPEECH.secondModel);
  return {
    name: `openai:${model}${secondModel ? `+${secondModel}` : ""}`,
    async transcribe(audio: LoadedAudio[], measurement: AudioMeasurement): Promise<SpeechAnalysis> {
      if (audio.length === 0) throw new Error("transcription_no_audio");
      const files = audio.map((item, index) => ({ bytes: item.bytes, name: `answer-${index + 1}.wav`, seconds: wavSeconds(item.bytes) }));
      const [first, second] = await Promise.all([
        Promise.all(files.map((file) => transcribeFile(send, options.apiKey, model, file.bytes, file.name))),
        secondModel
          ? Promise.all(files.map((file) => transcribeFile(send, options.apiKey, secondModel, file.bytes, file.name))).catch(() => null)
          : Promise.resolve(null),
      ]);
      const segments: TranscriptSegment[] = [];
      let offset = 0;
      files.forEach((file, index) => {
        const text = first[index];
        if (text) segments.push(segmentFor(`s${segments.length + 1}`, text, offset, offset + file.seconds, measurement));
        offset += file.seconds;
      });
      return {
        segments,
        languages: languageShares(first.join(" ")),
        second_transcript: second ? second.join(" ").trim() : null,
      };
    },
  };
}
