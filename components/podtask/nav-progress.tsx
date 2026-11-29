"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";

/**
 * A thin teal line across the top while a route loads (DESIGN.md §8). It
 * starts on the click itself, so every click answers at once, and finishes
 * when the new URL commits. Same-page links, new tabs, downloads and
 * modified clicks are ignored. Ocean skin only (mounted by the root layout).
 */
export function NavProgress() {
  const pathname = usePathname();
  const search = useSearchParams();
  const [phase, setPhase] = useState<"idle" | "loading" | "done">("idle");
  const timer = useRef<number | null>(null);

  useEffect(() => {
    const onClick = (ev: MouseEvent) => {
      if (ev.defaultPrevented || ev.button !== 0) return;
      if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
      const a = (ev.target as Element | null)?.closest?.("a");
      if (!a || !a.href || a.target === "_blank" || a.hasAttribute("download")) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      setPhase("loading");
      if (timer.current) window.clearTimeout(timer.current);
      // Never leave the line hanging (an aborted or failed navigation).
      timer.current = window.setTimeout(() => setPhase("idle"), 12000);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  // The URL committed: finish the line and fade it out.
  const key = `${pathname}?${search?.toString() ?? ""}`;
  const [lastKey, setLastKey] = useState(key);
  if (key !== lastKey) {
    setLastKey(key);
    if (phase === "loading") setPhase("done");
  }
  useEffect(() => {
    if (phase !== "done") return;
    const id = window.setTimeout(() => setPhase("idle"), 420);
    return () => window.clearTimeout(id);
  }, [phase]);

  if (phase === "idle") return null;
  return (
    <div className="nav-progress" data-done={phase === "done" ? "true" : undefined} aria-hidden>
      <span />
    </div>
  );
}
