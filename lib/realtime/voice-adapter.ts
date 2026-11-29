/**
 * What the interview room needs from a voice engine, whichever one runs:
 *   - "realtime": OpenAI Realtime (`OpenAIRealtimeAdapter`), the original engine
 *   - "live":     OpenAI GPT-Live (`LiveAdapter`), full duplex with a
 *                 reasoning engine behind the voice
 *
 * ENGINE CHOICE, first match wins:
 *   1. Arabic interviews always use Realtime (Live speaks Hebrew and English).
 *   2. A per-browser override, stored in localStorage: open
 *      podtask.org/test once (switches to Live and continues to the student
 *      area; `/test?off` switches back), or any page with `?voice=live`,
 *      `?voice=realtime` or `?voice=default`. This moves a browser to the
 *      other engine without a rebuild, also in the middle of a demo.
 *   3. The experiment's own addresses run Live: a host that starts with
 *      `test.` (test.podtask.org) or a Vercel preview of the `test` branch.
 *      The main product's addresses never match, so merging this code does
 *      not change what podtask.org runs.
 *   4. `NEXT_PUBLIC_REALTIME_ADAPTER=live` makes Live the default; `openai`
 *      keeps Realtime.
 */
import { VOICE_ENGINE_DEFAULT } from "@/lib/env";

export type VoiceEngine = "realtime" | "live";

/** Extra timing some engines attach to a finished turn. */
export interface VoiceTurnInfo {
  /** Wall-clock ms when the turn's speech began. */
  startedAt?: number;
  endedAt?: number;
  /** The other side was speaking during this turn. */
  overlappedHost?: boolean;
}

export interface VoiceAdapter {
  readonly engine: VoiceEngine;
  setMicEnabled(enabled: boolean): boolean;
  isMicEnabled(): boolean;
  /** True while a response the room must not talk over is being generated. */
  isResponseActive(): boolean;
  cancelActiveResponse(): void;
  /** Steer the host with a room directive ("[SYSTEM NOTE] ..."). */
  sendUserText(text: string): void;
  /** Ask the host for the spoken goodbye. */
  requestFarewell(instructions: string): void;
  respondToTool(
    callId: string,
    output: unknown,
    options?: { followUpInstructions?: string; createResponse?: boolean },
  ): void;
  /** Finish buffered transcript turns now (engines that group them by timers). */
  flush(): void;
  disconnect(): void;
}

const OVERRIDE_KEY = "podtask.voiceEngine";

/** Sets (or, with null, clears) this browser's engine override. */
export function setVoiceEngineOverride(engine: VoiceEngine | null): void {
  if (typeof window === "undefined") return;
  try {
    if (engine) window.localStorage.setItem(OVERRIDE_KEY, engine);
    else window.localStorage.removeItem(OVERRIDE_KEY);
  } catch {
    /* private mode: nothing is stored */
  }
}

/** Stores a `?voice=` parameter of the current page, if there is one. */
export function captureVoiceEngineParam(): void {
  if (typeof window === "undefined") return;
  try {
    const param = new URLSearchParams(window.location.search).get("voice");
    if (param === "live" || param === "realtime") {
      window.localStorage.setItem(OVERRIDE_KEY, param);
    } else if (param === "default") {
      window.localStorage.removeItem(OVERRIDE_KEY);
    }
  } catch {
    /* private mode: the parameter only applies to this page load */
  }
}

function readOverride(): VoiceEngine | null {
  if (typeof window === "undefined") return null;
  captureVoiceEngineParam();
  try {
    const param = new URLSearchParams(window.location.search).get("voice");
    if (param === "live" || param === "realtime") return param;
    if (param === "default") return null;
    const stored = window.localStorage.getItem(OVERRIDE_KEY);
    return stored === "live" || stored === "realtime" ? stored : null;
  } catch {
    return null;
  }
}

/** True on the experiment's own addresses (see ENGINE CHOICE, rule 3). */
export function isExperimentHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host.startsWith("test.") || host.includes("-git-test-");
}

/** The engine a real (non-mock) session should start on. */
export function resolveVoiceEngine(interviewLanguage: string): VoiceEngine {
  if (interviewLanguage === "ar") return "realtime";
  const override = readOverride();
  if (override) return override;
  if (typeof window !== "undefined" && isExperimentHost(window.location.hostname)) return "live";
  return VOICE_ENGINE_DEFAULT;
}
