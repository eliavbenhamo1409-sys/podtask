/**
 * Pure logic of the GPT-Live interview engine (no DOM, no WebRTC, no timers).
 *
 * GPT-Live is full duplex and has no turns: the server sends transcript
 * fragments for both speakers (`session.input_transcript.delta`,
 * `session.output_transcript.delta`), never a "response done" or a "speech
 * stopped". Who is speaking is decided from the audio that is actually
 * playing / being captured, as the Live docs require ("drive the speaking
 * indicator from your audio player").
 *
 * This class takes three inputs:
 *   - `handleEvent(event, now)`   every JSON event from the data channel
 *   - `noteLevels(host, user, now)` RMS of the remote and local audio, ~30/s
 *   - `tick(now)`                 a clock, ~30/s
 * and turns them into what the room needs: speech edges for both sides,
 * caption deltas, finished turns (for the transcript in the database), the
 * director's notes and tool calls (Responses delegation), and measurements.
 *
 * `now` is always a wall-clock millisecond value supplied by the caller, so
 * a recorded session can be replayed through it in tests.
 */

export interface LiveServerEvent {
  type: string;
  event_id?: string;
  [k: string]: unknown;
}

export interface LiveTurnInfo {
  /** Wall-clock ms of the first audio / first fragment of the turn. */
  startedAt: number;
  endedAt: number;
  /** Position on the session timeline, when the fragments carried one. */
  startMs: number | null;
  endMs: number | null;
}

export interface LiveToolCall {
  name: string;
  args: Record<string, unknown>;
  callId: string;
  delegationId: string | null;
}

export type DirectorMove = "stay" | "next" | "wrap";

export interface DirectorNote {
  /** 1-based planned question on the table after the host speaks; null when the tag is missing. */
  question: number | null;
  move: DirectorMove | null;
  /** The note without its status tag. */
  text: string;
  delegationId: string | null;
  /** Delegation start to note, ms. */
  latencyMs: number | null;
}

export interface LiveCoreCallbacks {
  onSessionStarted?: (sessionId: string | null) => void;
  onSessionClosed?: (info: { reason: string | null; seconds: number | null }) => void;
  /** A rejected command or a moderation cut. The session keeps running. */
  onWarning?: (info: { code: string; message: string }) => void;
  onUserSpeechStart?: (at: number) => void;
  onUserSpeechStop?: (at: number) => void;
  onHostSpeechStart?: (turnId: string, at: number) => void;
  /** "cleared" = the host fell silent while the student was speaking. */
  onHostSpeechStop?: (turnId: string | null, reason: "stopped" | "cleared", at: number) => void;
  onHostDelta?: (text: string, turnId: string) => void;
  onHostTurnDone?: (text: string, turnId: string, info: LiveTurnInfo) => void;
  onUserDelta?: (text: string) => void;
  onUserTurnDone?: (text: string, info: LiveTurnInfo & { overlappedHost: boolean }) => void;
  onToolCall?: (call: LiveToolCall) => void;
  onDirectorNote?: (note: DirectorNote) => void;
  /** True while the reasoning engine is working on a delegated task. */
  onDirectorBusy?: (busy: boolean) => void;
  /** A delegation produced nothing for `directorStallMs`. Fired once per delegation. */
  onDirectorStalled?: () => void;
  /** The backend configuration was rejected; the voice has to run alone. */
  onDirectorUnavailable?: (message: string) => void;
  onUsage?: (seconds: number) => void;
}

export interface LiveCoreOptions {
  /** RMS above which the host / the student counts as audible. */
  hostOnLevel?: number;
  hostOffLevel?: number;
  userOnLevel?: number;
  userOffLevel?: number;
  /** Audio must stay above the level this long to count as speech. */
  hostAttackMs?: number;
  userAttackMs?: number;
  /** Speech ends after this long below the level. */
  hostReleaseMs?: number;
  userReleaseMs?: number;
  /** A turn is finished after this long without audio and without text. */
  hostTurnQuietMs?: number;
  hostTurnTextQuietMs?: number;
  userTurnQuietMs?: number;
  userTurnTextQuietMs?: number;
  /** A turn that got audio but no text is dropped after this long. */
  emptyTurnGiveUpMs?: number;
  directorStallMs?: number;
  makeId?: () => string;
}

const DEFAULTS: Required<Omit<LiveCoreOptions, "makeId">> = {
  hostOnLevel: 0.02,
  hostOffLevel: 0.012,
  userOnLevel: 0.05,
  userOffLevel: 0.035,
  hostAttackMs: 60,
  userAttackMs: 140,
  hostReleaseMs: 700,
  userReleaseMs: 1100,
  hostTurnQuietMs: 1000,
  hostTurnTextQuietMs: 900,
  userTurnQuietMs: 1400,
  userTurnTextQuietMs: 1500,
  emptyTurnGiveUpMs: 3500,
  directorStallMs: 10_000,
};

/** Price table for the cost estimate (USD). Voice per minute, backend per 1M tokens. */
export const LIVE_PRICES = {
  voiceActivePerMinute: 0.05,
  backendInputPerM: 2,
  backendCachedInputPerM: 0.1,
  backendOutputPerM: 10,
} as const;

export interface LiveMetrics {
  /** Per exchange: the student stopped speaking -> the host started. */
  voice_latency_ms: number[];
  /** Per delegation: delegation created -> backend response finished. */
  delegation_ms: number[];
  /** Per director note: note received -> the host's next speech. */
  note_to_speech_ms: number[];
  delegations: number;
  director_notes: number;
  director_notes_untagged: number;
  director_stalls: number;
  director_failures: number;
  tool_calls: number;
  warnings: number;
  host_turns: number;
  user_turns: number;
  backchannels: number;
  echoes_dropped: number;
  barge_ins: number;
  voice_seconds: number;
  context_usage_ratio: number;
  backend_responses: number;
  backend_input_tokens: number;
  backend_cached_tokens: number;
  backend_output_tokens: number;
  backend_reasoning_tokens: number;
  est_cost_usd: number;
}

interface HostTurn {
  id: string;
  text: string;
  /** Text held back while the turn may still turn out to be a backchannel. */
  held: string;
  startedAt: number;
  lastTextAt: number | null;
  startMs: number | null;
  endMs: number | null;
  /** The student was audible when this turn began. */
  overUser: boolean;
  /** The turn's speech has been announced to the room. */
  speechAnnounced: boolean;
}

interface UserTurn {
  text: string;
  startedAt: number;
  lastTextAt: number | null;
  startMs: number | null;
  endMs: number | null;
  /** Total ms the host was audible while this turn was open. */
  hostOverlapMs: number;
}

interface Delegation {
  id: string;
  createdAt: number;
  /** Function calls waiting for a result from the room. */
  pendingCalls: number;
  /** Function calls the current backend response made (a continuation follows). */
  callsInResponse: number;
  measured: boolean;
  noteEmitted: boolean;
  stalledFired: boolean;
  done: boolean;
  textByItem: Map<string, string>;
}

const TAG_RE = /^\s*\[\[\s*q\s*:\s*(\d{1,2})\s*[,;]?\s*move\s*:\s*([a-z_]+)\s*\]\]\s*/i;
/** A stray tag anywhere in spoken text (the host must never say it). */
export const DIRECTOR_TAG_ANYWHERE_RE = /\[\[[^\]]{0,40}\]\]/g;

export function parseDirectorNote(raw: string): { question: number | null; move: DirectorMove | null; text: string } {
  const m = TAG_RE.exec(raw);
  if (!m) return { question: null, move: null, text: raw.trim() };
  const n = Number.parseInt(m[1], 10);
  const moveRaw = m[2].toLowerCase();
  const move: DirectorMove | null =
    moveRaw === "stay" || moveRaw === "next" || moveRaw === "wrap" ? moveRaw : null;
  return {
    question: Number.isFinite(n) && n >= 1 ? n : null,
    move,
    text: raw.slice(m[0].length).trim(),
  };
}

function parseArgs(text: unknown): Record<string, unknown> {
  if (typeof text !== "string" || !text) return {};
  try {
    const value: unknown = JSON.parse(text);
    return value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function words(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[.,!?;:()[\]{}"'`\-–—،؛؟…]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

/** Share of `a`'s words that also appear in `b` (0..1). */
export function wordOverlap(a: string, b: string): number {
  const aw = words(a);
  if (aw.length === 0) return 0;
  const bw = new Set(words(b));
  let common = 0;
  for (const w of aw) if (bw.has(w)) common += 1;
  return common / aw.length;
}

let idCounter = 0;
function defaultMakeId(): string {
  idCounter += 1;
  return `lv_${idCounter.toString(36)}_${Date.now().toString(36)}`;
}

function pushCapped(list: number[], value: number, cap = 40): void {
  if (list.length < cap) list.push(Math.round(value));
}

export class LiveCore {
  private readonly cb: LiveCoreCallbacks;
  private readonly o: Required<Omit<LiveCoreOptions, "makeId">>;
  private readonly makeId: () => string;

  private started = false;
  private closed = false;

  // ---- audio state ----
  private hostSpeaking = false;
  private hostAboveSince: number | null = null;
  private hostBelowSince: number | null = null;
  private hostSpeechStartedAt: number | null = null;
  private userSpeaking = false;
  private userAboveSince: number | null = null;
  private userBelowSince: number | null = null;
  /** When the student's current (or last) stretch of speech began. */
  private userSpeechStartedAt: number | null = null;
  private lastUserStopAt: number | null = null;
  /** Ms the host was audible during the student's current stretch of speech. */
  private userSpeechOverlapMs = 0;
  private lastLevelAt: number | null = null;
  /** True once the host spoke after the student's last stop (latency measured once). */
  private latencyTaken = true;

  // ---- turns ----
  private hostTurn: HostTurn | null = null;
  private userTurn: UserTurn | null = null;
  /** Recent host text, for the echo check. */
  private recentHost: { at: number; text: string }[] = [];

  // ---- director ----
  private delegations = new Map<string, Delegation>();
  private busy = false;
  private countedResponses = new Set<string>();
  private pendingNoteAt: number | null = null;
  private unavailableFired = false;

  private m: LiveMetrics = {
    voice_latency_ms: [],
    delegation_ms: [],
    note_to_speech_ms: [],
    delegations: 0,
    director_notes: 0,
    director_notes_untagged: 0,
    director_stalls: 0,
    director_failures: 0,
    tool_calls: 0,
    warnings: 0,
    host_turns: 0,
    user_turns: 0,
    backchannels: 0,
    echoes_dropped: 0,
    barge_ins: 0,
    voice_seconds: 0,
    context_usage_ratio: 0,
    backend_responses: 0,
    backend_input_tokens: 0,
    backend_cached_tokens: 0,
    backend_output_tokens: 0,
    backend_reasoning_tokens: 0,
    est_cost_usd: 0,
  };

  constructor(callbacks: LiveCoreCallbacks = {}, options: LiveCoreOptions = {}) {
    this.cb = callbacks;
    const { makeId, ...rest } = options;
    this.o = { ...DEFAULTS, ...rest };
    this.makeId = makeId ?? defaultMakeId;
  }

  get isStarted(): boolean {
    return this.started;
  }

  get isHostSpeaking(): boolean {
    return this.hostSpeaking;
  }

  get isUserSpeaking(): boolean {
    return this.userSpeaking;
  }

  get isDirectorBusy(): boolean {
    return this.busy;
  }

  metrics(): LiveMetrics {
    const m = this.m;
    const uncached = Math.max(0, m.backend_input_tokens - m.backend_cached_tokens);
    m.est_cost_usd =
      Math.round(
        ((m.voice_seconds / 60) * LIVE_PRICES.voiceActivePerMinute +
          (uncached / 1e6) * LIVE_PRICES.backendInputPerM +
          (m.backend_cached_tokens / 1e6) * LIVE_PRICES.backendCachedInputPerM +
          (m.backend_output_tokens / 1e6) * LIVE_PRICES.backendOutputPerM) *
          10_000,
      ) / 10_000;
    return { ...m, voice_latency_ms: [...m.voice_latency_ms], delegation_ms: [...m.delegation_ms], note_to_speech_ms: [...m.note_to_speech_ms] };
  }

  /**
   * The session's length on the caller's clock, in seconds. Used when it is
   * ahead of the server's periodic usage counter (which ticks every 15 s and
   * whose final value the browser does not receive).
   */
  noteSessionLength(seconds: number): void {
    if (Number.isFinite(seconds) && seconds > this.m.voice_seconds) {
      this.m.voice_seconds = Math.round(seconds);
    }
  }

  // -------------------------------------------------------------------------
  // Audio
  // -------------------------------------------------------------------------

  noteLevels(hostLevel: number, userLevel: number, now: number): void {
    const dt = this.lastLevelAt === null ? 0 : Math.min(250, Math.max(0, now - this.lastLevelAt));
    this.lastLevelAt = now;

    // Host.
    if (hostLevel >= this.o.hostOnLevel) {
      this.hostBelowSince = null;
      if (this.hostAboveSince === null) this.hostAboveSince = now;
      if (!this.hostSpeaking && now - this.hostAboveSince >= this.o.hostAttackMs) {
        this.beginHostSpeech(this.hostAboveSince);
      }
    } else if (hostLevel < this.o.hostOffLevel) {
      this.hostAboveSince = null;
      if (this.hostBelowSince === null) this.hostBelowSince = now;
      if (this.hostSpeaking && now - this.hostBelowSince >= this.o.hostReleaseMs) {
        this.endHostSpeech(this.hostBelowSince);
      }
    }

    // Student.
    if (userLevel >= this.o.userOnLevel) {
      this.userBelowSince = null;
      if (this.userAboveSince === null) this.userAboveSince = now;
      if (!this.userSpeaking && now - this.userAboveSince >= this.o.userAttackMs) {
        this.userSpeaking = true;
        this.userSpeechStartedAt = this.userAboveSince;
        this.userSpeechOverlapMs = 0;
        this.latencyTaken = false;
        this.cb.onUserSpeechStart?.(this.userAboveSince);
      }
    } else if (userLevel < this.o.userOffLevel) {
      this.userAboveSince = null;
      if (this.userBelowSince === null) this.userBelowSince = now;
      if (this.userSpeaking && now - this.userBelowSince >= this.o.userReleaseMs) {
        this.userSpeaking = false;
        this.lastUserStopAt = this.userBelowSince;
        this.cb.onUserSpeechStop?.(this.userBelowSince);
      }
    }

    if (this.hostSpeaking) {
      if (this.userActive(now)) this.userSpeechOverlapMs += dt;
      if (this.userTurn && (this.userSpeaking || this.userTurn.lastTextAt === null)) {
        this.userTurn.hostOverlapMs += dt;
      }
    }
  }

  /**
   * The student is making sound right now. `userSpeaking` stays true through
   * the release hold after the last word; this does not (a short dip between
   * words still counts).
   */
  private userActive(now: number): boolean {
    return this.userSpeaking && (this.userBelowSince === null || now - this.userBelowSince < 350);
  }

  private beginHostSpeech(at: number): void {
    this.hostSpeaking = true;
    this.hostSpeechStartedAt = at;
    if (!this.hostTurn) this.hostTurn = this.newHostTurn(at);
    this.announceHostSpeech();
  }

  /** Tell the room the host is speaking, unless the turn may be a backchannel. */
  private announceHostSpeech(): void {
    const turn = this.hostTurn;
    if (!turn || turn.speechAnnounced || !this.hostSpeaking) return;
    if (turn.overUser && turn.held.length > 0 && !this.heldIsSubstantial(turn)) return;
    if (turn.overUser && turn.text.length === 0 && turn.held.length === 0) return;
    turn.speechAnnounced = true;
    const at = this.hostSpeechStartedAt ?? turn.startedAt;
    // Measurements: the student stopped -> the host answers. While the
    // student's release hold is still running, the stop is where the level fell.
    const stopAt = this.userSpeaking ? this.userBelowSince : this.lastUserStopAt;
    if (!this.latencyTaken && stopAt !== null) {
      const latency = at - stopAt;
      if (latency >= 0 && latency < 30_000) {
        pushCapped(this.m.voice_latency_ms, latency);
        this.latencyTaken = true;
      }
    }
    if (this.pendingNoteAt !== null) {
      const d = at - this.pendingNoteAt;
      if (d >= -500 && d < 30_000) pushCapped(this.m.note_to_speech_ms, Math.max(0, d));
      this.pendingNoteAt = null;
    }
    this.cb.onHostSpeechStart?.(turn.id, at);
  }

  private endHostSpeech(at: number): void {
    this.hostSpeaking = false;
    const turn = this.hostTurn;
    const cleared = this.userSpeaking;
    if (turn?.speechAnnounced) {
      if (cleared) this.m.barge_ins += 1;
      this.cb.onHostSpeechStop?.(turn.id, cleared ? "cleared" : "stopped", at);
      // A later burst of the same turn is announced again.
      turn.speechAnnounced = false;
    }
  }

  // -------------------------------------------------------------------------
  // Events
  // -------------------------------------------------------------------------

  handleEvent(event: LiveServerEvent, now: number): void {
    switch (event.type) {
      case "session.started": {
        this.started = true;
        const session = event.session as { id?: string } | undefined;
        this.cb.onSessionStarted?.(typeof session?.id === "string" ? session.id : null);
        break;
      }
      case "session.closed": {
        this.closed = true;
        const usage = event.usage as { seconds?: number } | undefined;
        const seconds = typeof usage?.seconds === "number" ? usage.seconds : null;
        if (seconds !== null) this.m.voice_seconds = seconds;
        this.setBusy(false);
        this.cb.onSessionClosed?.({
          reason: typeof event.reason === "string" ? event.reason : null,
          seconds,
        });
        break;
      }
      case "session.usage.updated": {
        const usage = event.usage as { seconds?: number } | undefined;
        if (typeof usage?.seconds === "number") {
          this.m.voice_seconds = usage.seconds;
          this.cb.onUsage?.(usage.seconds);
        }
        const ctx = event.context_window as { usage_ratio?: number } | undefined;
        if (typeof ctx?.usage_ratio === "number") this.m.context_usage_ratio = ctx.usage_ratio;
        break;
      }
      case "session.output_transcript.delta":
        this.onHostText(event, now);
        break;
      case "session.input_transcript.delta":
        this.onUserText(event, now);
        break;
      case "session.delegation.created":
        this.onDelegationCreated(event, now);
        break;
      case "response.event":
        this.onResponseEvent(event, now);
        break;
      case "error": {
        const err = (event.error ?? {}) as { code?: string | null; message?: string; type?: string };
        const code = err.code ?? err.type ?? "error";
        const message = err.message ?? "live_error";
        this.m.warnings += 1;
        if (code === "responses_validation_failed") {
          this.m.director_failures += 1;
          if (!this.unavailableFired) {
            this.unavailableFired = true;
            this.cb.onDirectorUnavailable?.(message);
          }
        }
        this.cb.onWarning?.({ code: String(code), message });
        break;
      }
      default:
        break;
    }
  }

  private onHostText(event: LiveServerEvent, now: number): void {
    const delta = typeof event.delta === "string" ? event.delta : "";
    if (!delta) return;
    if (!this.hostTurn) this.hostTurn = this.newHostTurn(now);
    const turn = this.hostTurn;
    turn.lastTextAt = now;
    const s = typeof event.start_ms === "number" ? event.start_ms : null;
    const e = typeof event.end_ms === "number" ? event.end_ms : null;
    if (s !== null && (turn.startMs === null || s < turn.startMs)) turn.startMs = s;
    if (e !== null && (turn.endMs === null || e > turn.endMs)) turn.endMs = e;
    if (turn.overUser && turn.text.length === 0) {
      // Might be a listening sound ("mm-hm") while the student talks: hold the
      // text until it is clearly more than that.
      turn.held += delta;
      if (this.heldIsSubstantial(turn) || !this.userActive(now)) this.releaseHeld(turn);
      return;
    }
    turn.text += delta;
    this.cb.onHostDelta?.(delta, turn.id);
  }

  private heldIsSubstantial(turn: HostTurn): boolean {
    const t = turn.held.trim();
    return t.length > 16 || t.split(/\s+/).filter(Boolean).length > 3;
  }

  private releaseHeld(turn: HostTurn): void {
    if (!turn.held) return;
    const held = turn.held;
    turn.held = "";
    turn.overUser = false;
    turn.text += held;
    this.announceHostSpeech();
    this.cb.onHostDelta?.(held, turn.id);
  }

  private onUserText(event: LiveServerEvent, now: number): void {
    const delta = typeof event.delta === "string" ? event.delta : "";
    if (!delta) return;
    if (!this.userTurn) {
      this.userTurn = {
        text: "",
        // The speech began before its transcript arrived.
        startedAt:
          this.userSpeechStartedAt !== null &&
          (this.userSpeaking || (this.lastUserStopAt !== null && now - this.lastUserStopAt < 6000))
            ? this.userSpeechStartedAt
            : now,
        lastTextAt: null,
        startMs: null,
        endMs: null,
        // What the host said over this speech before its transcript arrived.
        hostOverlapMs: this.userSpeechOverlapMs,
      };
    }
    const turn = this.userTurn;
    turn.text += delta;
    turn.lastTextAt = now;
    const s = typeof event.start_ms === "number" ? event.start_ms : null;
    const e = typeof event.end_ms === "number" ? event.end_ms : null;
    if (s !== null && (turn.startMs === null || s < turn.startMs)) turn.startMs = s;
    if (e !== null && (turn.endMs === null || e > turn.endMs)) turn.endMs = e;
    this.cb.onUserDelta?.(delta);
  }

  // ---- Responses delegation ----

  private onDelegationCreated(event: LiveServerEvent, now: number): void {
    const d = (event.delegation ?? {}) as { id?: string; target?: string };
    const id = typeof d.id === "string" ? d.id : this.makeId();
    if (this.delegations.has(id)) return;
    this.delegations.set(id, {
      id,
      createdAt: now,
      pendingCalls: 0,
      callsInResponse: 0,
      measured: false,
      noteEmitted: false,
      stalledFired: false,
      done: false,
      textByItem: new Map(),
    });
    this.m.delegations += 1;
    this.setBusy(true);
  }

  private delegationFor(event: LiveServerEvent, now: number): Delegation {
    const id = typeof event.delegation_id === "string" ? event.delegation_id : "_unknown";
    let d = this.delegations.get(id);
    if (!d) {
      // Backend work the room started itself (a tool continuation, typed input).
      d = { id, createdAt: now, pendingCalls: 0, callsInResponse: 0, measured: false, noteEmitted: false, stalledFired: false, done: false, textByItem: new Map() };
      this.delegations.set(id, d);
    }
    return d;
  }

  private onResponseEvent(envelope: LiveServerEvent, now: number): void {
    const ev = envelope.event as (LiveServerEvent & { item?: Record<string, unknown>; response?: Record<string, unknown> }) | undefined;
    if (!ev || typeof ev.type !== "string") return;
    const d = this.delegationFor(envelope, now);
    switch (ev.type) {
      case "response.created":
        d.done = false;
        d.callsInResponse = 0;
        this.setBusy(true);
        break;
      case "response.output_text.delta": {
        const key = typeof ev.item_id === "string" ? ev.item_id : "_";
        const delta = typeof ev.delta === "string" ? ev.delta : "";
        if (delta) d.textByItem.set(key, (d.textByItem.get(key) ?? "") + delta);
        break;
      }
      case "response.output_text.done": {
        const key = typeof ev.item_id === "string" ? ev.item_id : "_";
        const text = typeof ev.text === "string" && ev.text ? ev.text : (d.textByItem.get(key) ?? "");
        d.textByItem.delete(key);
        this.emitNote(d, text, now);
        break;
      }
      case "response.output_item.done": {
        const item = ev.item ?? {};
        if (item.type === "function_call") {
          const name = typeof item.name === "string" ? item.name : "";
          const callId = typeof item.call_id === "string" ? item.call_id : "";
          if (!name || !callId) break;
          d.pendingCalls += 1;
          d.callsInResponse += 1;
          this.m.tool_calls += 1;
          this.cb.onToolCall?.({ name, callId, args: parseArgs(item.arguments), delegationId: d.id === "_unknown" ? null : d.id });
        } else if (item.type === "message" && !d.noteEmitted) {
          // The text normally arrived through output_text.done; this covers a
          // stream that only delivered the finished item.
          const parts = Array.isArray(item.content) ? (item.content as { type?: string; text?: string }[]) : [];
          const text = parts.map((p) => (typeof p.text === "string" ? p.text : "")).join("");
          this.emitNote(d, text, now);
        }
        break;
      }
      case "response.completed":
      case "response.incomplete":
      case "response.failed": {
        const response = (ev.response ?? {}) as { id?: string; usage?: Record<string, unknown> };
        this.countUsage(response);
        if (ev.type === "response.failed") this.m.director_failures += 1;
        if (d.callsInResponse > 0 && ev.type === "response.completed") {
          // This response ended in function calls: the room returns their
          // results and a second response follows.
          break;
        }
        d.done = true;
        if (!d.measured) {
          d.measured = true;
          pushCapped(this.m.delegation_ms, now - d.createdAt);
        }
        if (![...this.delegations.values()].some((x) => !x.done)) this.setBusy(false);
        break;
      }
      default:
        break;
    }
  }

  /** The room answered one of the backend's function calls. */
  noteToolResult(delegationId: string | null): void {
    const d = delegationId ? this.delegations.get(delegationId) : this.delegations.get("_unknown");
    if (d && d.pendingCalls > 0) d.pendingCalls -= 1;
  }

  private emitNote(d: Delegation, raw: string, now: number): void {
    const text = raw.trim();
    if (!text) return;
    d.noteEmitted = true;
    const parsed = parseDirectorNote(text);
    this.m.director_notes += 1;
    if (parsed.move === null) this.m.director_notes_untagged += 1;
    this.pendingNoteAt = now;
    this.cb.onDirectorNote?.({
      question: parsed.question,
      move: parsed.move,
      text: parsed.text,
      delegationId: d.id === "_unknown" ? null : d.id,
      latencyMs: Math.max(0, now - d.createdAt),
    });
  }

  private countUsage(response: { id?: string; usage?: Record<string, unknown> }): void {
    const id = typeof response.id === "string" ? response.id : null;
    const usage = response.usage;
    if (!usage || (id && this.countedResponses.has(id))) return;
    if (id) this.countedResponses.add(id);
    const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
    const inDetails = (usage.input_tokens_details ?? {}) as Record<string, unknown>;
    const outDetails = (usage.output_tokens_details ?? {}) as Record<string, unknown>;
    this.m.backend_responses += 1;
    this.m.backend_input_tokens += num(usage.input_tokens);
    this.m.backend_cached_tokens += num(inDetails.cached_tokens);
    this.m.backend_output_tokens += num(usage.output_tokens);
    this.m.backend_reasoning_tokens += num(outDetails.reasoning_tokens);
  }

  private setBusy(busy: boolean): void {
    if (this.busy === busy) return;
    this.busy = busy;
    this.cb.onDirectorBusy?.(busy);
  }

  // -------------------------------------------------------------------------
  // Clock
  // -------------------------------------------------------------------------

  tick(now: number): void {
    if (this.closed) return;
    this.maybeFinishHostTurn(now, false);
    this.maybeFinishUserTurn(now, false);
    for (const d of this.delegations.values()) {
      if (d.done || d.noteEmitted || d.stalledFired || d.pendingCalls > 0) continue;
      if (now - d.createdAt >= this.o.directorStallMs) {
        d.stalledFired = true;
        this.m.director_stalls += 1;
        this.cb.onDirectorStalled?.();
      }
    }
  }

  /** Finish both open turns now (the room is closing). */
  flush(now: number): void {
    this.maybeFinishHostTurn(now, true);
    this.maybeFinishUserTurn(now, true);
  }

  private newHostTurn(at: number): HostTurn {
    return {
      id: this.makeId(),
      text: "",
      held: "",
      startedAt: at,
      lastTextAt: null,
      startMs: null,
      endMs: null,
      overUser: this.userActive(at),
      speechAnnounced: false,
    };
  }

  private maybeFinishHostTurn(now: number, force: boolean): void {
    const turn = this.hostTurn;
    if (!turn) return;
    if (!force) {
      if (this.hostSpeaking) return;
      const quietFor = this.hostBelowSince === null ? Number.POSITIVE_INFINITY : now - this.hostBelowSince;
      const textQuietFor = turn.lastTextAt === null ? Number.POSITIVE_INFINITY : now - turn.lastTextAt;
      const hasText = turn.text.length > 0 || turn.held.length > 0;
      if (!hasText) {
        // Audio without words yet: the transcript may still be on its way.
        if (now - turn.startedAt < this.o.emptyTurnGiveUpMs) return;
      } else if (quietFor < this.o.hostTurnQuietMs || textQuietFor < this.o.hostTurnTextQuietMs) {
        return;
      }
    }
    this.hostTurn = null;
    if (turn.held && !turn.text) {
      // A listening sound over the student's speech: not a turn.
      this.m.backchannels += 1;
      return;
    }
    const text = (turn.text + turn.held).trim();
    if (!text) return;
    this.m.host_turns += 1;
    this.recentHost.push({ at: now, text });
    if (this.recentHost.length > 6) this.recentHost.shift();
    this.cb.onHostTurnDone?.(text, turn.id, {
      startedAt: turn.startedAt,
      endedAt: now,
      startMs: turn.startMs,
      endMs: turn.endMs,
    });
  }

  private maybeFinishUserTurn(now: number, force: boolean): void {
    const turn = this.userTurn;
    if (!turn) return;
    if (!force) {
      if (this.userSpeaking) return;
      const quietFor = this.userBelowSince === null ? Number.POSITIVE_INFINITY : now - this.userBelowSince;
      const textQuietFor = turn.lastTextAt === null ? Number.POSITIVE_INFINITY : now - turn.lastTextAt;
      if (quietFor < this.o.userTurnQuietMs || textQuietFor < this.o.userTurnTextQuietMs) return;
    }
    this.userTurn = null;
    const text = turn.text.trim();
    if (!text) return;
    // How long the student actually spoke in this turn.
    const spokeUntil = this.userSpeaking ? now : (this.lastUserStopAt ?? turn.lastTextAt ?? now);
    const duration = Math.max(300, spokeUntil - turn.startedAt);
    const overlappedHost = turn.hostOverlapMs >= 400;
    // Echo: the "student" text is what the host was saying at that moment
    // (speakers leaking into the microphone). Never store it as an answer.
    if (turn.hostOverlapMs / duration >= 0.4) {
      const hostText = [...this.recentHost.filter((h) => now - h.at < 20_000).map((h) => h.text), this.hostTurn?.text ?? ""].join(" ");
      if (words(text).length >= 3 && wordOverlap(text, hostText) >= 0.7) {
        this.m.echoes_dropped += 1;
        return;
      }
    }
    this.m.user_turns += 1;
    this.cb.onUserTurnDone?.(text, {
      startedAt: turn.startedAt,
      endedAt: now,
      startMs: turn.startMs,
      endMs: turn.endMs,
      overlappedHost,
    });
  }
}
