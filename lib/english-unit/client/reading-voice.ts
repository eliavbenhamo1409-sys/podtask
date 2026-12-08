/**
 * The room's reading voice: a step's fixed lines in a natural voice where
 * the session allows it, the device's own voice everywhere else.
 *
 * `Reader` has the device `Speaker`'s surface (speak, stop, prime, a
 * snapshot of what is being read), so every step reads through it unchanged.
 * When the room gives it the step's lines and a way to fetch them
 * (`setSource`, backed by `student.read_aloud`), reading any of those lines
 * plays the server's clip of each, made from its own copy of the line, one
 * by one, the next fetched while the current one plays. A clip whose text
 * is not the line on screen is never played.
 *
 * Any failure (no clip, a different text, a clip that will not play) hands
 * the rest of the lines to the device voice, from the line it stopped at,
 * so the student always hears every line, word for word. After two
 * failures in a visit, the natural voice is not asked again.
 *
 * Which sessions get a source, and how long a clip is waited for, is
 * `reading-plan.ts`: learning and practice where a natural voice is
 * offered, and a simulation every line of which was recorded in advance.
 */
import { Speaker, SPEAKER_IDLE, type SpeakerSnapshot, type SpeakOutcome } from "./speech.ts";

export interface ReadClip {
  text: string;
  /** base64 */
  audio: string;
  mime: string;
}

export interface LineSource {
  /** The lines the source can read, in order: the step's own `say`. */
  lines: readonly string[];
  /** The clip of one of them, by its place in `lines`, or null when there is none (the reason does not matter here). */
  fetch(index: number): Promise<ReadClip | null>;
  /** How long a clip is waited for before the device voice reads the line. */
  timeoutMs?: number;
}

/** Product decision (ours): failures in one visit after which the natural voice is left alone. */
const MAX_FAILURES = 2;
const FETCH_TIMEOUT_MS = 8000;
/** Clips kept for "listen again", by text. */
const KEPT_CLIPS = 24;

function same(a: string, b: string): boolean {
  return a.replace(/\s+/g, " ").trim() === b.replace(/\s+/g, " ").trim();
}

/** The place of a line among the source's own, or -1. */
function placeIn(source: LineSource, line: string): number {
  return source.lines.findIndex((own) => same(own, line));
}

function blobOf(clip: ReadClip): Blob {
  const binary = atob(clip.audio);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: clip.mime });
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve(null);
      },
    );
  });
}

export class Reader {
  readonly device: Speaker;
  private source: LineSource | null = null;
  private failures = 0;
  private run = 0;
  private audio: HTMLAudioElement | null = null;
  private url: string | null = null;
  private finishCurrent: ((outcome: SpeakOutcome) => void) | null = null;
  private readonly kept = new Map<string, ReadClip>();
  private natural: SpeakerSnapshot = SPEAKER_IDLE;
  private snapshot: SpeakerSnapshot = SPEAKER_IDLE;
  private readonly listeners = new Set<() => void>();

  constructor(device: Speaker = new Speaker()) {
    this.device = device;
    device.subscribe(() => this.refresh());
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): SpeakerSnapshot => this.snapshot;

  private refresh(): void {
    const next = this.natural.speaking ? this.natural : this.device.getSnapshot();
    if (next.speaking === this.snapshot.speaking && next.line === this.snapshot.line) return;
    this.snapshot = next;
    for (const listener of [...this.listeners]) listener();
  }

  private setNatural(next: SpeakerSnapshot): void {
    this.natural = next;
    this.refresh();
  }

  /** The step's lines and how to fetch their clips; null leaves every line to the device voice. */
  setSource(source: LineSource | null): void {
    this.source = source;
  }

  /** Whether the natural voice will read these lines: each of them is one of the source's own (all of the step, or some of it). */
  covers(lines: readonly string[]): boolean {
    const source = this.source;
    if (source === null || this.failures >= MAX_FAILURES || typeof Audio === "undefined") return false;
    const spoken = lines.filter((line) => line.trim() !== "");
    return spoken.length > 0 && spoken.every((line) => placeIn(source, line) >= 0);
  }

  prime(): void {
    this.device.prime();
  }

  async speak(lines: readonly string[], options: { rate?: number } = {}): Promise<SpeakOutcome> {
    const source = this.source;
    if (!source || !this.covers(lines)) {
      this.stopNatural();
      return this.device.speak(lines, options);
    }
    this.stop();
    const run = this.run;
    const pending = new Map<number, Promise<ReadClip | null>>();
    const clipOf = (index: number): Promise<ReadClip | null> => {
      const text = lines[index];
      const kept = text === undefined ? undefined : this.kept.get(text.trim());
      if (kept) return Promise.resolve(kept);
      let found = pending.get(index);
      if (!found) {
        // The clip is asked for by the line's place in the step, which is how the server knows it.
        const place = text === undefined ? -1 : placeIn(source, text);
        found = place < 0 ? Promise.resolve(null) : withTimeout(source.fetch(place), source.timeoutMs ?? FETCH_TIMEOUT_MS);
        pending.set(index, found);
      }
      return found;
    };
    for (let index = 0; index < lines.length; index++) {
      const text = lines[index].trim();
      if (text === "") continue;
      const clip = await clipOf(index);
      if (run !== this.run) return "stopped";
      // The next line is fetched while this one plays.
      if (index + 1 < lines.length && lines[index + 1].trim() !== "") void clipOf(index + 1);
      if (!clip || !same(clip.text, text)) return this.fallBack(lines, index, options);
      this.keep(text, clip);
      const outcome = await this.play(clip, index, run);
      if (outcome === "stopped" || outcome === "blocked") {
        if (run === this.run) this.setNatural(SPEAKER_IDLE);
        return outcome;
      }
      if (outcome !== "done") return this.fallBack(lines, index, options);
    }
    if (run === this.run) this.setNatural(SPEAKER_IDLE);
    return "done";
  }

  /** The device voice reads from the line the natural voice could not, keeping every line's own index. */
  private fallBack(lines: readonly string[], from: number, options: { rate?: number }): Promise<SpeakOutcome> {
    this.failures += 1;
    this.setNatural(SPEAKER_IDLE);
    return this.device.speak(
      lines.map((line, index) => (index < from ? "" : line)),
      options,
    );
  }

  private keep(text: string, clip: ReadClip): void {
    this.kept.delete(text);
    this.kept.set(text, clip);
    while (this.kept.size > KEPT_CLIPS) {
      const oldest = this.kept.keys().next().value;
      if (oldest === undefined) break;
      this.kept.delete(oldest);
    }
  }

  private play(clip: ReadClip, index: number, run: number): Promise<SpeakOutcome> {
    return new Promise<SpeakOutcome>((resolve) => {
      let audio: HTMLAudioElement;
      try {
        audio = this.audio ?? new Audio();
        this.audio = audio;
        this.revoke();
        this.url = URL.createObjectURL(blobOf(clip));
        audio.src = this.url;
      } catch {
        resolve("unavailable");
        return;
      }
      let settled = false;
      const finish = (outcome: SpeakOutcome) => {
        if (settled) return;
        settled = true;
        audio.onplaying = null;
        audio.onended = null;
        audio.onerror = null;
        if (this.finishCurrent === finish) this.finishCurrent = null;
        resolve(outcome);
      };
      this.finishCurrent = finish;
      audio.onplaying = () => {
        if (run === this.run) this.setNatural({ speaking: true, line: index });
      };
      audio.onended = () => finish(run === this.run ? "done" : "stopped");
      audio.onerror = () => finish(run === this.run ? "unavailable" : "stopped");
      audio.play().catch((error: unknown) => {
        const name = error instanceof DOMException ? error.name : "";
        finish(name === "NotAllowedError" ? "blocked" : name === "AbortError" ? "stopped" : "unavailable");
      });
    });
  }

  private revoke(): void {
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = null;
  }

  private stopNatural(): void {
    this.run += 1;
    const finish = this.finishCurrent;
    this.finishCurrent = null;
    if (this.audio) {
      this.audio.pause();
      this.audio.removeAttribute("src");
    }
    this.revoke();
    finish?.("stopped");
    this.setNatural(SPEAKER_IDLE);
  }

  /** Stops reading at once, in either voice. */
  stop(): void {
    this.stopNatural();
    this.device.stop();
  }
}
