/**
 * Aria's live voice in the room's browser: one GPT-Live session over WebRTC.
 *
 * The browser makes a WebRTC offer and sends it with `student.session_voice`;
 * the server opens the session and answers with the provider's SDP. No key
 * and no client secret reach the browser. The microphone is the one the
 * room already opened: the voice gets a copy of its track, which it stops
 * when it closes, so the recorder never loses its own.
 *
 * What the room asks of it:
 *  - `note(text)`: a room note (`live-voice-core.ts`), appended to the
 *    session's instructions;
 *  - `hush(reason, on)`: while the screen reads a set aloud, a clip plays or
 *    the student records an answer, Aria's sound is off, and while it reads
 *    or plays she hears nothing either; the student may also stop her
 *    hearing at any time (`setHearing`);
 *  - `respond(callId, text)`: the result of what the backend asked the
 *    screen for (a help, or a set the student chose by voice).
 * It reports a snapshot for React (`subscribe`/`getSnapshot`): connecting,
 * live, speaking, listening, working, her words; and Aria's level on a
 * separate channel (`subscribeLevel`), so the mind can breathe with her
 * voice without the room re-rendering thirty times a second.
 *
 * A dropped connection is opened again, twice at most; after that the voice
 * is off and the room goes on with the device voice and the recorder. The
 * server's grant limit bounds it too.
 */
import type { VoiceGrantView } from "../../../supabase/functions/_shared/english-unit/api/types.ts";
import type { HelpAction } from "../../../supabase/functions/_shared/english-unit/tables.ts";
import {
  BackendWork,
  Captions,
  LIVE_TUNING,
  problemOf,
  readLiveEvent,
  SpeechEdge,
  VoiceTimings,
  type LiveVoiceProblem,
  type ToolCall,
  type VoiceMetric,
} from "./live-voice-core.ts";

export type LiveVoiceStatus = "off" | "connecting" | "live" | "reconnecting" | "failed";

export interface LiveVoiceSnapshot {
  status: LiveVoiceStatus;
  problem: LiveVoiceProblem | null;
  /** Aria's voice is playing and can be heard. */
  speaking: boolean;
  /** The student is speaking to her (the microphone's level), while Aria can hear. */
  listening: boolean;
  /** The model behind the voice is working on a handover. */
  working: boolean;
  /** Her words as she says them, and her last finished utterance. */
  caption: string;
  said: string | null;
  /** The student stopped Aria hearing her. */
  deaf: boolean;
}

export const LIVE_OFF: LiveVoiceSnapshot = Object.freeze({
  status: "off",
  problem: null,
  speaking: false,
  listening: false,
  working: false,
  caption: "",
  said: null,
  deaf: false,
}) as LiveVoiceSnapshot;

export type HushReason = "reading" | "clip" | "recording";

export interface LiveVoiceOptions {
  /** Opens the session on the server with the browser's offer (`student.session_voice`). */
  open(sdp: string): Promise<VoiceGrantView>;
  /** The room's microphone track: the voice takes a copy. Null when the microphone is not on. */
  track(): MediaStreamTrack | null;
  /** The microphone's level now (the recorder measures it, 0..1). */
  studentLevel(): number;
  /** The help actions of the session, the choices of `use_help`. */
  help: readonly HelpAction[];
  /** A call of the model behind the voice: a help, or a set the student chose by voice. */
  onToolCall(call: ToolCall): void;
  onMetric(metric: VoiceMetric): void;
}

const CONNECT_TIMEOUT_MS = 12_000;
const ICE_WAIT_MS = 2500;
const DISCONNECT_GRACE_MS = 5000;
const CLOSE_DRAIN_MS = 1500;
const MAX_RECONNECTS = 2;
/**
 * Without a running analyser (a browser that has not let audio start yet),
 * her words stand in for her sound: she counts as speaking while they come,
 * at a level just over the speech threshold.
 */
const WORDS_HOLD_MS = 600;
const WORDS_LEVEL = 0.05;

function eventId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

function rms(buffer: Uint8Array): number {
  if (buffer.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < buffer.length; i++) {
    const value = (buffer[i] - 128) / 128;
    sum += value * value;
  }
  return Math.min(1, Math.sqrt(sum / buffer.length));
}

function waitForIce(pc: RTCPeerConnection): Promise<void> {
  if (pc.iceGatheringState === "complete") return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      pc.removeEventListener("icegatheringstatechange", onState);
      resolve();
    };
    const onState = () => {
      if (pc.iceGatheringState === "complete") done();
    };
    // Past the limit, go with the candidates gathered so far.
    const timer = setTimeout(done, ICE_WAIT_MS);
    pc.addEventListener("icegatheringstatechange", onState);
  });
}

class Refused extends Error {
  readonly problem: LiveVoiceProblem;

  constructor(problem: LiveVoiceProblem) {
    super(problem);
    this.problem = problem;
  }
}

export class LiveVoice {
  private readonly options: LiveVoiceOptions;
  private snapshot: LiveVoiceSnapshot = LIVE_OFF;
  private readonly listeners = new Set<() => void>();
  private level = 0;
  private readonly levelListeners = new Set<() => void>();

  private pc: RTCPeerConnection | null = null;
  private dc: RTCDataChannel | null = null;
  private track: MediaStreamTrack | null = null;
  private audio: HTMLAudioElement | null = null;
  private context: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private samples: Uint8Array<ArrayBuffer> | null = null;
  private ticker: ReturnType<typeof setInterval> | null = null;
  private disconnectTimer: ReturnType<typeof setTimeout> | null = null;

  private readonly hushes = new Map<HushReason, { input: boolean }>();
  private deaf = false;
  /** Whether Aria hears the student now (the copy of the microphone), and what the session was last told. */
  private inputMuted = false;
  private serverMuted = false;

  private readonly host = new SpeechEdge(LIVE_TUNING.host);
  private readonly user = new SpeechEdge(LIVE_TUNING.user);
  private readonly backend = new BackendWork();
  private readonly captions = new Captions();
  private readonly timings = new VoiceTimings();
  /** When her last words arrived (performance.now). */
  private lastWords = Number.NEGATIVE_INFINITY;
  /** The number of the current connection: events of an earlier one are ignored. */
  private generation = 0;
  private closed = false;
  private attempts = 0;

  constructor(options: LiveVoiceOptions) {
    this.options = options;
  }

  static supported(): boolean {
    return typeof window !== "undefined" && typeof RTCPeerConnection !== "undefined" && typeof AudioContext !== "undefined";
  }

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

  private set(patch: Partial<LiveVoiceSnapshot>): void {
    const next = { ...this.snapshot, ...patch };
    const keys = Object.keys(patch) as Array<keyof LiveVoiceSnapshot>;
    if (keys.every((key) => next[key] === this.snapshot[key])) return;
    this.snapshot = next;
    for (const listener of [...this.listeners]) listener();
  }

  private setLevel(value: number): void {
    // Steps of a hundredth: the mind cannot show less, and the room is told less often.
    const rounded = Math.round(value * 100) / 100;
    if (rounded === this.level) return;
    this.level = rounded;
    for (const listener of [...this.levelListeners]) listener();
  }

  /* ------------------------------ connecting ------------------------------ */

  async connect(): Promise<void> {
    if (this.closed) return;
    if (!LiveVoice.supported()) {
      this.set({ status: "failed", problem: "not_supported" });
      return;
    }
    this.set({ status: this.attempts > 0 ? "reconnecting" : "connecting", problem: null });
    const generation = ++this.generation;
    this.timings.asking(performance.now());
    try {
      await this.open(generation);
      if (generation !== this.generation || this.closed) return;
      this.attempts = 0;
      this.set({ status: "live", problem: null });
      const metric = this.timings.connected(performance.now());
      if (metric) this.options.onMetric(metric);
      this.applyInput();
      this.startTicking();
    } catch (error) {
      if (generation !== this.generation || this.closed) return;
      this.release();
      if (error instanceof Refused) {
        this.set({ status: "failed", problem: error.problem });
        return;
      }
      this.reconnectOrFail();
    }
  }

  private async open(generation: number): Promise<void> {
    const source = this.options.track();
    if (!source || source.readyState !== "live") throw new Refused("connection_failed");
    const pc = new RTCPeerConnection();
    this.pc = pc;
    const track = source.clone();
    // Silent from its first sample while the room has her microphone muted to Aria (a practice answer being recorded, the screen reading).
    track.enabled = !this.inputHushed();
    this.track = track;
    pc.addTrack(track, new MediaStream([track]));

    const audio = new Audio();
    audio.autoplay = true;
    this.audio = audio;
    pc.ontrack = (event) => {
      if (generation !== this.generation) return;
      const stream = event.streams[0] ?? new MediaStream([event.track]);
      audio.srcObject = stream;
      void audio.play().catch(() => {
        // Autoplay waits for a touch; the room's own buttons give one.
      });
      this.listenTo(stream);
    };

    const dc = pc.createDataChannel("oai-events");
    this.dc = dc;
    dc.addEventListener("message", (event) => {
      if (generation === this.generation) this.handle(event.data);
    });
    dc.addEventListener("close", () => {
      if (generation === this.generation && !this.closed && this.snapshot.status === "live") this.dropped();
    });
    pc.addEventListener("connectionstatechange", () => {
      if (generation !== this.generation || this.closed) return;
      const state = pc.connectionState;
      if (state === "connected" && this.disconnectTimer !== null) {
        clearTimeout(this.disconnectTimer);
        this.disconnectTimer = null;
      }
      if (this.snapshot.status !== "live") return;
      if (state === "failed") this.dropped();
      else if (state === "disconnected" && this.disconnectTimer === null) {
        // WebRTC often finds its way back by itself: give it a moment.
        this.disconnectTimer = setTimeout(() => {
          this.disconnectTimer = null;
          if (generation === this.generation && pc.connectionState !== "connected") this.dropped();
        }, DISCONNECT_GRACE_MS);
      }
    });

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await waitForIce(pc);
    // Closed while the offer was made (the room was left, or React's strict mode left and came back): nothing is asked of the server.
    if (generation !== this.generation || this.closed) return;
    const sdp = pc.localDescription?.sdp;
    if (!sdp) throw new Error("no_offer");

    const view = await this.options.open(sdp);
    if (generation !== this.generation || this.closed) return;
    if (!view.grant) throw new Refused(problemOf(view.reason));
    // This room speaks GPT-Live only; any other grant is a server out of step with it.
    if (view.grant.engine !== "live") throw new Refused("voice_unavailable");
    await pc.setRemoteDescription({ type: "answer", sdp: view.grant.sdp });

    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("connect_timeout")), CONNECT_TIMEOUT_MS);
      const check = () => {
        if (dc.readyState === "open" && (pc.connectionState === "connected" || pc.iceConnectionState === "connected" || pc.iceConnectionState === "completed")) {
          clearTimeout(timer);
          dc.removeEventListener("open", check);
          pc.removeEventListener("connectionstatechange", check);
          resolve();
        } else if (pc.connectionState === "failed") {
          clearTimeout(timer);
          reject(new Error("peer_failed"));
        }
      };
      dc.addEventListener("open", check);
      pc.addEventListener("connectionstatechange", check);
      check();
    });
  }

  private listenTo(stream: MediaStream): void {
    try {
      this.context?.close().catch(() => {});
      const context = new AudioContext();
      const analyser = context.createAnalyser();
      analyser.fftSize = 512;
      context.createMediaStreamSource(stream).connect(analyser);
      this.context = context;
      this.analyser = analyser;
      this.samples = new Uint8Array(analyser.fftSize);
      if (context.state === "suspended") void context.resume().catch(() => {});
    } catch {
      // Without an analyser Aria's states follow her words only.
      this.analyser = null;
    }
  }

  private dropped(): void {
    if (this.closed) return;
    this.release();
    this.reconnectOrFail();
  }

  private reconnectOrFail(): void {
    if (this.attempts >= MAX_RECONNECTS) {
      this.set({ status: "failed", problem: "connection_failed", speaking: false, listening: false, working: false });
      return;
    }
    this.attempts += 1;
    this.timings.reconnects += 1;
    this.set({ status: "reconnecting", speaking: false, listening: false, working: false });
    setTimeout(() => void this.connect(), 800 * this.attempts);
  }

  /* ------------------------------ the session's events ------------------------------ */

  private handle(data: unknown): void {
    if (typeof data !== "string") return;
    let raw: unknown;
    try {
      raw = JSON.parse(data);
    } catch {
      return;
    }
    const now = performance.now();
    const event = readLiveEvent(raw, this.options.help);
    if (this.backend.handle(event, now)) this.set({ working: this.backend.busy });
    switch (event.kind) {
      case "caption":
        this.lastWords = now;
        this.captions.delta(event.delta, now);
        this.set({ caption: this.captions.text });
        break;
      case "tool_call":
        this.options.onToolCall({ callId: event.callId, name: event.name, action: event.action, choice: event.choice });
        break;
      default:
        break;
    }
  }

  private startTicking(): void {
    this.stopTicking();
    this.ticker = setInterval(() => this.tick(), LIVE_TUNING.tickMs);
  }

  private stopTicking(): void {
    if (this.ticker !== null) clearInterval(this.ticker);
    this.ticker = null;
  }

  private tick(): void {
    const now = performance.now();
    let hostLevel = 0;
    const analyser = this.analyser;
    const samples = this.samples;
    if (analyser && samples && this.context?.state === "running") {
      analyser.getByteTimeDomainData(samples);
      hostLevel = rms(samples);
    } else if (now - this.lastWords < WORDS_HOLD_MS) {
      hostLevel = WORDS_LEVEL;
    }
    const audible = !this.outputMuted();
    const hostEdge = this.host.step(audible ? hostLevel : 0, now);
    if (hostEdge === "start") {
      for (const metric of this.timings.ariaStarted(this.host.startedAt ?? now)) this.options.onMetric(metric);
    } else if (hostEdge === "end") {
      this.captions.end(now);
      this.set({ said: this.captions.said });
    }
    // She is heard only when Aria can hear her.
    const hearing = !this.inputMuted;
    const userEdge = this.user.step(hearing ? this.options.studentLevel() : 0, now);
    if (userEdge === "start") this.timings.studentStarted();
    else if (userEdge === "end" && this.user.endedAt !== null) this.timings.studentStopped(this.user.endedAt);
    if (this.backend.expire(now)) this.set({ working: false });
    this.set({ speaking: this.host.active, listening: this.user.active });
    this.setLevel(this.host.active ? hostLevel : 0);
  }

  /* ------------------------------ what the room does ------------------------------ */

  private send(event: Record<string, unknown>): boolean {
    const dc = this.dc;
    if (!dc || dc.readyState !== "open") return false;
    try {
      dc.send(JSON.stringify(event));
      return true;
    } catch {
      return false;
    }
  }

  /** A room note. Returns whether it was sent (false while the voice is not live). */
  note(text: string): boolean {
    if (this.snapshot.status !== "live") return false;
    const content = text.trim();
    if (content === "") return false;
    return this.send({ type: "session.instructions.append", event_id: eventId("note"), delegation_id: null, content });
  }

  /** The result of a call the backend made (a help, a chosen set); the backend then goes on. */
  respond(callId: string, text: string): void {
    const sent = this.send({ type: "response.item.create", event_id: eventId("tool"), item: { type: "function_call_output", call_id: callId, output: JSON.stringify({ screen: text }) } });
    if (sent) this.send({ type: "response.create", event_id: eventId("cont") });
  }

  /** Aria's sound off (and, with `input`, her hearing too) while the screen reads, a clip plays or an answer is recorded. */
  hush(reason: HushReason, on: boolean, options: { input: boolean } = { input: true }): void {
    if (on) this.hushes.set(reason, options);
    else this.hushes.delete(reason);
    // Nothing she says while the screen has the floor, or right after, is a reply to something the student said.
    this.timings.noReplyExpected();
    this.applyOutput();
    this.applyInput();
  }

  /** The student's own choice: Aria hears her, or not. */
  setHearing(on: boolean): void {
    this.deaf = !on;
    this.set({ deaf: this.deaf });
    this.applyInput();
  }

  private outputMuted(): boolean {
    return this.hushes.size > 0;
  }

  private applyOutput(): void {
    const muted = this.outputMuted();
    if (this.audio) this.audio.muted = muted;
    // Her words follow her sound: what she says unheard is not captioned.
    this.captions.heard = !muted;
  }

  /** Her microphone is muted to Aria: by her own choice, or while the room has the floor. */
  private inputHushed(): boolean {
    return this.deaf || [...this.hushes.values()].some((hush) => hush.input);
  }

  private applyInput(): void {
    const muted = this.inputHushed();
    this.inputMuted = muted;
    // The copy of the microphone sends silence, and the session is told to ignore it (once it can be told).
    if (this.track) this.track.enabled = !muted;
    if (muted !== this.serverMuted && this.send({ type: muted ? "session.input_audio.mute" : "session.input_audio.unmute", event_id: eventId("mic") })) this.serverMuted = muted;
    if (muted) this.user.reset();
  }

  /* ------------------------------ closing ------------------------------ */

  private release(): void {
    this.stopTicking();
    if (this.disconnectTimer !== null) clearTimeout(this.disconnectTimer);
    this.disconnectTimer = null;
    this.track?.stop();
    this.track = null;
    if (this.audio) {
      this.audio.srcObject = null;
      this.audio = null;
    }
    this.context?.close().catch(() => {});
    this.context = null;
    this.analyser = null;
    this.samples = null;
    try {
      this.dc?.close();
    } catch {
      // Already closed.
    }
    try {
      this.pc?.close();
    } catch {
      // Already closed.
    }
    this.dc = null;
    this.pc = null;
    this.host.reset();
    this.user.reset();
    // A new session starts hearing: `applyInput` tells it otherwise once it is open.
    this.serverMuted = false;
    this.setLevel(0);
  }

  /** Ends the session: the provider is told, the microphone's copy is stopped at once. */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.generation += 1;
    const metric = this.timings.closing();
    if (metric) this.options.onMetric(metric);
    const dc = this.dc;
    if (dc && dc.readyState === "open") {
      this.send({ type: "session.close", event_id: eventId("close") });
      // The microphone's copy and the sound stop now; the channel gets a moment to deliver the close.
      this.track?.stop();
      if (this.audio) this.audio.muted = true;
      this.stopTicking();
      setTimeout(() => this.release(), CLOSE_DRAIN_MS);
    } else {
      this.release();
    }
    this.set({ status: "off", speaking: false, listening: false, working: false });
  }
}
