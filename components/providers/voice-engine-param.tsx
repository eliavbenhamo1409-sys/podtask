"use client";

import { useEffect, useSyncExternalStore } from "react";
import { useLocale } from "next-intl";
import { usePathname } from "@/lib/i18n/navigation";
import {
  captureVoiceEngineParam,
  resolveVoiceEngine,
} from "@/lib/realtime/voice-adapter";

// localStorage changes from other tabs; this tab re-reads on every render
// (each navigation re-renders, see usePathname below).
function subscribe(onChange: () => void): () => void {
  window.addEventListener("storage", onChange);
  return () => window.removeEventListener("storage", onChange);
}
const liveModeSnapshot = () => resolveVoiceEngine("he") === "live";
const serverSnapshot = () => false;

const TEST_ORANGE = "#c2410c";

/**
 * Two jobs, on every page:
 *   1. Remembers a `?voice=live|realtime|default` query parameter, so the
 *      interview room (reached later by navigation, without the parameter)
 *      starts on that engine.
 *   2. While this browser runs the GPT-Live experiment (podtask.org/test),
 *      shows it: a thin orange strip across the top with a "test · Live"
 *      tag and a way out. Nothing is rendered for everyone else.
 */
export function VoiceEngineParam() {
  const locale = useLocale();
  // Re-render on navigation so the tag appears right after /test.
  usePathname();
  useEffect(() => {
    captureVoiceEngineParam();
  }, []);
  const live = useSyncExternalStore(subscribe, liveModeSnapshot, serverSnapshot);
  if (!live) return null;
  const he = locale === "he";
  return (
    <>
      <div
        aria-hidden
        style={{
          position: "fixed",
          top: 0,
          left: 0,
          right: 0,
          height: 3,
          background: TEST_ORANGE,
          zIndex: 2147483000,
          pointerEvents: "none",
        }}
      />
      <div
        role="status"
        dir={he ? "rtl" : "ltr"}
        style={{
          position: "fixed",
          top: 0,
          left: "50%",
          transform: "translateX(-50%)",
          zIndex: 2147483001,
          display: "flex",
          alignItems: "center",
          gap: 10,
          padding: "3px 12px 5px",
          borderRadius: "0 0 10px 10px",
          background: TEST_ORANGE,
          color: "#fff",
          font: "600 12px/1.2 system-ui, -apple-system, sans-serif",
          boxShadow: "0 2px 8px rgba(0, 0, 0, 0.18)",
          whiteSpace: "nowrap",
        }}
      >
        <span>{he ? "test · מנוע Live" : "test · Live engine"}</span>
        <a
          href={`/${locale}/test?off`}
          style={{ color: "#fff", opacity: 0.85, textDecoration: "underline" }}
        >
          {he ? "יציאה" : "exit"}
        </a>
      </div>
    </>
  );
}
