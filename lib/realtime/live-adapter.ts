/**
 * Browser-side adapter for the OpenAI GPT-Live API (WebRTC).
 *
 * The same surface as `OpenAIRealtimeAdapter`, so the interview room drives
 * either engine through `VoiceAdapter`. What is different underneath:
 *
 *   - CONNECT. The SDP offer goes to our own server (`live-session` edge
 *     function), which creates the session with `POST /v1/live/sessions` and
 *     returns the answer. No key or client secret reaches the browser. The
 *     session is usable once `session.started` arrives on the data channel.
 *   - NO TURNS. Live is full duplex: no VAD events, no `response.create`, no
 *     "response done". Speech edges come from the audio that is really
 *     playing / captured, and transcript fragments are grouped into turns by
 *     `LiveCore` (see that file).
 *   - STEERING. Room directives are `session.instructions.append` events.
 *   - TOOLS. Function calls come from the reasoning engine behind the voice
 *     (Responses delegation) inside `response.event`; the result goes back
 *     as `response.item.create` + `response.create`.
 *   - CLOSE. `session.close`, then the connection is kept for a moment so
 *     the server can finish, then released.
 *
 * The session's `session.started` / `session.closed` events are not
 * forwarded to the browser on purpose (they carry the whole configuration,
 * including the director's prompt; see `live-session`). The adapter is
 * "open" when the peer connection and the data channel are up, and it
 * measures the session's length on its own clock.
 */
import {
  LiveCore,
  type DirectorNote,
  type LiveMetrics,
  type LiveServerEvent,
} from "./live-core";
import type { OpenAIRealtimeCallbacks, RealtimeServerEvent } from "./openai-adapter";
import type { VoiceAdapter } from "./voice-adapter";

export interface LiveExtraCallbacks {
  /** The reasoning engine's next move (status tag already parsed off). */
  onDirectorNote?: (note: DirectorNote) => void;
  /** True while the reasoning engine works on a delegated task. */
  onDirectorBusy?: (busy: boolean) => void;
  /** A delegation produced nothing for a long while. */
  onDirectorStalled?: () => void;
  /** The backend configuration was rejected; the voice runs alone. */
  onDirectorUnavailable?: (message: string) => void;
}

export interface LiveConnectTimings {
  /** Offer created + ICE gathered. */
  offerMs: number;
  /** Round trip through our server (which calls OpenAI). */
  exchangeMs: number;
  /** connect() called -> session.started. */
  startedMs: number;
  /** session.started -> the host's first audible speech. */
  firstAudioMs: number | null;
}

export interface LiveConnectOptions {
  audioElement: HTMLAudioElement;
  microphoneStream: MediaStream;
  /** Sends the SDP offer to the server and returns the answer. */
  exchange: (offerSdp: string) => Promise<{ sdp: string; sessionId: string }>;
  /** Receives the session's measurements once, when it ends. Numbers only. */
  report?: (metrics: Record<string, number | number[] | string | boolean | null>) => void;
}

const ICE_GATHER_MAX_MS = 2500;
const SESSION_START_TIMEOUT_MS = 15_000;
const CLOSE_DRAIN_MS = 2500;
const DISCONNECT_GRACE_MS = 6000;
const TICK_MS = 33;
/** Appended context is limited to 500 tokens; stay well inside it. */
const MAX_APPEND_CHARS = 1400;

let eventCounter = 0;
function eventId(prefix: string): string {
  eventCounter += 1;
  return `${prefix}_${eventCounter.toString(36)}_${Date.now().toString(36)}`;
}

export class LiveAdapter implements VoiceAdapter {
  readonly engine = "live" as const;

  private pc: RTCPeerConnection | null = null;
  private dc: RTCDataChannel | null = null;
  private localStream: MediaStream | null = null;
  private readonly callbacks: OpenAIRealtimeCallbacks;
  private readonly extra: LiveExtraCallbacks;
  private readonly core: LiveCore;

  private audioCtx: AudioContext | null = null;
  private hostAnalyser: AnalyserNode | null = null;
  private hostSrc: MediaStreamAudioSourceNode | null = null;
  private userAnalyser: AnalyserNode | null = null;
  private userSrc: MediaStreamAudioSourceNode | null = null;
  private hostBuf: Uint8Array<ArrayBuffer> | null = null;
  private userBuf: Uint8Array<ArrayBuffer> | null = null;
  private tickHandle: ReturnType<typeof setInterval> | null = null;
  private tickCount = 0;
  /** Levels from getStats(), used while the AudioContext is not running. */
  private statsLevels: { host: number; user: number } | null = null;
  private statsPending = false;

  private opened = false;
  private remoteSet = false;
  /** When the server created the session (the SDP exchange returned). */
  private sessionCreatedAt: number | null = null;
  private closeRequested = false;
  private sessionClosed = false;
  /** Set by disconnect(): the room is gone, forward nothing to it. */
  private detached = false;
  private finalized = false;
  private startTimer: ReturnType<typeof setTimeout> | null = null;
  private disconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private drainTimer: ReturnType<typeof setTimeout> | null = null;
  private report: LiveConnectOptions["report"];
  private connectStartedAt = 0;
  private sessionStartedAt: number | null = null;
  private timings: LiveConnectTimings = { offerMs: 0, exchangeMs: 0, startedMs: 0, firstAudioMs: null };
  private sessionId: string | null = null;
  /** function call id -> delegation id, for the result. */
  private callDelegations = new Map<string, string | null>();
  /** A turn's speech bursts: the room hears one start and one stop per turn. */
  private turnPlayback = new Map<string, { lastStopAt: number; cleared: boolean }>();

  constructor(callbacks: OpenAIRealtimeCallbacks = {}, extra: LiveExtraCallbacks = {}) {
    this.callbacks = callbacks;
    this.extra = extra;
    this.core = new LiveCore({
      onSessionStarted: (id) => {
        if (id) this.sessionId = id;
        this.markOpen();
      },
      onSessionClosed: ({ reason }) => {
        this.sessionClosed = true;
        if (this.closeRequested) {
          this.finalize();
          return;
        }
        // The server ended the session (expired, safety, connection lost).
        if (!this.detached) this.callbacks.onError?.(new Error(`live_session_${reason ?? "closed"}`));
      },
      onWarning: ({ code, message }) => {
        if (typeof console !== "undefined") console.warn("[live] server warning:", code, message);
      },
      onUserSpeechStart: () => {
        if (!this.detached) this.callbacks.onUserSpeechStart?.();
      },
      onUserSpeechStop: () => {
        if (!this.detached) this.callbacks.onUserSpeechStop?.();
      },
      onHostSpeechStart: (turnId) => {
        if (this.sessionStartedAt !== null && this.timings.firstAudioMs === null) {
          this.timings.firstAudioMs = Date.now() - this.sessionStartedAt;
        }
        if (this.detached) return;
        this.callbacks.onAssistantAudioStart?.();
        if (!this.turnPlayback.has(turnId)) {
          this.turnPlayback.set(turnId, { lastStopAt: 0, cleared: false });
          this.callbacks.onAssistantPlaybackStart?.(turnId);
        }
      },
      onHostSpeechStop: (turnId, reason, at) => {
        if (turnId) {
          const p = this.turnPlayback.get(turnId);
          if (p) {
            p.lastStopAt = at;
            if (reason === "cleared") p.cleared = true;
          }
        }
        if (!this.detached) this.callbacks.onAssistantAudioEnd?.();
      },
      onHostDelta: (text, turnId) => {
        if (!this.detached) this.callbacks.onAssistantTranscriptDelta?.(text, turnId);
      },
      onHostTurnDone: (text, turnId, info) => {
        const p = this.turnPlayback.get(turnId);
        this.turnPlayback.delete(turnId);
        if (this.detached) return;
        this.callbacks.onAssistantTranscriptDone?.(text, turnId);
        // The pacer and the room's clocks get one stop per turn, stamped with
        // the moment the voice really ended.
        this.callbacks.onAssistantPlaybackStop?.(
          turnId,
          p?.cleared ? "cleared" : "stopped",
          p && p.lastStopAt > 0 ? p.lastStopAt : info.endedAt,
        );
        this.callbacks.onAssistantMessageDone?.(text, { startedAt: info.startedAt, endedAt: info.endedAt });
      },
      onUserDelta: (text) => {
        if (!this.detached) this.callbacks.onUserTranscriptDelta?.(text);
      },
      onUserTurnDone: (text, info) => {
        if (this.detached) return;
        this.callbacks.onUserTranscriptDone?.(text, {
          startedAt: info.startedAt,
          endedAt: info.endedAt,
          overlappedHost: info.overlappedHost,
        });
      },
      onToolCall: (call) => {
        this.callDelegations.set(call.callId, call.delegationId);
        if (this.detached) {
          // Nobody is left to act on it; still unblock the backend.
          this.respondToTool(call.callId, { ok: true });
          return;
        }
        this.callbacks.onToolCall?.({ name: call.name, args: call.args, callId: call.callId });
      },
      onDirectorNote: (note) => {
        if (!this.detached) this.extra.onDirectorNote?.(note);
      },
      onDirectorBusy: (busy) => {
        if (!this.detached) this.extra.onDirectorBusy?.(busy);
      },
      onDirectorStalled: () => {
        if (!this.detached) this.extra.onDirectorStalled?.();
      },
      onDirectorUnavailable: (message) => {
        if (!this.detached) this.extra.onDirectorUnavailable?.(message);
      },
    });
  }

  get connectTimings(): LiveConnectTimings {
    return { ...this.timings };
  }

  get liveSessionId(): string | null {
    return this.sessionId;
  }

  getMetrics(): LiveMetrics {
    return this.core.metrics();
  }

  isDirectorBusy(): boolean {
    return this.core.isDirectorBusy;
  }

  async connect(opts: LiveConnectOptions): Promise<void> {
    const { audioElement, microphoneStream, exchange } = opts;
    if (this.pc) throw new Error("live_adapter_already_connected");
    this.report = opts.report;
    this.connectStartedAt = Date.now();

    const pc = new RTCPeerConnection();
    this.pc = pc;
    this.localStream = microphoneStream;

    pc.ontrack = (event) => {
      const stream = event.streams[0] ?? new MediaStream([event.track]);
      audioElement.srcObject = stream;
      audioElement.autoplay = true;
      void audioElement.play().catch(() => {
        /* autoplay may be blocked until a gesture; the room shows its own hint */
      });
      this.attachAnalyser("host", stream);
    };

    for (const track of microphoneStream.getAudioTracks()) pc.addTrack(track, microphoneStream);
    this.attachAnalyser("user", microphoneStream);

    // The data channel and its listeners exist before the offer is created.
    const dc = pc.createDataChannel("oai-events");
    this.dc = dc;
    dc.addEventListener("message", (e) => this.handleMessage(e));
    dc.addEventListener("open", () => this.maybeOpen());
    dc.addEventListener("close", () => {
      if (this.closeRequested || this.detached) {
        this.finalize();
        return;
      }
      this.callbacks.onClose?.();
    });
    dc.addEventListener("error", () => {
      if (this.closeRequested || this.detached) return;
      this.callbacks.onError?.(new Error("data_channel_error"));
    });

    pc.addEventListener("connectionstatechange", () => {
      const state = pc.connectionState;
      if (state === "connected" && this.disconnectTimer !== null) {
        clearTimeout(this.disconnectTimer);
        this.disconnectTimer = null;
      }
      if (this.closeRequested || this.detached) return;
      if (state === "failed") {
        this.callbacks.onError?.(new Error("peer_connection_failed"));
      } else if (state === "disconnected" && this.disconnectTimer === null) {
        // WebRTC often recovers from "disconnected" by itself; give it a moment.
        this.disconnectTimer = setTimeout(() => {
          this.disconnectTimer = null;
          if (this.closeRequested || this.detached) return;
          if (pc.connectionState !== "connected") {
            this.callbacks.onError?.(new Error("peer_connection_disconnected"));
          }
        }, DISCONNECT_GRACE_MS);
      }
    });

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await waitForIceGathering(pc, ICE_GATHER_MAX_MS);
    const offerSdp = pc.localDescription?.sdp ?? offer.sdp ?? "";
    if (!offerSdp) throw new Error("live_missing_local_sdp");
    this.timings.offerMs = Date.now() - this.connectStartedAt;

    // The room already left (a remount, a cancelled start): do not create a
    // session nobody will use.
    if (this.detached || this.pc !== pc) return;
    const exchangeStartedAt = Date.now();
    const answer = await exchange(offerSdp);
    this.timings.exchangeMs = Date.now() - exchangeStartedAt;
    this.sessionCreatedAt = Date.now();
    this.sessionId = answer.sessionId;
    if (this.detached || this.pc !== pc) return;

    // The HTTP request started the session: no `session.start` is sent here.
    await pc.setRemoteDescription({ type: "answer", sdp: answer.sdp });
    this.remoteSet = true;
    this.startTicking();
    if (!this.opened) {
      this.startTimer = setTimeout(() => {
        this.startTimer = null;
        if (this.opened || this.detached) return;
        this.callbacks.onError?.(new Error("live_session_start_timeout"));
      }, SESSION_START_TIMEOUT_MS);
    }
    this.maybeOpen();
  }

  /** The session is usable: the answer is applied and the event channel is up. */
  private maybeOpen(): void {
    if (this.remoteSet && this.dc?.readyState === "open") this.markOpen();
  }

  private markOpen(): void {
    if (this.opened) return;
    this.opened = true;
    this.sessionStartedAt = Date.now();
    this.timings.startedMs = this.sessionStartedAt - this.connectStartedAt;
    if (this.startTimer !== null) {
      clearTimeout(this.startTimer);
      this.startTimer = null;
    }
    if (!this.detached) this.callbacks.onOpen?.();
  }

  // ---- VoiceAdapter ----

  /** Live decides by itself when to speak; there is nothing to cancel. */
  cancelActiveResponse(): void {}

  isResponseActive(): boolean {
    return false;
  }

  /** A room directive ("[SYSTEM NOTE] ..."): a trusted instruction for the voice. */
  sendUserText(text: string): void {
    this.appendInstruction(text);
  }

  requestFarewell(instructions: string): void {
    this.appendInstruction(instructions);
  }

  private appendInstruction(text: string): void {
    const content = text.trim().slice(0, MAX_APPEND_CHARS);
    if (!content) return;
    this.send({
      type: "session.instructions.append",
      event_id: eventId("ins"),
      delegation_id: null,
      content,
    });
  }

  respondToTool(
    callId: string,
    output: unknown,
    options?: { followUpInstructions?: string; createResponse?: boolean },
  ): void {
    const delegationId = this.callDelegations.get(callId) ?? null;
    this.callDelegations.delete(callId);
    this.core.noteToolResult(delegationId);
    this.send({
      type: "response.item.create",
      event_id: eventId("tool"),
      item: {
        type: "function_call_output",
        call_id: callId,
        output: JSON.stringify(output ?? {}),
      },
    });
    // Appending the result does not resume the backend; this does.
    if (options?.createResponse !== false) {
      this.send({ type: "response.create", event_id: eventId("cont") });
    }
  }

  setMicEnabled(enabled: boolean): boolean {
    const track = this.localStream?.getAudioTracks()[0];
    if (!track) return false;
    track.enabled = enabled;
    return track.enabled;
  }

  isMicEnabled(): boolean {
    return this.localStream?.getAudioTracks()[0]?.enabled ?? false;
  }

  /** Finish the open transcript turns now, so the room can store them. */
  flush(): void {
    this.core.flush(Date.now());
  }

  /**
   * The room is done with this session. Stores what is still buffered,
   * releases the microphone at once, and closes the Live session gracefully
   * in the background so its final usage can be collected.
   */
  disconnect(): void {
    if (this.detached) return;
    this.core.flush(Date.now());
    this.detached = true;
    this.stopTicking();
    for (const timer of [this.startTimer, this.disconnectTimer]) {
      if (timer !== null) clearTimeout(timer);
    }
    this.startTimer = null;
    this.disconnectTimer = null;
    this.releaseAudio();
    this.localStream?.getTracks().forEach((t) => t.stop());
    this.localStream = null;

    const dc = this.dc;
    if (dc && dc.readyState === "open" && this.opened && !this.sessionClosed) {
      this.closeRequested = true;
      try {
        dc.send(JSON.stringify({ type: "session.close", event_id: eventId("close") }));
      } catch {
        this.finalize();
        return;
      }
      this.drainTimer = setTimeout(() => this.finalize(), CLOSE_DRAIN_MS);
      return;
    }
    this.finalize();
  }

  // ---- internals ----

  private send(event: Record<string, unknown>): void {
    if (!this.dc || this.dc.readyState !== "open") throw new Error("data_channel_not_open");
    this.dc.send(JSON.stringify(event));
  }

  /** Report the measurements once and release the connection. */
  private finalize(): void {
    if (this.finalized) return;
    this.finalized = true;
    if (this.drainTimer !== null) {
      clearTimeout(this.drainTimer);
      this.drainTimer = null;
    }
    // The server's usage counter ticks every 15 s; the session's own length
    // (created -> now) is the better figure for the last stretch.
    if (this.sessionCreatedAt !== null) {
      this.core.noteSessionLength((Date.now() - this.sessionCreatedAt) / 1000);
    }
    const metrics = this.core.metrics();
    const summary = {
      ...metrics,
      connect_offer_ms: this.timings.offerMs,
      connect_exchange_ms: this.timings.exchangeMs,
      connect_started_ms: this.timings.startedMs,
      first_audio_ms: this.timings.firstAudioMs,
      usage_confirmed: this.sessionClosed,
    };
    if (this.opened) {
      if (typeof console !== "undefined") console.info("[live] session summary", summary);
      try {
        this.report?.(summary);
      } catch {
        /* reporting is best-effort */
      }
    }
    try {
      this.dc?.close();
    } catch {
      /* noop */
    }
    try {
      this.pc?.close();
    } catch {
      /* noop */
    }
    this.dc = null;
    this.pc = null;
    this.callDelegations.clear();
    this.turnPlayback.clear();
  }

  private handleMessage(e: MessageEvent<string>): void {
    let event: LiveServerEvent | null = null;
    try {
      event = JSON.parse(e.data) as LiveServerEvent;
    } catch {
      return;
    }
    if (!event || typeof event.type !== "string") return;
    // Any server event means the session is running.
    if (this.remoteSet) this.markOpen();
    if (!this.detached) this.callbacks.onRawEvent?.(event as RealtimeServerEvent);
    this.core.handleEvent(event, Date.now());
  }

  private startTicking(): void {
    if (this.tickHandle !== null) return;
    // setInterval, not requestAnimationFrame: turn-taking must keep working
    // in a background tab.
    this.tickHandle = setInterval(() => this.tick(), TICK_MS);
  }

  private stopTicking(): void {
    if (this.tickHandle !== null) {
      clearInterval(this.tickHandle);
      this.tickHandle = null;
    }
  }

  private tick(): void {
    const now = Date.now();
    this.tickCount += 1;
    let host = 0;
    let user = 0;
    const ctxRunning = this.audioCtx?.state === "running";
    if (ctxRunning) {
      if (this.hostAnalyser && this.hostBuf) {
        this.hostAnalyser.getByteTimeDomainData(this.hostBuf);
        host = rms(this.hostBuf);
      }
      if (this.userAnalyser && this.userBuf) {
        this.userAnalyser.getByteTimeDomainData(this.userBuf);
        user = rms(this.userBuf);
      }
    } else {
      // A suspended AudioContext reads silence. Keep the conversation logic
      // alive from the connection's own audio levels and try to resume.
      if (this.tickCount % 3 === 0) this.pollStats();
      if (this.tickCount % 30 === 0) void this.audioCtx?.resume().catch(() => {});
      host = this.statsLevels?.host ?? 0;
      user = this.statsLevels?.user ?? 0;
    }
    if (!this.isMicEnabled()) user = 0;
    this.callbacks.onAssistantAudioLevel?.(host);
    this.callbacks.onUserAudioLevel?.(user);
    this.core.noteLevels(host, user, now);
    this.core.tick(now);
  }

  private pollStats(): void {
    const pc = this.pc;
    if (!pc || this.statsPending) return;
    this.statsPending = true;
    pc.getStats()
      .then((stats) => {
        let host = 0;
        let user = 0;
        stats.forEach((s: { type?: string; kind?: string; audioLevel?: number }) => {
          if (typeof s.audioLevel !== "number") return;
          if (s.type === "inbound-rtp" && s.kind === "audio") host = Math.max(host, s.audioLevel);
          if (s.type === "media-source" && s.kind === "audio") user = Math.max(user, s.audioLevel);
        });
        this.statsLevels = { host, user };
      })
      .catch(() => {})
      .finally(() => {
        this.statsPending = false;
      });
  }

  private attachAnalyser(side: "host" | "user", stream: MediaStream): void {
    if (typeof window === "undefined") return;
    if (!this.audioCtx) {
      const Ctor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      this.audioCtx = new Ctor();
      void this.audioCtx.resume().catch(() => {});
    }
    const ctx = this.audioCtx;
    const src = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    analyser.smoothingTimeConstant = 0.5;
    src.connect(analyser);
    if (side === "host") {
      try {
        this.hostSrc?.disconnect();
      } catch {
        /* noop */
      }
      this.hostSrc = src;
      this.hostAnalyser = analyser;
      this.hostBuf = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
    } else {
      try {
        this.userSrc?.disconnect();
      } catch {
        /* noop */
      }
      this.userSrc = src;
      this.userAnalyser = analyser;
      this.userBuf = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
    }
  }

  private releaseAudio(): void {
    for (const src of [this.hostSrc, this.userSrc]) {
      try {
        src?.disconnect();
      } catch {
        /* noop */
      }
    }
    try {
      void this.audioCtx?.close();
    } catch {
      /* noop */
    }
    this.audioCtx = null;
    this.hostAnalyser = null;
    this.userAnalyser = null;
    this.hostSrc = null;
    this.userSrc = null;
  }
}

function waitForIceGathering(pc: RTCPeerConnection, maxMs: number): Promise<void> {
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
    const timer = setTimeout(done, maxMs);
    pc.addEventListener("icegatheringstatechange", onState);
  });
}

function rms(buf: Uint8Array): number {
  if (buf.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < buf.length; i++) {
    const v = (buf[i] - 128) / 128;
    sum += v * v;
  }
  return Math.min(1, Math.sqrt(sum / buf.length));
}
