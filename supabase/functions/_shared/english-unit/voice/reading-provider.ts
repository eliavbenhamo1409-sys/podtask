/**
 * The fixed lines of a step, read aloud in a natural voice: the
 * `ReadingService` the unit's edge function wires when its key is set
 * (`eu/index.ts`), and the local development gate wires with a key of its
 * own.
 *
 * A speech synthesis (`POST /v1/audio/speech`): it turns the given text into
 * sound and never writes text of its own, so the words are the line's
 * words. The delivery instruction asks for a natural reading and changes
 * no word. It is sent the line and nothing else: no student, no session.
 *
 * Clips are kept in memory, per server instance, by their text: a line
 * read once is not paid for again while the instance lives, and a client
 * that asks in a loop costs at most one synthesis per line per instance.
 *
 * The provider retires its current speech models on 2027-01-06
 * (docs/english-unit/VOICE-PERFORMANCE.md). The model is an option, and a
 * failure of any kind leaves the line to the device voice, so a retired
 * model degrades to today's reading, never to silence. Clips rendered and
 * checked in advance are the lasting path; that choice is the owner's.
 *
 * Nothing here reads the environment or logs. Errors carry a short code and
 * the provider's status, never its body.
 */
import type { ReadingService } from "../services.ts";

export const SPEECH_READING = {
  url: "https://api.openai.com/v1/audio/speech",
  model: "gpt-4o-mini-tts",
  voice: "marin",
  /** How the line is said, never what is said. Only models that take instructions are sent it. */
  instructions:
    "Read the text exactly as written, word for word, for a high-school student who is learning English: clear, warm and natural, at a calm pace. Do not add, drop or change any word.",
  modelsWithInstructions: ["gpt-4o-mini-tts"],
  /** A line longer than this is not a line of ours. */
  maxChars: 1000,
  /** A clip larger than this is not a clip of one line. */
  maxClipBytes: 2 * 1024 * 1024,
  cacheEntries: 200,
  cacheBytes: 8 * 1024 * 1024,
  timeoutMs: 15_000,
} as const;

export interface SpeechReadingOptions {
  apiKey: string;
  fetch?: typeof fetch;
  model?: string;
  voice?: string;
}

interface Clip {
  audio: Uint8Array;
  mime: string;
}

export function speechReadingService(options: SpeechReadingOptions): ReadingService {
  const send = options.fetch ?? fetch;
  const model = options.model && /^[a-z0-9.-]{2,40}$/.test(options.model) ? options.model : SPEECH_READING.model;
  const voice = options.voice && /^[a-z]{2,20}$/.test(options.voice) ? options.voice : SPEECH_READING.voice;
  // Insertion order is recency: a hit moves to the end, the oldest go first.
  const cache = new Map<string, Clip>();
  let cachedBytes = 0;

  function remember(text: string, clip: Clip): void {
    cache.set(text, clip);
    cachedBytes += clip.audio.byteLength;
    for (const [key, old] of cache) {
      if (cache.size <= SPEECH_READING.cacheEntries && cachedBytes <= SPEECH_READING.cacheBytes) break;
      cache.delete(key);
      cachedBytes -= old.audio.byteLength;
    }
  }

  return {
    name: `openai:${model}:${voice}`,
    async read(raw) {
      const text = raw.replace(/\s+/g, " ").trim();
      if (text === "" || text.length > SPEECH_READING.maxChars) throw new Error("reading_bad_line");
      const hit = cache.get(text);
      if (hit) {
        cache.delete(text);
        cache.set(text, hit);
        return hit;
      }
      const body: Record<string, unknown> = { model, voice, input: text, response_format: "mp3" };
      if ((SPEECH_READING.modelsWithInstructions as readonly string[]).includes(model)) body.instructions = SPEECH_READING.instructions;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), SPEECH_READING.timeoutMs);
      let response: Response;
      try {
        response = await send(SPEECH_READING.url, {
          method: "POST",
          headers: { Authorization: `Bearer ${options.apiKey}`, "Content-Type": "application/json" },
          body: JSON.stringify(body),
          signal: controller.signal,
        });
        if (!response.ok) {
          await response.body?.cancel().catch(() => {});
          throw new Error(`reading_status_${response.status}`);
        }
        const mime = (response.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
        if (!mime.startsWith("audio/")) throw new Error("reading_bad_response");
        const audio = new Uint8Array(await response.arrayBuffer());
        if (audio.byteLength === 0 || audio.byteLength > SPEECH_READING.maxClipBytes) throw new Error("reading_bad_response");
        const clip = { audio, mime };
        remember(text, clip);
        return clip;
      } catch (error) {
        if (error instanceof Error && error.message.startsWith("reading_")) throw error;
        throw new Error("reading_unreachable");
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
