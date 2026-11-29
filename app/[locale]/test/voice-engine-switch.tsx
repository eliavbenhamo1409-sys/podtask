"use client";

import { useEffect } from "react";
import { useRouter } from "@/lib/i18n/navigation";
import { setVoiceEngineOverride, type VoiceEngine } from "@/lib/realtime/voice-adapter";

/** Stores the engine for this browser, then continues to the student area. */
export function VoiceEngineSwitch({ engine }: { engine: VoiceEngine }) {
  const router = useRouter();
  useEffect(() => {
    setVoiceEngineOverride(engine === "live" ? "live" : null);
    router.replace("/student");
  }, [engine, router]);
  return null;
}
