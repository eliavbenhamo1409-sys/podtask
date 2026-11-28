/**
 * Live warnings on the student's camera self-view: a small sign that shows
 * only when the camera gives reasonable grounds for suspicion. Looking away
 * to think is normal: a few seconds down or to the side, or any time spent
 * looking up, never shows a sign. Reading something off the screen for about
 * half a minute does.
 *
 *   look_away       one look off the screen lasting `sustainedMs`. A look is
 *                   not broken by a short return to the screen (under
 *                   `returnGraceMs`, a reader glancing back up) or a short
 *                   tracking drop (under `trackingGraceMs`)
 *   glances         looks of at least `minEpisodeMs` adding up to
 *                   `windowAwayMs` of the last `windowMs`, over at least
 *                   `windowEpisodes` looks (reading in chunks)
 *   another_person  a multiple_faces interval is open (PresenceTracker)
 *   face_missing    a face_missing interval is open (PresenceTracker)
 *
 * "Off the screen" is measured against the student's own baseline (a running
 * median), so a camera mounted to the side or above a second monitor does not
 * count as looking away. Looking up is ignored, for the head and the eyes:
 * that is how people think, not how they read. Eye direction comes from MediaPipe face
 * blendshapes and is only read while the head is close to its baseline: with
 * the head turned, the eyes often counter-rotate to stay on the screen and
 * the two signals cannot be told apart.
 *
 * Pure module, no DOM: unit-tested in `tests/integrity/live-warning.test.ts`.
 */
import type { HeadPose } from "./head-pose";

/** Eye direction relative to the head, from face blendshapes. */
export interface EyeGaze {
  /**
   * Horizontal, -1..1. Which sign is which side depends on the model's
   * left/right naming, so only the magnitude is used.
   */
  h: number;
  /** eyeLookDown minus eyeLookUp, -1..1 (positive = down). */
  v: number;
  /** Mean eyeBlink, 0..1 (eye readings are unreliable when high). */
  blink: number;
}

interface BlendshapeCategory {
  categoryName: string;
  score: number;
}

export function eyeGazeFromBlendshapes(categories: ReadonlyArray<BlendshapeCategory> | null | undefined): EyeGaze | null {
  if (!categories || categories.length === 0) return null;
  const s = new Map<string, number>();
  for (const c of categories) {
    if (c && typeof c.categoryName === "string" && Number.isFinite(c.score)) s.set(c.categoryName, c.score);
  }
  const need = [
    "eyeLookInLeft",
    "eyeLookInRight",
    "eyeLookOutLeft",
    "eyeLookOutRight",
    "eyeLookDownLeft",
    "eyeLookDownRight",
    "eyeLookUpLeft",
    "eyeLookUpRight",
  ];
  if (!need.every((k) => s.has(k))) return null;
  const g = (k: string) => s.get(k) ?? 0;
  // Both eyes turned to the same side: one looks "out", the other "in".
  const h = (g("eyeLookOutLeft") + g("eyeLookInRight") - g("eyeLookInLeft") - g("eyeLookOutRight")) / 2;
  const v = (g("eyeLookDownLeft") + g("eyeLookDownRight") - g("eyeLookUpLeft") - g("eyeLookUpRight")) / 2;
  const blink = (g("eyeBlinkLeft") + g("eyeBlinkRight")) / 2;
  return { h, v, blink };
}

export type LiveWarningReason = "look_away" | "glances" | "another_person" | "face_missing";
/** What was off the screen: the head alone, the eyes alone, or both together. */
export type LookCue = "head" | "eyes" | "both";

/**
 * Sign conventions of the two signals, so the combined rule can tell "head
 * down and eyes down" (off the screen) from "head up and eyes down" (still
 * on the screen). MediaPipe's canonical face looks along +Z with +Y up and
 * +X on the subject's left; the matrix is column-major; blendshape "Left"
 * is the subject's own left eye (frames go to the model unmirrored). So a
 * nod down is a positive pitch, and a turn or a glance to the subject's own
 * left is a positive yaw and a positive eye `h`. Confirmed on 28 real
 * photographs run through this landmarker (values pinned in
 * `tests/integrity/live-warning.test.ts`).
 */
/** Multiply `pitchDeg` by this to get "degrees nodded down". */
export const PITCH_DOWN_SIGN = 1;
/** +1 when a positive `yawDeg` and a positive eye `h` point the same way. */
export const YAW_EYE_SAME_SIGN = 1;

export interface LiveWarning {
  reason: LiveWarningReason;
  /** What was off the screen (look_away / glances). */
  cue: LookCue | null;
  /** When the sign appeared (ms). */
  since: number;
}

export interface LiveWarningSample {
  at: number;
  faces: number;
  pose: HeadPose | null;
  eyes: EyeGaze | null;
  /** Open PresenceTracker intervals. */
  faceMissing: boolean;
  multipleFaces: boolean;
}

export interface LiveWarningThresholds {
  /** Head deviation from the baseline that counts as off the screen (enter / exit). */
  headYawEnterDeg: number;
  headYawExitDeg: number;
  headPitchEnterDeg: number;
  headPitchExitDeg: number;
  /** Above this head deviation the eyes alone are not judged (they may be compensating). */
  eyeIgnoreYawDeg: number;
  eyeIgnorePitchDeg: number;
  /** |h| deviation from the baseline (enter / exit). */
  eyeSideEnter: number;
  eyeSideExit: number;
  /** Downward v deviation from the baseline (enter / exit). */
  eyeDownEnter: number;
  eyeDownExit: number;
  /**
   * Combined rule: the head moderately off AND the eyes further the same
   * way (reading a page on the desk: head down 12°, eyes down too). Each
   * cue is divided by its own enter threshold; the sum enters at
   * `gazeEnter` and exits below `gazeExit`, with both cues at least their
   * minimum so one cue alone never gets there.
   */
  gazeHeadMinDeg: number;
  gazeEyeMin: number;
  gazeEnter: number;
  gazeExit: number;
  /**
   * Mean eyeBlink above which an eye reading is skipped. Looking down
   * lowers the upper lid, which raises eyeBlink to ~0.4-0.7, so only a
   * nearly closed eye is treated as unreadable.
   */
  blinkMax: number;
  /**
   * Exponential smoothing factor per `smoothingRefMs` of time, 0..1
   * (1 = none). Slower sampling smooths less per sample, so a look never
   * lingers for a whole extra (long) sample on a weak device.
   */
  smoothing: number;
  smoothingRefMs: number;
  /** One look away this long (first to last off-screen sample). */
  sustainedMs: number;
  /** A look ends only once the eyes have been back on the screen this long. */
  returnGraceMs: number;
  /** A look survives a tracking drop (no single face) this short. */
  trackingGraceMs: number;
  /** Off-screen time credited per sample at most (sampling slows on weak devices). */
  maxStepMs: number;
  /** The repeated-looks window. */
  windowMs: number;
  windowAwayMs: number;
  windowEpisodes: number;
  /** Shorter looks are thinking, not reading, and are not counted. */
  minEpisodeMs: number;
  /** No look-away warnings until the baseline has this many samples. */
  baselineMinSamples: number;
  baselineSize: number;
  /** The baseline never drifts further than this from straight ahead. */
  baselineMaxYawDeg: number;
  baselineMaxPitchDeg: number;
  baselineMaxEyeSide: number;
  baselineMaxEyeDown: number;
  /** A sign stays at least this long... */
  minVisibleMs: number;
  /** ...and this long after the cause is gone. */
  holdMs: number;
  /** At most one stored event per reason in this span. */
  eventCooldownMs: number;
}

export const LIVE_WARNING_DEFAULTS: LiveWarningThresholds = {
  headYawEnterDeg: 28,
  headYawExitDeg: 20,
  headPitchEnterDeg: 22,
  headPitchExitDeg: 15,
  eyeIgnoreYawDeg: 15,
  eyeIgnorePitchDeg: 12,
  eyeSideEnter: 0.35,
  eyeSideExit: 0.22,
  eyeDownEnter: 0.3,
  eyeDownExit: 0.18,
  gazeHeadMinDeg: 7,
  gazeEyeMin: 0.1,
  gazeEnter: 1,
  gazeExit: 0.65,
  blinkMax: 0.8,
  smoothing: 0.6,
  smoothingRefMs: 500,
  sustainedMs: 25_000,
  returnGraceMs: 2500,
  trackingGraceMs: 3000,
  maxStepMs: 2500,
  windowMs: 90_000,
  windowAwayMs: 54_000,
  windowEpisodes: 2,
  minEpisodeMs: 2000,
  baselineMinSamples: 15,
  baselineSize: 120,
  baselineMaxYawDeg: 20,
  baselineMaxPitchDeg: 20,
  baselineMaxEyeSide: 0.25,
  baselineMaxEyeDown: 0.35,
  minVisibleMs: 5000,
  holdMs: 3000,
  eventCooldownMs: 60_000,
};

export interface LiveWarningEvent {
  at: number;
  reason: LiveWarningReason;
  cue: LookCue | null;
  /** Off-screen time behind a look_away / glances warning. */
  awayMs: number | null;
  /** Looks counted for a glances warning. */
  episodes: number | null;
}

export interface LiveWarningDebug {
  faces: number;
  yaw: number | null;
  pitch: number | null;
  eyeSide: number | null;
  eyeDown: number | null;
  blink: number | null;
  /** Deviations from the baseline. */
  dYaw: number | null;
  dPitch: number | null;
  dEyeSide: number | null;
  dEyeDown: number | null;
  baselineSamples: number;
  /** Combined head+eye scores (1 = enter); null before the baselines settle. */
  downScore: number | null;
  sideScore: number | null;
  /** The look in progress (null = none) and its length so far. */
  off: LookCue | null;
  offMs: number;
  windowAwayMs: number;
  windowEpisodes: number;
}

export interface LiveWarningOutput {
  /** The sign changed (appeared, switched reason, or cleared). */
  changed: boolean;
  /** A new sign to store as an `integrity_warning` event. */
  event: LiveWarningEvent | null;
}

/** Off-screen time credited at one sample. */
interface Slice {
  at: number;
  ms: number;
}

/** One look away, possibly bridging short returns and tracking drops. */
interface Look {
  /** First off-screen sample. */
  start: number;
  /** Latest off-screen sample. */
  lastOff: number;
  slices: Slice[];
  /** A sign already used this look: it no longer counts toward glances. */
  consumed: boolean;
}

/** A finished look that counts toward the glances window. */
interface PastLook {
  end: number;
  slices: Slice[];
}

const PRIORITY: Record<LiveWarningReason, number> = {
  another_person: 4,
  face_missing: 3,
  look_away: 2,
  glances: 1,
};

function clamp(n: number, lim: number): number {
  return Math.max(-lim, Math.min(lim, n));
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

class Ring {
  private values: number[] = [];
  constructor(private readonly size: number) {}
  push(v: number): void {
    this.values.push(v);
    if (this.values.length > this.size) this.values.shift();
  }
  get length(): number {
    return this.values.length;
  }
  median(): number {
    return median(this.values);
  }
}

export class LiveWarningMonitor {
  private readonly th: LiveWarningThresholds;
  // Smoothed readings.
  private yaw: number | null = null;
  private pitch: number | null = null;
  private eyeSide: number | null = null;
  private eyeDown: number | null = null;
  private blink: number | null = null;
  // Baselines (running medians of the smoothed readings).
  private readonly baseYaw: Ring;
  private readonly basePitch: Ring;
  private readonly baseEyeSide: Ring;
  private readonly baseEyeDown: Ring;
  // Off-screen state.
  private headOff = false;
  private eyesOff = false;
  private gazeOff = false;
  private downScore: number | null = null;
  private sideScore: number | null = null;
  private prevAt: number | null = null;
  private look: Look | null = null;
  private offCue: LookCue | null = null;
  private past: PastLook[] = [];
  // The sign.
  private active: LiveWarning | null = null;
  private clearSince: number | null = null;
  private lastEventAt = new Map<LiveWarningReason, number>();
  private last: LiveWarningDebug | null = null;

  constructor(thresholds: Partial<LiveWarningThresholds> = {}) {
    this.th = { ...LIVE_WARNING_DEFAULTS, ...thresholds };
    this.baseYaw = new Ring(this.th.baselineSize);
    this.basePitch = new Ring(this.th.baselineSize);
    this.baseEyeSide = new Ring(this.th.baselineSize);
    this.baseEyeDown = new Ring(this.th.baselineSize);
  }

  get warning(): LiveWarning | null {
    return this.active;
  }

  get debug(): LiveWarningDebug | null {
    return this.last;
  }

  observe(sample: LiveWarningSample): LiveWarningOutput {
    const now = sample.at;
    const step = this.prevAt === null ? 0 : Math.min(Math.max(0, now - this.prevAt), this.th.maxStepMs);
    this.prevAt = now;
    this.trackLook(sample, step);
    this.past = this.past.filter((p) => p.end > now - this.th.windowMs);
    const window = this.windowStats(now);
    const look = this.look;
    const offMs = look ? look.lastOff - look.start : 0;
    this.last = { ...this.readings(sample.faces), off: look ? this.offCue : null, offMs, ...window };

    let cause: { reason: LiveWarningReason; cue: LookCue | null } | null = null;
    if (sample.multipleFaces) cause = { reason: "another_person", cue: null };
    else if (sample.faceMissing) cause = { reason: "face_missing", cue: null };
    else if (look && offMs >= this.th.sustainedMs) cause = { reason: "look_away", cue: this.offCue };
    else if (window.windowEpisodes >= this.th.windowEpisodes && window.windowAwayMs >= this.th.windowAwayMs) {
      cause = { reason: "glances", cue: this.offCue ?? "eyes" };
    }

    if (cause) {
      this.clearSince = null;
      const a = this.active;
      if (a && a.reason === cause.reason) {
        if (cause.cue && a.cue !== cause.cue && cause.reason === "look_away") a.cue = cause.cue;
        return { changed: false, event: null };
      }
      if (a && PRIORITY[a.reason] > PRIORITY[cause.reason]) return { changed: false, event: null };
      this.active = { reason: cause.reason, cue: cause.cue, since: now };
      const event = this.maybeEvent(now, cause.reason, cause.cue, cause.reason === "glances" ? window : { offMs });
      // A look sign starts the pattern over: the looks behind it never feed
      // a second sign, which needs fresh evidence.
      if (cause.reason === "glances" || cause.reason === "look_away") {
        this.past = [];
        if (this.look) this.look.consumed = true;
      }
      return { changed: true, event };
    }

    if (!this.active) return { changed: false, event: null };
    if (this.clearSince === null) this.clearSince = now;
    if (now - this.active.since >= this.th.minVisibleMs && now - this.clearSince >= this.th.holdMs) {
      this.active = null;
      this.clearSince = null;
      return { changed: true, event: null };
    }
    return { changed: false, event: null };
  }

  /**
   * Nothing is known any more (tab hidden, camera off, tracking lost): drop
   * the sign and any look in progress. The baseline is kept.
   */
  reset(): boolean {
    this.headOff = false;
    this.eyesOff = false;
    this.gazeOff = false;
    this.downScore = this.sideScore = null;
    this.prevAt = null;
    this.look = null;
    this.offCue = null;
    this.past = [];
    this.yaw = this.pitch = this.eyeSide = this.eyeDown = this.blink = null;
    this.clearSince = null;
    const had = this.active !== null;
    this.active = null;
    return had;
  }

  // ---- internals ----

  private trackLook(sample: LiveWarningSample, step: number): void {
    const now = sample.at;
    if (sample.faces !== 1 || !sample.pose) {
      // No single tracked face: a look in progress is frozen (one dropped
      // frame must not split a long look in two) and ends only when the
      // drop outlasts the grace. Readings start fresh on the next face.
      if (this.look && now - this.look.lastOff >= this.th.trackingGraceMs) this.endLook();
      this.headOff = false;
      this.eyesOff = false;
      this.gazeOff = false;
      this.downScore = this.sideScore = null;
      this.yaw = this.pitch = this.eyeSide = this.eyeDown = this.blink = null;
      return;
    }
    const a = step > 0 ? 1 - Math.pow(1 - this.th.smoothing, step / this.th.smoothingRefMs) : this.th.smoothing;
    const ease = (prev: number | null, next: number) => (prev === null ? next : prev + a * (next - prev));
    this.yaw = ease(this.yaw, sample.pose.yawDeg);
    this.pitch = ease(this.pitch, sample.pose.pitchDeg);
    const eyesReadable = sample.eyes !== null && sample.eyes.blink < this.th.blinkMax;
    if (sample.eyes) this.blink = sample.eyes.blink;
    if (eyesReadable && sample.eyes) {
      this.eyeSide = ease(this.eyeSide, sample.eyes.h);
      this.eyeDown = ease(this.eyeDown, sample.eyes.v);
    }

    const eyesKnown = eyesReadable && this.eyeSide !== null && this.eyeDown !== null;

    // Warm-up: the first samples set the baseline whatever they are (the
    // clamp keeps a bad start from going far), with no judgement yet.
    if (this.baseYaw.length < this.th.baselineMinSamples) {
      this.baseYaw.push(this.yaw);
      this.basePitch.push(this.pitch);
      if (eyesKnown) {
        this.baseEyeSide.push(this.eyeSide as number);
        this.baseEyeDown.push(this.eyeDown as number);
      }
      return;
    }

    // Signed deviations from the baselines.
    const dYaw = this.yaw - clamp(this.baseYaw.median(), this.th.baselineMaxYawDeg);
    const dPitch = this.pitch - clamp(this.basePitch.median(), this.th.baselineMaxPitchDeg);
    const aYaw = Math.abs(dYaw);
    const aPitch = Math.abs(dPitch);
    // Only a nod DOWN counts for the head: looking up is thinking.
    const aDown = Math.max(0, dPitch * PITCH_DOWN_SIGN);
    this.headOff = this.headOff
      ? aYaw >= this.th.headYawExitDeg || aDown >= this.th.headPitchExitDeg
      : aYaw >= this.th.headYawEnterDeg || aDown >= this.th.headPitchEnterDeg;
    const headNear = aYaw < this.th.eyeIgnoreYawDeg && aPitch < this.th.eyeIgnorePitchDeg;

    const eyesReady = eyesKnown && this.baseEyeSide.length >= this.th.baselineMinSamples;
    const dSide = eyesReady ? (this.eyeSide as number) - clamp(this.baseEyeSide.median(), this.th.baselineMaxEyeSide) : null;
    const dDown = eyesReady ? (this.eyeDown as number) - clamp(this.baseEyeDown.median(), this.th.baselineMaxEyeDown) : null;

    // Eyes alone: only while the head is close to where it usually is.
    // With the head turned, the eyes often counter-rotate to stay on the
    // screen, and that is not a look away.
    let eyesSteady = false;
    if (this.headOff || !headNear) {
      this.eyesOff = false;
    } else if (eyesKnown && !eyesReady) {
      eyesSteady = true;
    } else if (dSide !== null && dDown !== null) {
      const aSide = Math.abs(dSide);
      this.eyesOff = this.eyesOff
        ? aSide >= this.th.eyeSideExit || dDown >= this.th.eyeDownExit
        : aSide >= this.th.eyeSideEnter || dDown >= this.th.eyeDownEnter;
      eyesSteady = !this.eyesOff && aSide < this.th.eyeSideExit && dDown < this.th.eyeDownExit;
    }
    // A blink (eyes unreadable) keeps the previous eye state.

    // Head and eyes together, the same way: a head nodded 12° with the
    // eyes cast further down is reading the desk, although neither cue
    // reaches its own threshold. Eyes going the opposite way (compensating)
    // never count.
    if (dSide !== null && dDown !== null && !this.headOff) {
      const pitchDown = dPitch * PITCH_DOWN_SIGN;
      const sameSide = Math.sign(dYaw) * YAW_EYE_SAME_SIGN === Math.sign(dSide);
      const aSide = Math.abs(dSide);
      this.downScore =
        pitchDown >= this.th.gazeHeadMinDeg && dDown >= this.th.gazeEyeMin
          ? pitchDown / this.th.headPitchEnterDeg + dDown / this.th.eyeDownEnter
          : 0;
      this.sideScore =
        sameSide && aYaw >= this.th.gazeHeadMinDeg && aSide >= this.th.gazeEyeMin
          ? aYaw / this.th.headYawEnterDeg + aSide / this.th.eyeSideEnter
          : 0;
      const best = Math.max(this.downScore, this.sideScore);
      this.gazeOff = this.gazeOff ? best >= this.th.gazeExit : best >= this.th.gazeEnter;
    } else {
      this.gazeOff = false;
      this.downScore = this.sideScore = null;
    }

    // After warm-up the baseline only learns from looks at the screen, so
    // repeated glances cannot drag it toward the side they go to.
    if (!this.headOff && !this.gazeOff && headNear) {
      this.baseYaw.push(this.yaw);
      this.basePitch.push(this.pitch);
    }
    if (eyesSteady && !this.gazeOff) {
      this.baseEyeSide.push(this.eyeSide as number);
      this.baseEyeDown.push(this.eyeDown as number);
    }

    if (this.headOff || this.eyesOff || this.gazeOff) {
      this.offCue = this.headOff ? "head" : this.eyesOff ? "eyes" : "both";
      if (!this.look) {
        // The look began somewhere since the previous sample: credit half of it.
        this.look = { start: now, lastOff: now, slices: step > 0 ? [{ at: now, ms: step / 2 }] : [], consumed: false };
      } else {
        this.look.lastOff = now;
        if (step > 0) this.look.slices.push({ at: now, ms: step });
      }
    } else if (this.look) {
      // Back on the screen. A reader glancing up for a moment is still
      // reading: the look ends only after a real return. On a slow device
      // one sample past the grace is enough (when unsure, end the look).
      if (now - this.look.lastOff >= this.th.returnGraceMs) this.endLook();
    }
  }

  private endLook(): void {
    const l = this.look;
    if (!l) return;
    this.look = null;
    if (!l.consumed && l.lastOff - l.start >= this.th.minEpisodeMs) this.past.push({ end: l.lastOff, slices: l.slices });
  }

  private windowStats(now: number): { windowAwayMs: number; windowEpisodes: number } {
    const from = now - this.th.windowMs;
    let away = 0;
    let count = 0;
    const add = (slices: Slice[]) => {
      for (const s of slices) if (s.at > from) away += s.ms;
    };
    for (const p of this.past) {
      if (p.end <= from) continue;
      add(p.slices);
      count += 1;
    }
    const l = this.look;
    if (l && !l.consumed && l.lastOff - l.start >= this.th.minEpisodeMs) {
      add(l.slices);
      count += 1;
    }
    return { windowAwayMs: away, windowEpisodes: count };
  }

  private readings(faces: number): Omit<LiveWarningDebug, "off" | "offMs" | "windowAwayMs" | "windowEpisodes"> {
    const ready = this.baseYaw.length >= this.th.baselineMinSamples;
    const eyesReady = this.baseEyeSide.length >= this.th.baselineMinSamples;
    return {
      faces,
      yaw: this.yaw,
      pitch: this.pitch,
      eyeSide: this.eyeSide,
      eyeDown: this.eyeDown,
      blink: this.blink,
      dYaw: ready && this.yaw !== null ? this.yaw - clamp(this.baseYaw.median(), this.th.baselineMaxYawDeg) : null,
      dPitch: ready && this.pitch !== null ? this.pitch - clamp(this.basePitch.median(), this.th.baselineMaxPitchDeg) : null,
      dEyeSide:
        eyesReady && this.eyeSide !== null ? this.eyeSide - clamp(this.baseEyeSide.median(), this.th.baselineMaxEyeSide) : null,
      dEyeDown:
        eyesReady && this.eyeDown !== null ? this.eyeDown - clamp(this.baseEyeDown.median(), this.th.baselineMaxEyeDown) : null,
      baselineSamples: this.baseYaw.length,
      downScore: this.downScore,
      sideScore: this.sideScore,
    };
  }

  private maybeEvent(
    now: number,
    reason: LiveWarningReason,
    cue: LookCue | null,
    stats: { offMs?: number; windowAwayMs?: number; windowEpisodes?: number },
  ): LiveWarningEvent | null {
    const last = this.lastEventAt.get(reason);
    if (last !== undefined && now - last < this.th.eventCooldownMs) return null;
    this.lastEventAt.set(reason, now);
    const look = reason === "look_away" || reason === "glances";
    return {
      at: now,
      reason,
      cue: look ? cue : null,
      awayMs: reason === "look_away" ? Math.round(stats.offMs ?? 0) : reason === "glances" ? Math.round(stats.windowAwayMs ?? 0) : null,
      episodes: reason === "glances" ? stats.windowEpisodes ?? null : null,
    };
  }
}

/** One compact line set for the `?proctorDebug=1` readout under the self-view. */
export function formatLiveWarningDebug(d: LiveWarningDebug): string {
  const deg = (v: number | null) => (v === null ? "–" : `${Math.round(v)}°`);
  const num = (v: number | null) => (v === null ? "–" : v.toFixed(2));
  return [
    `faces ${d.faces} · base ${d.baselineSamples}`,
    `yaw ${deg(d.yaw)} Δ${deg(d.dYaw)} · pitch ${deg(d.pitch)} Δ${deg(d.dPitch)}`,
    `eyes side ${num(d.eyeSide)} Δ${num(d.dEyeSide)} · down ${num(d.eyeDown)} Δ${num(d.dEyeDown)} · blink ${num(d.blink)}`,
    `gaze down ${num(d.downScore)} · side ${num(d.sideScore)} (1 = off)`,
    `look ${d.off ?? "–"} ${(d.offMs / 1000).toFixed(1)}s · window away ${(d.windowAwayMs / 1000).toFixed(1)}s / ${d.windowEpisodes} looks`,
  ].join("\n");
}
