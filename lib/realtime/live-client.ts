"use client";

import { createClient } from "@/lib/supabase/client";
import {
  normalizeInterviewLanguage,
  type InterviewLanguage,
} from "@/lib/student/interview-language";

export interface LiveSessionAnswer {
  sessionId: string;
  /** SDP answer for the peer connection. */
  sdp: string;
  model: string;
  /** The reasoning engine behind the voice. */
  backendModel: string;
  voice: string;
  language: InterviewLanguage;
}

/**
 * Creates a GPT-Live session through the `live-session` edge function: the
 * browser's SDP offer goes to our server, which builds the session and
 * exchanges it with OpenAI. Throws an Error whose message is the server's
 * error code (`at_capacity`, `live_language_unsupported`, `openai_error_403`,
 * ...), so the room can tell a refusal from a transport failure and fall
 * back to the Realtime engine.
 */
export async function createLiveSession(
  interviewId: string,
  offerSdp: string,
): Promise<LiveSessionAnswer> {
  const sb = createClient();
  const { data, error } = await sb.functions.invoke<
    | {
        ok: true;
        sessionId: string;
        sdp: string;
        model: string;
        backendModel: string;
        voice: string;
        language?: string;
      }
    | { ok: false; error: string }
  >("live-session", { body: { interviewId, sdp: offerSdp } });

  if (error) {
    const ctx = (error as { context?: Response }).context;
    let code: string | null = null;
    if (ctx && typeof ctx.clone === "function") {
      try {
        const body = (await ctx.clone().json()) as { error?: unknown } | null;
        if (body && typeof body.error === "string" && body.error) code = body.error;
      } catch {
        // not JSON
      }
    }
    throw new Error(code ?? `live_session_invoke_failed: ${error.message}`);
  }
  if (!data || !("ok" in data) || !data.ok) {
    throw new Error(data && "error" in data ? data.error : "live_session_unknown_error");
  }
  return {
    sessionId: data.sessionId,
    sdp: data.sdp,
    model: data.model,
    backendModel: data.backendModel,
    voice: data.voice,
    language: normalizeInterviewLanguage(data.language),
  };
}

/**
 * Stores one session's measurements (connect time, voice latency, delegation
 * times, usage, estimated cost). Numbers and short codes only; the server
 * drops anything else. Best-effort.
 */
export function reportLiveMetrics(
  interviewId: string,
  metrics: Record<string, number | number[] | string | boolean | null>,
): void {
  try {
    const sb = createClient();
    void sb.functions
      .invoke("live-session", { body: { action: "report", interviewId, metrics } })
      .catch(() => {});
  } catch {
    /* best-effort */
  }
}
