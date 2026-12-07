/**
 * The controlled reading layer: reads fixed lines aloud, exactly as written,
 * with the device's own English voice.
 *
 * No generative model takes part. The lines come from the server (the
 * lead-in and questions of a set, or the simulation's fixed lines) and are
 * spoken word for word, so nothing can be rephrased, added or hinted at.
 *
 * What the screen needs to know is reported truthfully:
 *  - `speaking` is true only between the speech engine's own "start" and
 *    "end" events, so Aria never looks as if she is speaking when no sound
 *    is coming out.
 *  - "blocked": the browser refuses to speak before the student touches the
 *    page; the screen offers a button.
 *  - "unavailable": this device cannot read English aloud; the screen shows
 *    the lines in writing instead.
 */

export type SpeakOutcome = "done" | "stopped" | "blocked" | "unavailable";

export interface SpeakerSnapshot {
  speaking: boolean;
  /** The line being read, as an index into the lines given to `speak`. */
  line: number | null;
}

export const SPEAKER_IDLE: SpeakerSnapshot = Object.freeze({ speaking: false, line: null });
const IDLE = SPEAKER_IDLE;

/** Voices that read English clearly, best first. Only a tie-break: any English voice of the device is used. */
const PREFERRED = ["Samantha", "Ava", "Allison", "Microsoft Aria", "Microsoft Jenny", "Microsoft Zira", "Google US English", "Karen", "Daniel"];

function pickVoice(voices: readonly SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  const english = voices.filter((voice) => /^en([-_]|$)/i.test(voice.lang));
  if (english.length === 0) return null;
  const score = (voice: SpeechSynthesisVoice) => {
    let points = 0;
    if (/^en[-_]US/i.test(voice.lang)) points += 4;
    else if (/^en[-_]GB/i.test(voice.lang)) points += 3;
    // A voice of the device itself starts sooner and needs no network.
    if (voice.localService) points += 2;
    const preferred = PREFERRED.findIndex((name) => voice.name.includes(name));
    if (preferred >= 0) points += 2 - preferred / PREFERRED.length;
    return points;
  };
  return [...english].sort((a, b) => score(b) - score(a))[0];
}

export class Speaker {
  private readonly synth: SpeechSynthesis | null;
  private voice: SpeechSynthesisVoice | null = null;
  private voicesKnown = false;
  private englishMissing = false;
  private run = 0;
  private finishCurrent: ((outcome: SpeakOutcome) => void) | null = null;
  /** Chrome drops an utterance nobody holds on to, and then never reports its end. */
  private current: SpeechSynthesisUtterance | null = null;
  private snapshot: SpeakerSnapshot = IDLE;
  private readonly listeners = new Set<() => void>();

  constructor() {
    this.synth = typeof window !== "undefined" && "speechSynthesis" in window ? window.speechSynthesis : null;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): SpeakerSnapshot => this.snapshot;

  private set(next: SpeakerSnapshot): void {
    if (next.speaking === this.snapshot.speaking && next.line === this.snapshot.line) return;
    this.snapshot = next;
    for (const listener of [...this.listeners]) listener();
  }

  /** Finds the device's English voice. Resolves false when the device certainly cannot read English. */
  async prepare(): Promise<boolean> {
    const synth = this.synth;
    if (!synth) return false;
    if (this.voicesKnown) return !this.englishMissing;
    let voices = synth.getVoices();
    if (voices.length === 0) {
      // Voices load in the background in most browsers.
      voices = await new Promise<SpeechSynthesisVoice[]>((resolve) => {
        const done = () => {
          clearTimeout(timer);
          synth.removeEventListener("voiceschanged", done);
          resolve(synth.getVoices());
        };
        const timer = setTimeout(done, 1500);
        synth.addEventListener("voiceschanged", done);
      });
    }
    this.voicesKnown = true;
    this.voice = pickVoice(voices);
    // Some browsers list no voices at all and still speak: only a list WITHOUT English means it cannot.
    this.englishMissing = voices.length > 0 && this.voice === null;
    return !this.englishMissing;
  }

  /** Reads the lines one after the other. A new call, or `stop()`, ends the one before it. */
  async speak(lines: readonly string[], options: { rate?: number } = {}): Promise<SpeakOutcome> {
    const synth = this.synth;
    if (!synth) return "unavailable";
    // Ends whatever was being said; from here on `run` is this call's own number.
    this.stop();
    const run = this.run;
    if (!(await this.prepare())) return "unavailable";
    for (let index = 0; index < lines.length; index++) {
      // An empty line is skipped; the others keep their own index, so the screen can mark the line being read.
      const text = lines[index].trim();
      if (text === "") continue;
      if (run !== this.run) return "stopped";
      const outcome = await this.one(synth, text, index, run, options.rate ?? 0.95);
      if (outcome !== "done") {
        if (run === this.run) this.set(IDLE);
        return outcome;
      }
    }
    if (run === this.run) this.set(IDLE);
    return "done";
  }

  private one(synth: SpeechSynthesis, text: string, index: number, run: number, rate: number): Promise<SpeakOutcome> {
    return new Promise<SpeakOutcome>((resolve) => {
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = this.voice ? this.voice.lang : "en-US";
      if (this.voice) utterance.voice = this.voice;
      utterance.rate = rate;
      let settled = false;
      let started = false;
      const finish = (outcome: SpeakOutcome) => {
        if (settled) return;
        settled = true;
        clearTimeout(startTimer);
        clearTimeout(endTimer);
        if (this.current === utterance) this.current = null;
        if (this.finishCurrent === finish) this.finishCurrent = null;
        resolve(outcome);
      };
      // No sound began: the browser is waiting for the student to touch the page (or cannot speak at all).
      const startTimer = setTimeout(() => {
        if (started) return;
        synth.cancel();
        finish(run === this.run ? "blocked" : "stopped");
      }, 3000);
      // Some engines never report the end of an utterance: allow a generous time for its length, then move on.
      const endTimer = setTimeout(() => finish(run === this.run ? "done" : "stopped"), 12_000 + text.length * 140);
      utterance.onstart = () => {
        started = true;
        clearTimeout(startTimer);
        if (run === this.run) this.set({ speaking: true, line: index });
      };
      utterance.onend = () => finish(run === this.run ? "done" : "stopped");
      utterance.onerror = (event) => {
        if (run !== this.run || event.error === "canceled" || event.error === "interrupted") finish("stopped");
        else if (event.error === "not-allowed") finish("blocked");
        else finish("unavailable");
      };
      this.current = utterance;
      this.finishCurrent = finish;
      try {
        synth.speak(utterance);
      } catch {
        finish("unavailable");
      }
    });
  }

  /**
   * Call inside the handler of a click or a tap. Some browsers let a page
   * speak only after it spoke once during a gesture; this says nothing,
   * silently, so that the lines that follow a server answer are allowed.
   */
  prime(): void {
    const synth = this.synth;
    if (!synth || synth.speaking || synth.pending) return;
    try {
      const silent = new SpeechSynthesisUtterance(" ");
      silent.volume = 0;
      synth.speak(silent);
    } catch {
      // Speaking will report what is wrong when it is asked to.
    }
  }

  /** Stops speaking at once. */
  stop(): void {
    this.run += 1;
    const finish = this.finishCurrent;
    this.finishCurrent = null;
    this.current = null;
    try {
      this.synth?.cancel();
    } catch {
      // Nothing was being said.
    }
    finish?.("stopped");
    this.set(IDLE);
  }
}
