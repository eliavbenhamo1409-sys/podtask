"use client";

import { useLayoutEffect, type RefObject } from "react";

/**
 * Scales a page down (CSS `zoom`) until it fits the window height below the
 * sticky top bar, so the one-screen prep page never needs scrolling on a
 * laptop. Never scales up, never below `min` (then the page scrolls), and
 * does nothing on narrow windows, where the layout stacks and scrolls.
 *
 * The element exposes the factor as `--fit-zoom`; its CSS applies
 * `zoom: var(--fit-zoom)` and divides its min-height by it, so the zoomed
 * page still fills the window. Re-fits on resize and whenever the content
 * changes size (camera on, a warning appears, the plan arrives).
 */
export function useFitToScreen(
  ref: RefObject<HTMLElement | null>,
  {
    min = 0.8,
    minWidth = 720,
    offsetSelector = ".topbar",
    /** What to watch for size changes: content, not boxes stretched to fill the screen. */
    observe = ":scope > *",
  } = {},
) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof window === "undefined") return;
    let frame = 0;

    const fit = () => {
      frame = 0;
      if (window.innerWidth < minWidth) {
        el.style.setProperty("--fit-zoom", "1");
        return;
      }
      const bar = document.querySelector(offsetSelector);
      const avail = window.innerHeight - (bar ? bar.getBoundingClientRect().height : 0);
      // Natural height: without the fill-the-window min-height.
      el.style.minHeight = "0px";
      const heightAt = (z: number) => {
        el.style.setProperty("--fit-zoom", String(z));
        return el.getBoundingClientRect().height;
      };
      let best = 1;
      let h = heightAt(1);
      if (h > avail) {
        // Content height shrinks a bit faster than the factor (fewer wrapped
        // lines at a wider CSS width), so walk up from the first guess.
        best = Math.max(min, avail / h);
        for (let i = 0; i < 3 && best < 1; i++) {
          h = heightAt(best);
          if (h > avail + 1) {
            best = Math.max(min, best * (avail / h));
            if (best === min) break;
          } else {
            const next = Math.min(1, best * (avail / h));
            if (next - best < 0.005) break;
            if (heightAt(next) <= avail + 1) best = next;
            else break;
          }
        }
      }
      el.style.setProperty("--fit-zoom", best.toFixed(3));
      el.style.minHeight = "";
    };

    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(fit);
    };
    fit();
    const ro = new ResizeObserver(schedule);
    const watch = () => {
      ro.disconnect();
      for (const node of Array.from(el.querySelectorAll(observe))) ro.observe(node);
    };
    watch();
    // Parts appear and disappear (the address question, a warning, the
    // camera preview): watch the new set and fit again.
    const mo = new MutationObserver(() => {
      watch();
      schedule();
    });
    mo.observe(el, { childList: true, subtree: true });
    window.addEventListener("resize", schedule);
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      ro.disconnect();
      mo.disconnect();
      window.removeEventListener("resize", schedule);
    };
  }, [ref, min, minWidth, offsetSelector, observe]);
}
