/**
 * The room's live voice over the whole visit: it opens a `LiveVoice` when
 * the room wants one, closes it when not, and opens a new one when the
 * student asks to try again.
 *
 * What the room has told it outlives each connection: the hushes, whether
 * Aria may hear the student, and the step on screen. So a voice opened in
 * the middle of a step starts from where the room is, and the step's note
 * reaches every new connection.
 *
 * The first connection waits for the first step to settle (its lines read,
 * or only written), so Aria's greeting never plays under the screen's
 * reading. At the end of the session she is given a short while to say
 * goodbye (`finish`), then the voice closes by itself.
 *
 * Help that the model behind the voice asks for goes through the step on
 * screen (`handleHelp`): the step does what its own button does, with the
 * same guards, and the model hears only what the screen did (`toolOutput`).
 */
import type { VoiceGrantView } from "../../../supabase/functions/_shared/english-unit/api/types.ts";
import type { HelpAction } from "../../../supabase/functions/_shared/english-unit/tables.ts";
import { LIVE_OFF, LiveVoice, type HushReason, type LiveVoiceOptions, type LiveVoiceSnapshot } from "./live-voice.ts";
import { toolOutput, type HelpOutcome, type VoiceMetric } from "./live-voice-core.ts";

/** Does what the step's own help button does, and says what the screen did. */
export type HelpHandler = (action: HelpAction) => Promise<HelpOutcome>;

/** What the room uses of a live voice: `LiveVoice`, or a test's stand-in. */
export type VoiceLike = Pick<LiveVoice, "subscribe" | "getSnapshot" | "subscribeLevel" | "getLevel" | "connect" | "close" | "note" | "respond" | "hush" | "setHearing">;

export interface RoomVoiceDeps {
  /** `student.session_voice` with the browser's offer. */
  open(sdp: string): Promise<VoiceGrantView>;
  /** The room's microphone track (the voice takes a copy). */
  track(): MediaStreamTrack | null;
  /** The microphone's level now, 0..1. */
  studentLevel(): number;
  /** The session's help actions. */
  help: readonly HelpAction[];
  /** `student.voice_metric`. */
  onMetric(metric: VoiceMetric): void;
}

/**
 * Product decisions (ours), for turns between the screen and Aria:
 *  - after an answer is submitted, Aria has this long to start her reply
 *    before the screen reads on;
 *  - the screen never waits longer than this for her to finish (longer
 *    right after a submitted answer, when she may talk about it);
 *  - at the end, she has this long for a word about the last answer and
 *    her goodbye, unless the student leaves first.
 */
const REPLY_GRACE_MS = 8000;
const PATIENCE_MS = 12_000;
const PATIENCE_AFTER_ANSWER_MS = 30_000;
const GOODBYE_MS = 60_000;
const QUIET_POLL_MS = 100;

function sameSnapshot(a: LiveVoiceSnapshot, b: LiveVoiceSnapshot): boolean {
  return (
    a.status === b.status &&
    a.problem === b.problem &&
    a.speaking === b.speaking &&
    a.listening === b.listening &&
    a.working === b.working &&
    a.caption === b.caption &&
    a.said === b.said &&
    a.deaf === b.deaf
  );
}

export class RoomVoice {
  private readonly create: (options: LiveVoiceOptions) => VoiceLike;
  private readonly now: () => number;
  private deps: RoomVoiceDeps | null = null;
  private voice: VoiceLike | null = null;
  private detach: Array<() => void> = [];
  private wanted = false;
  private goodbye: ReturnType<typeof setTimeout> | null = null;

  private readonly hushes = new Map<HushReason, { input: boolean }>();
  private hearing = true;
  /** The note of the step on screen, once it settled: sent to every new connection. */
  private step: string | null = null;
  private helpHandler: HelpHandler | null = null;
  /** Until when (performance.now) a reply to a submitted answer is expected, and whether it came. */
  private replyDue = 0;
  private replied = true;

  private snapshot: LiveVoiceSnapshot = LIVE_OFF;
  private readonly listeners = new Set<() => void>();
  private level = 0;
  private readonly levelListeners = new Set<() => void>();

  /** `create` opens one connection and `now` is the clock; a test passes its own. */
  constructor(create: (options: LiveVoiceOptions) => VoiceLike = (options) => new LiveVoice(options), now: () => number = () => performance.now()) {
    this.create = create;
    this.now = now;
  }

  /* ------------------------------ for React ------------------------------ */

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): LiveVoiceSnapshot => this.snapshot;

  subscribeLevel = (listener: () => void): (() => void) => {
    this.levelListeners.add(listener);
    return () => {
      this.levelListeners.delete(listener);
    };
  };

  getLevel = (): number => this.level;

  private publish(next: LiveVoiceSnapshot): void {
    const merged = next.deaf === !this.hearing ? next : { ...next, deaf: !this.hearing };
    if (merged.speaking && !this.snapshot.speaking) this.replied = true;
    if (sameSnapshot(merged, this.snapshot)) return;
    this.snapshot = merged;
    for (const listener of [...this.listeners]) listener();
  }

  private publishLevel(value: number): void {
    if (value === this.level) return;
    this.level = value;
    for (const listener of [...this.levelListeners]) listener();
  }

  /** The room's latest ways to reach the server and the microphone. */
  update(deps: RoomVoiceDeps): void {
    this.deps = deps;
  }

  /* ------------------------------ opening and closing ------------------------------ */

  /** Whether the room wants a live voice now. A voice saying goodbye is left to finish. */
  want(on: boolean): void {
    this.wanted = on;
    if (on) {
      this.cancelGoodbye();
      if (!this.voice && this.step !== null) this.start();
    } else if (this.goodbye === null) {
      this.stop();
    }
  }

  /** The student asks for the live voice again after it failed. */
  retry(): void {
    if (!this.wanted) return;
    this.stop();
    if (this.step !== null) this.start();
  }

  /** The session is over: Aria says goodbye, then the voice closes. Nothing new is opened for it. */
  finish(note: string): void {
    this.wanted = false;
    if (!this.voice || this.snapshot.status !== "live") {
      this.stop();
      return;
    }
    if (this.goodbye !== null) return;
    this.voice.note(note);
    this.goodbye = setTimeout(() => {
      this.goodbye = null;
      if (!this.wanted) this.stop();
    }, GOODBYE_MS);
  }

  /** Leaving the room: the voice closes now. (React's strict mode leaves and comes back: `want` opens it again.) */
  close(): void {
    this.wanted = false;
    this.cancelGoodbye();
    this.stop();
  }

  private cancelGoodbye(): void {
    if (this.goodbye !== null) clearTimeout(this.goodbye);
    this.goodbye = null;
  }

  private start(): void {
    const first = this.deps;
    if (!first) return;
    const latest = () => this.deps ?? first;
    const voice: VoiceLike = this.create({
      open: (sdp) => latest().open(sdp),
      track: () => latest().track(),
      studentLevel: () => latest().studentLevel(),
      help: first.help,
      onToolCall: (call) => void this.answer(voice, call),
      onMetric: (metric) => latest().onMetric(metric),
    });
    this.voice = voice;
    for (const [reason, options] of this.hushes) voice.hush(reason, true, options);
    voice.setHearing(this.hearing);
    let live = false;
    this.detach = [
      voice.subscribe(() => {
        const next = voice.getSnapshot();
        // Every new connection (the first, and each one after a drop) is told where the room is.
        if (next.status === "live" && !live && this.step !== null) voice.note(this.step);
        live = next.status === "live";
        this.publish(next);
      }),
      voice.subscribeLevel(() => this.publishLevel(voice.getLevel())),
    ];
    this.publish(voice.getSnapshot());
    void voice.connect();
  }

  private stop(): void {
    for (const detach of this.detach) detach();
    this.detach = [];
    this.voice?.close();
    this.voice = null;
    this.publish(LIVE_OFF);
    this.publishLevel(0);
  }

  /* ------------------------------ what the room tells Aria ------------------------------ */

  /** The step on screen settled (its lines read, or only written): Aria is told, and a first connection may open. */
  stepSettled(note: string): void {
    this.step = note;
    if (this.voice) this.voice.note(note);
    else if (this.wanted) this.start();
  }

  /** A room note (`live-voice-core.ts`); dropped while no voice is live. */
  note(text: string): void {
    this.voice?.note(text);
  }

  /** An answer was submitted (its note): Aria may reply before the screen reads on (`quiet`). */
  answerSubmitted(note: string): void {
    if (!this.voice?.note(note)) return;
    this.replyDue = this.now() + REPLY_GRACE_MS;
    this.replied = false;
  }

  /**
   * Resolves when the screen may read aloud without talking over Aria: at
   * once while no voice is live; otherwise once she is neither speaking nor
   * working, and, right after a submitted answer, once she has replied or
   * had her moment to. Never later than the patience limit.
   */
  quiet(): Promise<void> {
    const started = this.now();
    const patience = this.replied ? PATIENCE_MS : PATIENCE_AFTER_ANSWER_MS;
    return new Promise((resolve) => {
      const check = () => {
        const now = this.now();
        const { status, speaking, working } = this.snapshot;
        const live = status === "live";
        const waiting = live && !this.replied && now < this.replyDue;
        if ((!live || (!speaking && !working && !waiting)) || now - started >= patience) {
          resolve();
          return;
        }
        setTimeout(check, QUIET_POLL_MS);
      };
      check();
    });
  }

  /** Aria's sound (and, with `input`, her hearing) off while the screen reads, a clip plays or an answer is recorded. */
  hush(reason: HushReason, on: boolean, options: { input: boolean } = { input: true }): void {
    const current = this.hushes.get(reason);
    if (on && current && current.input === options.input) return;
    if (!on && !current) return;
    if (on) this.hushes.set(reason, options);
    else this.hushes.delete(reason);
    this.voice?.hush(reason, on, options);
  }

  /** The student's own switch: Aria hears her, or not. */
  setHearing(on: boolean): void {
    if (this.hearing === on) return;
    this.hearing = on;
    this.voice?.setHearing(on);
    this.publish(this.voice ? this.voice.getSnapshot() : LIVE_OFF);
  }

  /** The step on screen answers the help the model asks for; returns a way to let go of it. */
  handleHelp(handler: HelpHandler): () => void {
    this.helpHandler = handler;
    return () => {
      if (this.helpHandler === handler) this.helpHandler = null;
    };
  }

  private async answer(voice: VoiceLike, call: { callId: string; action: HelpAction | null }): Promise<void> {
    let outcome: HelpOutcome = { kind: "no_answer" };
    const handler = this.helpHandler;
    if (call.action !== null && handler) {
      try {
        outcome = await handler(call.action);
      } catch {
        outcome = { kind: "failed" };
      }
    }
    if (this.voice === voice) voice.respond(call.callId, toolOutput(call.action, outcome));
  }
}
