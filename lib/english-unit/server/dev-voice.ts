import "server-only";
/**
 * Aria's live voice and reading voice in the local development gate, with a
 * key of the developer's own: `EU_DEV_OPENAI_API_KEY` in `.env.local`.
 *
 * Only `dev-world.ts` imports this module, inside the gate, so a production
 * build has none of it (the dev world answers 404 there). The key is read
 * on every call, so adding or removing it needs no restart and no reset of
 * the world. It goes to the provider and nowhere else: it is never logged,
 * and a provider's error is logged by its status and a short excerpt with
 * anything that looks like a key removed.
 *
 * The adapters are the edge function's own (`voice/live-provider.ts`,
 * `voice/reading-provider.ts`): what works here is what production runs.
 */
import type { EuServices, ReadingService, VoiceService } from "@/supabase/functions/_shared/english-unit/services.ts";
import { liveVoiceService } from "@/supabase/functions/_shared/english-unit/voice/live-provider.ts";
import { speechReadingService } from "@/supabase/functions/_shared/english-unit/voice/reading-provider.ts";

const KEY_VARIABLE = "EU_DEV_OPENAI_API_KEY";

/** The developer's key as it is now, or null. Read on every call; the assessment uses it too (`dev-evaluation.ts`). */
export function devKey(): string | null {
  return process.env[KEY_VARIABLE]?.trim() || null;
}

let current: { key: string; voice: VoiceService; reading: ReadingService } | null = null;

function redact(text: string): string {
  return text.replace(/sk-[A-Za-z0-9_*.-]+/g, "sk-[removed]").replace(/Bearer\s+\S+/gi, "Bearer [removed]");
}

/** `fetch` that tells the terminal why a provider refused, without the key. */
export function telling(label: string): typeof fetch {
  return async (input, init) => {
    const response = await fetch(input, init);
    if (response.ok) return response;
    const text = await response.text().catch(() => "");
    console.warn(`[eu-dev] ${label}: provider answered ${response.status}: ${redact(text).replace(/\s+/g, " ").slice(0, 400)}`);
    return new Response(text, { status: response.status, statusText: response.statusText, headers: response.headers });
  };
}

/** Puts the voice services in place, or takes them away, by whether the key is set now. */
export function syncDevVoice(services: Pick<EuServices, "voice" | "reading">): void {
  const key = devKey();
  if (!key) {
    current = null;
    services.voice = null;
    services.reading = null;
    return;
  }
  if (!current || current.key !== key) {
    current = {
      key,
      voice: liveVoiceService({ apiKey: key, fetch: telling("live voice") }),
      reading: speechReadingService({ apiKey: key, fetch: telling("reading voice") }),
    };
  }
  services.voice = current.voice;
  services.reading = current.reading;
}
