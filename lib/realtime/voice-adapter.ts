/**
 * What the interview room needs from a voice engine, whichever one runs:
 *   - "realtime": OpenAI Realtime (`OpenAIRealtimeAdapter`), the original engine
 *   - "live":     OpenAI GPT-Live (`LiveAdapter`), full duplex with a
 *                 reasoning engine behind the voice
 *
 * ENGINE CHOICE. `NEXT_PUBLIC_REALTIME_ADAPTER=live` makes Live the default
 * for real sessions; `openai` keeps Realtime. A per-browser override wins
 * over both, so a session can be moved to the other engine without a
 * rebuild: open any room URL with `?voice=live` or `?voice=realtime` once
 * (stored in localStorage; `?voice=default` clears it). Arabic interviews
 * always use Realtime: the Live engine speaks Hebrew and English.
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

function readOverride(): VoiceEngine | null {
  if (typeof window === "undefined") return null;
  try {
    const param = new URLSearchParams(window.location.search).get("voice");
    if (param === "live" || param === "realtime") {
      window.localStorage.setItem(OVERRIDE_KEY, param);
      return param;
    }
    if (param === "default") {
      window.localStorage.removeItem(OVERRIDE_KEY);
      return null;
    }
    const stored = window.localStorage.getItem(OVERRIDE_KEY);
    return stored === "live" || stored === "realtime" ? stored : null;
  } catch {
    return null;
  }
}

/** The engine a real (non-mock) session should start on. */
export function resolveVoiceEngine(interviewLanguage: string): VoiceEngine {
  if (interviewLanguage === "ar") return "realtime";
  return readOverride() ?? VOICE_ENGINE_DEFAULT;
}
