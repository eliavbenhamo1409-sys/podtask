/**
 * The room's live voice over the whole visit: it opens a `LiveVoice` when
 * the room wants one, closes it when not, and opens a new one when the
 * student asks to try again.
 *
 * What the room has told it outlives each connection: the hushes, whether
 * Aria may hear the student, and the step on screen. So a voice opened in
 * the middle of a step starts from where the room is, and the settled
 * step's note reaches every new connection: as it was first told, or, once
 * Aria has heard it and said her piece, in the words that have her pick up
 * without presenting the step a second time. A connection that dropped
 * while she was still presenting hears the step as it first was: the
 * student did not hear it to the end. Once she has presented it, it stays
 * presented, whatever she is saying when a later connection goes.
 *
 * Aria is there from the start: a connection opens as soon as the room
 * wants a voice, and the step on the screen waits a short while for her
 * first words on it (`expect`, `quiet`): her hello on the session's first
 * connection, a word that she is back on a later one. So she greets the
 * student before anything is presented. While her voice is live she
 * presents each step herself (`leads`): the room tells her what the screen
 * shows, and the screen does not read it aloud. With no live voice the
 * screen reads, as it does in an exam. A voice is never opened while the
 * screen reads, a clip plays or an answer is recorded: its first words
 * would play unheard, so it opens when that ends. At the end of the session
 * she is given a short while to say goodbye (`finish`), then the voice
 * closes by itself.
 *
 * What the model behind the voice asks of the screen goes through the step
 * on it: a help (`handleHelp`) or a set the student chose by voice
 * (`handleChoice`). The step does what its own button does, with the same
 * guards, and the model hears only what the screen did (`toolOutput`,
 * `choiceOutput`).
 */
import type { VoiceGrantView } from "../../../supabase/functions/_shared/english-unit/api/types.ts";
import type { HelpAction } from "../../../supabase/functions/_shared/english-unit/tables.ts";
import { VOICE_TOOLS, type SetChoice } from "../../../supabase/functions/_shared/english-unit/voice/tools.ts";
import { LIVE_OFF, LiveVoice, type HushReason, type LiveVoiceOptions, type LiveVoiceSnapshot } from "./live-voice.ts";
import { choiceOutput, toolOutput, type ChoiceOutcome, type HelpOutcome, type ToolCall, type VoiceMetric } from "./live-voice-core.ts";

/** Does what the step's own help button does, and says what the screen did. */
export type HelpHandler = (action: HelpAction) => Promise<HelpOutcome>;

/** Does what the choosing step's own buttons do (a set's button, "show two other sets"), and says what the screen did. */
export type ChoiceHandler = (choice: SetChoice) => Promise<ChoiceOutcome>;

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
 *    before the screen goes on (the next step is given to her to present,
 *    or read aloud);
 *  - the screen never waits longer than this for her to finish (longer
 *    right after a submitted answer, when she may talk about it);
 *  - at the end, she has this long for a word about the last answer and
 *    her goodbye, unless the student leaves first;
 *  - when a voice is opening, the step on the screen waits this long for
 *    Aria to join, and then this long for her first word, before it goes on
 *    without them;
 *  - after a set was chosen by voice, Aria has this long to start the word
 *    or two the model behind her wrote, before she is given the set;
 *  - Aria's turn is over when her voice has stopped and no word of hers
 *    has come for this long. Her voice alone does not say it: it stops for
 *    a moment between two sentences, while the words of the next are
 *    already coming (they run ahead of her sound), and a note sent then
 *    cuts her off (a run against the provider, 2026-12-09: the next set's
 *    note cut her word about an answer in the middle).
 */
const OPENING_MS = 8000;
const HELLO_MS = 4000;
const REPLY_GRACE_MS = 8000;
const BRIDGE_GRACE_MS = 2500;
const PATIENCE_MS = 12_000;
const PATIENCE_AFTER_ANSWER_MS = 30_000;
const GOODBYE_MS = 60_000;
const TURN_END_MS = 1500;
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
  /**
   * The note of the step on screen, from when it settled until it is left:
   * sent to every new connection. `again` is what a connection hears once
   * Aria has presented the step (`presented`): she was told of it (`told`),
   * has spoken since on that connection (`spoke`), and that turn of hers
   * came to its end. A pause between two of her sentences is not the end
   * of it (`midTurn`). It is noted the first time the turn is seen to be
   * over, and kept: what she says about the step afterwards, and where a
   * connection cuts it, changes nothing.
   */
  private step: { note: string; again: string } | null = null;
  private told = false;
  private spoke = false;
  private presented = false;
  private helpHandler: HelpHandler | null = null;
  private choiceHandler: ChoiceHandler | null = null;
  /** Until when (performance.now) a reply to a submitted answer is expected, and whether it came. */
  private replyDue = 0;
  private replied = true;
  /** The room says a voice is on its way, and since when. */
  private expecting = false;
  private expectedAt: number | null = null;
  /** The voice that is open: when it was opened, when it first went live, and whether Aria has been heard on it. */
  private voiceAt: number | null = null;
  private liveAt: number | null = null;
  private greeted = false;
  /** When words of Aria's last came: her turn is over once her voice has stopped and a short while has passed since (`quiet`). */
  private voicedAt: number | null = null;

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

  /** Listeners hear every change of the voice as the room shows it (`getSnapshot`), when the floor is freed (`hush`), and when the step is to be presented anew (`stepRenewed`). */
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
    if (merged.speaking && !this.snapshot.speaking) {
      this.replied = true;
      this.greeted = true;
    }
    // Until this change she had said something about the step she was told of, her voice had stopped and no word of hers had come for a while: her turn was over, and the step is presented. Looked at on every change, before a new word of hers moves the clock, so it is seen at the latest when she next speaks or the connection goes (it dropped, or the student switched the voice off). A voice cut off in the middle of that first turn finishes nothing, and neither does one that goes in a pause between two sentences; one cut off in a later turn has presented the step already (the student is likeliest to switch her off while she talks).
    if (this.snapshot.status === "live" && this.told && this.spoke && !this.snapshot.speaking && !this.midTurn(this.now())) this.presented = true;
    if (this.told && merged.speaking && merged.status === "live") this.spoke = true;
    if (merged.status === "live" && this.liveAt === null) this.liveAt = this.now();
    // Words of hers that have just come. They run ahead of her sound, so at the end of a turn the last of them came a while before her voice stopped, and nothing more is waited for.
    if (merged.caption !== this.snapshot.caption) this.voicedAt = this.now();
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

  /**
   * The room says whether a live voice is on its way: wanted, or waiting
   * only for the microphone. Said before a step is presented on arrival,
   * so that it can wait for Aria's first words (`quiet`).
   */
  expect(on: boolean): void {
    if (on && !this.expecting) this.expectedAt = this.now();
    this.expecting = on;
  }

  /** Whether the room wants a live voice now. A voice saying goodbye is left to finish. */
  want(on: boolean): void {
    this.wanted = on;
    if (on) {
      this.cancelGoodbye();
      this.startWhenClear();
    } else if (this.goodbye === null) {
      this.stop();
    }
  }

  /** The student asks for the live voice again after it failed. */
  retry(): void {
    if (!this.wanted) return;
    this.stop();
    this.startWhenClear();
  }

  /** Opens a voice when the room wants one, has none, and nothing has the floor: first words spoken into a reading, a clip or a recording would be lost. */
  private startWhenClear(): void {
    if (this.wanted && !this.voice && this.hushes.size === 0) this.start();
  }

  /** The session is over: Aria says goodbye, then the voice closes. Nothing new is opened for it: a voice that drops during the goodbye closes at once (`start`). */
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

  /** Leaving the room: the voice closes now, and nothing is on its way. (React's strict mode leaves and comes back: `expect` and `want` open it again.) */
  close(): void {
    this.wanted = false;
    this.expecting = false;
    this.expectedAt = null;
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
    this.voiceAt = this.now();
    this.liveAt = null;
    this.greeted = false;
    // No hush is on here (`startWhenClear`); one that begins later reaches the voice through `hush`.
    voice.setHearing(this.hearing);
    let live = false;
    this.detach = [
      voice.subscribe(() => {
        const next = voice.getSnapshot();
        // The session is over and the voice dropped while Aria said goodbye: it closes here. Nothing is opened again for a session that has ended.
        if (this.goodbye !== null && next.status !== "live") {
          this.cancelGoodbye();
          this.stop();
          return;
        }
        // Every new connection (the first, and each one after a drop) is told where the room is.
        if (next.status === "live" && !live) this.tellStep(voice);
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
    this.voiceAt = null;
    this.liveAt = null;
    this.publish(LIVE_OFF);
    this.voicedAt = null;
    this.publishLevel(0);
  }

  /* ------------------------------ what the room tells Aria ------------------------------ */

  /**
   * Aria's live voice is in the room now: she presents the step on the
   * screen herself, and the screen does not read it aloud. Asked once the
   * room is quiet (`quiet`), when the step is about to be presented.
   */
  leads(): boolean {
    return this.voice !== null && this.snapshot.status === "live";
  }

  /** Aria has been in the room on the voice that is open: it went live at least once. False for a voice that is still trying to open for the first time, which may never get through (a network that blocks it). */
  joined(): boolean {
    return this.liveAt !== null;
  }

  /**
   * Aria has presented the step on the screen (`presented`): false for a
   * step she was cut off from, or was told of and never spoke about. The
   * step asks when her voice has failed for good, to know whether the
   * screen has to read it aloud instead (`useReadOnEntry`).
   */
  presentedStep(): boolean {
    return this.presented;
  }

  /**
   * The step on screen settled (presented by nobody yet, read aloud, or
   * only written): Aria is told, and a voice that waited for a reading to
   * end may open. While an answer is being recorded she is not told now:
   * she knows the student is answering, and a word about the step would be
   * a word into the answer. The note is still kept for the next connection.
   * `again` is the note for a connection that opens after she was told.
   */
  stepSettled(note: string, again: string = note): void {
    this.step = { note, again };
    this.told = false;
    this.spoke = false;
    this.presented = false;
    if (!this.voice) this.startWhenClear();
    else if (!this.hushes.has("recording")) this.tellStep(this.voice);
  }

  /**
   * The step on the screen changed after it settled: its clip was watched
   * to the end. From here its note is told in the screen's latest words
   * (the clip was watched). A live voice is not told the step again: it
   * hears of the clip's end in its own note (`clip_ended`).
   *
   * `anew`: the step is to be presented again from here. In a learning
   * session the questions about a clip are asked after it, so what Aria
   * said about the step before the clip is not its presentation: what she
   * says next is, and a connection that opens from here is given the step
   * to present. Listeners hear of it: a step whose voice has failed is
   * read aloud by the screen (`useReadOnEntry`). In practice she asked the
   * questions before the clip, and the step stays as presented as it was.
   */
  stepRenewed(note: string, again: string, anew: boolean): void {
    if (this.step === null) return;
    this.step = { note, again };
    if (!anew) return;
    this.spoke = false;
    this.presented = false;
    for (const listener of [...this.listeners]) listener();
  }

  /** The step's note to a voice: as first told, or, once Aria has presented it, the words that have her pick up. */
  private tellStep(voice: VoiceLike): void {
    if (this.step === null) return;
    if (!voice.note(this.presented ? this.step.again : this.step.note)) return;
    this.told = true;
    // What she says from here is about this step, on this connection.
    this.spoke = false;
  }

  /** A pause between two of her sentences: her voice has stopped, her words have not (they run ahead of her sound). */
  private midTurn(now: number): boolean {
    return this.voicedAt !== null && now - this.voicedAt < TURN_END_MS;
  }

  /**
   * The step on screen was left (another follows, or the session is over):
   * its note is no longer where the room is. A voice that joins before the
   * next step has settled is told nothing of the old one; it hears of the
   * new step once that has been read.
   */
  stepLeft(): void {
    this.step = null;
    this.told = false;
    this.spoke = false;
    this.presented = false;
  }

  /** A room note (`live-voice-core.ts`); dropped while no voice is live. */
  note(text: string): void {
    this.voice?.note(text);
  }

  /** An answer was submitted (its note): Aria may reply before the screen goes on (`quiet`). */
  answerSubmitted(note: string): void {
    if (!this.voice?.note(note)) return;
    this.replyDue = this.now() + REPLY_GRACE_MS;
    this.replied = false;
  }

  /**
   * A voice is on its way and Aria has not been heard on it yet: before
   * her hello, or before her word that she is back. It ends when she
   * speaks, when the voice fails, when the room stops expecting one, or
   * when she has had her time: to join, and then to say her first word.
   * Nothing waits while the screen, a clip or a recording has the floor:
   * no voice opens then.
   */
  private awaitingHello(now: number): boolean {
    if (!this.expecting || this.hushes.size > 0) return false;
    // Not opened yet: the microphone is being asked for, or the room is about to ask for the voice.
    if (!this.voice) return this.expectedAt !== null && now - this.expectedAt < OPENING_MS;
    if (this.greeted) return false;
    const { status } = this.snapshot;
    if (status === "failed") return false;
    if (status === "live" && this.liveAt !== null) return now - this.liveAt < HELLO_MS;
    return this.voiceAt !== null && now - this.voiceAt < OPENING_MS;
  }

  /**
   * Resolves when the screen may go on (give Aria the step to present, or
   * read it aloud) without talking over her or cutting her off.
   * While a voice is opening it first waits for her to join and say her
   * first words, for a short while. After that: at once while no voice is
   * live; otherwise once she is neither speaking nor working and her turn
   * is over (no word of hers has come for a short while), and, right after
   * a submitted answer, once she has replied or had her moment to. Never
   * later than the patience limit.
   */
  quiet(): Promise<void> {
    let started = this.now();
    let held = false;
    const patience = this.replied ? PATIENCE_MS : PATIENCE_AFTER_ANSWER_MS;
    return new Promise((resolve) => {
      const check = () => {
        const now = this.now();
        if (this.awaitingHello(now)) {
          held = true;
          setTimeout(check, QUIET_POLL_MS);
          return;
        }
        // Her first words have their own time: the patience for them starts when the wait for them ends.
        if (held) {
          held = false;
          started = now;
        }
        const { status, speaking, working } = this.snapshot;
        const live = status === "live";
        const waiting = live && !this.replied && now < this.replyDue;
        if ((!live || (!speaking && !working && !waiting && !this.midTurn(now))) || now - started >= patience) {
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
    if (on) return;
    // The floor is free again: a voice that waited for it may open, and a step that waited for it hears so (`holds`).
    this.startWhenClear();
    for (const listener of [...this.listeners]) listener();
  }

  /** This has the floor now: the screen's reading, a clip, or an answer being recorded (`hush`). Listeners hear when one of them ends. */
  holds(reason: HushReason): boolean {
    return this.hushes.has(reason);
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

  /** The choosing step answers a set chosen by voice; returns a way to let go of it. */
  handleChoice(handler: ChoiceHandler): () => void {
    this.choiceHandler = handler;
    return () => {
      if (this.choiceHandler === handler) this.choiceHandler = null;
    };
  }

  private async answer(voice: VoiceLike, call: ToolCall): Promise<void> {
    if (call.name === VOICE_TOOLS.choose) {
      const outcome = await this.choose(call.choice);
      if (this.voice !== voice) return;
      voice.respond(call.callId, choiceOutput(call.choice, outcome));
      // The screen moved on by voice: the model behind her writes a word or two, and the new step waits for Aria to say them (`quiet`).
      if (outcome.kind === "chosen" || outcome.kind === "swapped") {
        this.replyDue = this.now() + BRIDGE_GRACE_MS;
        this.replied = false;
      }
      return;
    }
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

  private async choose(choice: SetChoice | null): Promise<ChoiceOutcome> {
    const handler = this.choiceHandler;
    if (choice === null || !handler) return { kind: "not_choosing" };
    try {
      return await handler(choice);
    } catch {
      return { kind: "failed" };
    }
  }
}
