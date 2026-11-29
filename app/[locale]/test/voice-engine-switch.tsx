"use client";

import { useEffect } from "react";
import { useLocale } from "next-intl";
import { setVoiceEngineOverride, type VoiceEngine } from "@/lib/realtime/voice-adapter";
import { writeSkinCookie } from "@/lib/theme/skin";

/**
 * Stores the engine and the Ocean skin for this browser, then continues to
 * the student area. A full page load (not a client navigation) so the
 * server renders the new skin from the first byte (`<html data-skin>`).
 */
export function VoiceEngineSwitch({ engine }: { engine: VoiceEngine }) {
  const locale = useLocale();
  useEffect(() => {
    const on = engine === "live";
    setVoiceEngineOverride(on ? "live" : null);
    writeSkinCookie(on);
    window.location.replace(`/${locale}/student`);
  }, [engine, locale]);
  return null;
}
