"use client";

import { useEffect } from "react";
import { captureVoiceEngineParam } from "@/lib/realtime/voice-adapter";

/**
 * Remembers a `?voice=live|realtime|default` query parameter from any page,
 * so the interview room (reached later by navigation, without the
 * parameter) starts on that engine. Renders nothing: the orange
 * "test · Live" strip was removed at the owner's request (2026-11-29);
 * a browser leaves the experiment with /test?off.
 */
export function VoiceEngineParam() {
  useEffect(() => {
    captureVoiceEngineParam();
  }, []);
  return null;
}
