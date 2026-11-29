"use client";

import { useEffect, useRef, useState } from "react";

/** Longest frame gap one step accepts (s), so a backgrounded tab resumes without a leap. */
const MAX_DT = 0.1;
/** Where the idle creep levels off while the real upload has not finished. */
const CREEP_CEILING = 92;

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

/**
 * One animation frame of the shown upload percentage (a float). Pure, so the
 * behaviour can be driven through a timeline outside React.
 *
 * - real target 100: climb at 60..140 %/s and land on exactly 100
 * - shown below the real target: catch up at 30..90 %/s, never a jump
 * - caught up while still uploading: creep toward CREEP_CEILING, quick at
 *   first and slowing as it rises, so a long request keeps moving
 * - caught up and no longer uploading below 100 (a failed upload): hold
 */
export function stepUploadProgress(
  value: number,
  target: number,
  uploading: boolean,
  dtSeconds: number,
): number {
  const dt = clamp(dtSeconds, 0, MAX_DT);
  if (target >= 100) {
    const speed = clamp((100 - value) * 6, 60, 140);
    return Math.min(100, value + speed * dt);
  }
  if (value < target) {
    const speed = clamp((target - value) * 5, 30, 90);
    return Math.min(target, value + speed * dt);
  }
  if (!uploading || value >= CREEP_CEILING) return value;
  return Math.min(CREEP_CEILING, value + (CREEP_CEILING - value) * 0.7 * dt);
}

/** Whole percent to show: 100 only once the real upload is done. */
export function displayUploadProgress(value: number, target: number): number {
  const whole = Math.floor(value);
  return target >= 100 ? Math.min(100, whole) : Math.min(99, whole);
}

/**
 * Turns the coarse upload milestones the service reports (for a real upload
 * 15, then 80 once the file is stored, then 100) into a percentage that
 * counts up one frame at a time. A drop of the real value (a new file was
 * picked, or the file was removed) snaps straight down; that adjustment
 * happens during render, like `useHeldTrue`, so no effect sets state
 * synchronously. Everything else is set from animation frames.
 */
export function useSmoothProgress(target: number, uploading: boolean): number {
  const [shown, setShown] = useState(() => displayUploadProgress(target, target));
  const [prevTarget, setPrevTarget] = useState(target);
  if (target !== prevTarget) {
    setPrevTarget(target);
    if (target < prevTarget) setShown(displayUploadProgress(target, target));
  }

  const valueRef = useRef(target);
  const lastTargetRef = useRef(target);

  useEffect(() => {
    if (target < lastTargetRef.current) valueRef.current = target;
    lastTargetRef.current = target;

    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const next = stepUploadProgress(
        valueRef.current,
        target,
        uploading,
        (now - last) / 1000,
      );
      last = now;
      valueRef.current = next;
      setShown(displayUploadProgress(next, target));
      const settled =
        target >= 100
          ? next >= 100
          : next >= target && (!uploading || next >= CREEP_CEILING);
      if (!settled) raf = window.requestAnimationFrame(tick);
    };
    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, [target, uploading]);

  return shown;
}
