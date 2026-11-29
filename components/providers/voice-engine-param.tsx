"use client";

import { useEffect } from "react";
import { captureVoiceEngineParam } from "@/lib/realtime/voice-adapter";

/**
 * Remembers a `?voice=live|realtime|default` query parameter from any page,
 * so the interview room (reached later by navigation, without the
 * parameter) starts on that engine. Renders nothing.
 */
export function VoiceEngineParam() {
  useEffect(() => {
    captureVoiceEngineParam();
  }, []);
  return null;
}
