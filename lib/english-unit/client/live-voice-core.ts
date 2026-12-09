/**
 * Aria's live voice in the English Unit's room, the part that is pure
 * logic: no browser, no network, so a test drives it with numbers and
 * events (tests/english-unit/live-voice-core.test.ts).
 *
 * GPT-Live is full duplex: it reports no turns and no "she stopped
 * speaking". So what the room shows and measures comes from the audio that
 * really plays and is really captured:
 *  - `SpeechEdge` turns a level into speech that starts and ends, with a
 *    hold on each side so that a word's dips do not end it;
 *  - `VoiceTimings` turns those edges into the timings the server stores
 *    (`student.voice_metric`), bounded as it bounds them;
 *  - `BackendWork` follows the model behind the voice, from a handover to
 *    its last response, so Aria shows work only while there is work;
 *  - `Captions` groups her words into what she is saying now.
 * It also reads the data channel's events (`readLiveEvent`), writes the
 * notes the room sends her (`voice/notes.ts`), and the result of what the
 * model behind her asked the screen for: a help (`toolOutput`) or a set the
 * student chose by voice (`choiceOutput`), from what the screen did.
 *
 * A step's note carries the set on the screen in its exact words and says
 * who presents it (`StepPresenter`): Aria herself, when her live voice is in
 * the room; the screen, when it has just read it aloud; or nobody now.
 *
 * Nothing here infers anything about the student: a level is a level.
 * Adapted from the main product's interview room (`lib/realtime/live-core.ts`),
 * which the unit neither imports nor changes.
 */
import type { SetPromptView } from "../../../supabase/functions/_shared/english-unit/api/types.ts";
import type { HelpAction, QuestionSupport } from "../../../supabase/functions/_shared/english-unit/tables.ts";
import type { ResponseKey } from "../../../supabase/functions/_shared/english-unit/types.ts";
import { voiceNote, voiceNoteFits } from "../../../supabase/functions/_shared/english-unit/voice/notes.ts";
import { SET_CHOICES, VOICE_TOOLS, type SetChoice } from "../../../supabase/functions/_shared/english-unit/voice/tools.ts";

export type { SetChoice };

export const LIVE_TUNING = {
  tickMs: 33,
  /** Aria's voice, as it plays: quiet thresholds, a short hold. */
  host: { on: 0.02, off: 0.012, attackMs: 60, releaseMs: 700 },
  /** The student's microphone: a learner pauses inside a sentence, so the hold is long. */
  user: { on: 0.05, off: 0.035, attackMs: 140, releaseMs: 1100 },
  /** Aria starting later than this after the student stopped is not a reply to her. */
  replyWindowMs: 10_000,
  /** Reply timings per connection: plenty for P50/P95, far under the server's bound per session. */
  maxReplySamples: 60,
  /** The server's bound on a timing (`VOICE_METRIC_RULES.maxMs`). */
  maxMetricMs: 120_000,
  /** A handover with no answer for this long is over, whatever the events say. */
  backendStallMs: 25_000,
  /** A pause in her words this long, after her voice stopped, starts a new caption. */
  captionGapMs: 800,
  captionMaxChars: 320,
  /** The text of a help's result sent back to the backend. */
  toolOutputMaxChars: 2400,
} as const;

/* ------------------------------ speech from a level ------------------------------ */

export interface EdgeTuning {
  on: number;
  off: number;
  attackMs: number;
  releaseMs: number;
}

export type Edge = "start" | "end" | null;

/**
 * Speech from a level, with hysteresis: it starts once the level stays at or
 * above `on` for `attackMs`, and ends once it stays below `off` for
 * `releaseMs`. `startedAt` and `endedAt` are where the level crossed, not
 * where a hold ran out, so a timing is measured from the real sound.
 */
export class SpeechEdge {
  active = false;
  startedAt: number | null = null;
  endedAt: number | null = null;
  private readonly tuning: EdgeTuning;
  private aboveSince: number | null = null;
  private belowSince: number | null = null;

  constructor(tuning: EdgeTuning) {
    this.tuning = tuning;
  }

  step(level: number, now: number): Edge {
    const { on, off, attackMs, releaseMs } = this.tuning;
    if (!this.active) {
      if (level < on) {
        this.aboveSince = null;
        return null;
      }
      this.aboveSince ??= now;
      if (now - this.aboveSince < attackMs) return null;
      this.active = true;
      this.startedAt = this.aboveSince;
      this.aboveSince = null;
      this.belowSince = null;
      return "start";
    }
    if (level >= off) {
      this.belowSince = null;
      return null;
    }
    this.belowSince ??= now;
    if (now - this.belowSince < releaseMs) return null;
    this.active = false;
    this.endedAt = this.belowSince;
    this.belowSince = null;
    return "end";
  }

  reset(): void {
    this.active = false;
    this.aboveSince = null;
    this.belowSince = null;
  }
}

/* ------------------------------ the data channel ------------------------------ */

export type LiveEvent =
  | { kind: "caption"; delta: string }
  | { kind: "handover" }
  | { kind: "backend_started" }
  | { kind: "backend_finished"; failed: boolean }
  | ({ kind: "tool_call" } & ToolCall)
  | { kind: "error"; code: string }
  | { kind: "other" };

/**
 * A call of the model behind the voice, as the room answers it: `action` is
 * set only for a `use_help` the session offers, `choice` only for a
 * well-formed `choose_set`. Anything else leaves both null.
 */
export interface ToolCall {
  callId: string;
  name: string;
  action: HelpAction | null;
  choice: SetChoice | null;
}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

/** A call's arguments as an object: the provider sends them as JSON text. */
function argumentsOf(args: unknown): Record<string, unknown> | null {
  if (typeof args !== "string") return record(args);
  try {
    return record(JSON.parse(args));
  } catch {
    return null;
  }
}

/** The action of a `use_help` call, when it is one the session offers; anything else is null. */
function helpAction(args: unknown, help: readonly HelpAction[]): HelpAction | null {
  const action = argumentsOf(args)?.action;
  return typeof action === "string" && (help as readonly string[]).includes(action) ? (action as HelpAction) : null;
}

/** The choice of a `choose_set` call, when it is one of the tool's own; anything else is null. */
function setChoice(args: unknown): SetChoice | null {
  const choice = argumentsOf(args)?.choice;
  return typeof choice === "string" && (SET_CHOICES as readonly string[]).includes(choice) ? (choice as SetChoice) : null;
}

/** One event of the data channel, as the room needs it. Anything it does not know is "other". */
export function readLiveEvent(raw: unknown, help: readonly HelpAction[]): LiveEvent {
  const event = record(raw);
  if (!event || typeof event.type !== "string") return { kind: "other" };
  switch (event.type) {
    case "session.output_transcript.delta":
      return typeof event.delta === "string" && event.delta !== "" ? { kind: "caption", delta: event.delta } : { kind: "other" };
    case "session.delegation.created":
      return { kind: "handover" };
    case "error": {
      const error = record(event.error);
      const code = typeof error?.code === "string" ? error.code : typeof error?.type === "string" ? error.type : "error";
      return { kind: "error", code: code.slice(0, 60) };
    }
    case "response.event": {
      const inner = record(event.event);
      const type = typeof inner?.type === "string" ? inner.type : "";
      if (type === "response.created") return { kind: "backend_started" };
      if (type === "response.completed") return { kind: "backend_finished", failed: false };
      if (type === "response.failed" || type === "response.incomplete") return { kind: "backend_finished", failed: true };
      if (type === "response.output_item.done") {
        const item = record(inner?.item);
        if (item?.type !== "function_call") return { kind: "other" };
        const name = typeof item.name === "string" ? item.name : "";
        const callId = typeof item.call_id === "string" ? item.call_id : "";
        if (name === "" || callId === "") return { kind: "other" };
        return {
          kind: "tool_call",
          callId,
          name,
          action: name === VOICE_TOOLS.help ? helpAction(item.arguments, help) : null,
          choice: name === VOICE_TOOLS.choose ? setChoice(item.arguments) : null,
        };
      }
      return { kind: "other" };
    }
    default:
      return { kind: "other" };
  }
}

/* ------------------------------ the model behind the voice ------------------------------ */

/**
 * Whether the backend is working: from a handover until its last response
 * is done. A response that ended in tool calls is not the last: the room
 * returns their results and another response follows.
 */
export class BackendWork {
  busy = false;
  private since: number | null = null;
  private calls = 0;

  /** Returns whether `busy` changed. */
  handle(event: LiveEvent, now: number): boolean {
    const before = this.busy;
    switch (event.kind) {
      case "handover":
      case "backend_started":
        if (!this.busy) this.since = now;
        this.busy = true;
        if (event.kind === "backend_started") this.calls = 0;
        break;
      case "tool_call":
        this.calls += 1;
        break;
      case "backend_finished":
        if (!event.failed && this.calls > 0) break;
        this.busy = false;
        this.since = null;
        this.calls = 0;
        break;
      default:
        break;
    }
    return before !== this.busy;
  }

  /** A handover that never finished is over after a while: Aria never shows work that is not happening. */
  expire(now: number): boolean {
    if (!this.busy || this.since === null || now - this.since < LIVE_TUNING.backendStallMs) return false;
    this.busy = false;
    this.since = null;
    this.calls = 0;
    return true;
  }
}

/* ------------------------------ timings ------------------------------ */

export type VoiceMetricName = "connect_ms" | "first_audio_ms" | "response_start_ms" | "reconnects";

export interface VoiceMetric {
  metric: VoiceMetricName;
  value: number;
}

function bounded(metric: VoiceMetricName, ms: number): VoiceMetric | null {
  if (!Number.isFinite(ms) || ms < 0 || ms > LIVE_TUNING.maxMetricMs) return null;
  return { metric, value: Math.round(ms) };
}

/**
 * The timings of one live voice in the room (docs/english-unit/VOICE-PERFORMANCE.md):
 *  - connect_ms: from asking the server for a grant to a usable connection;
 *  - first_audio_ms: from that connection to the first sound of Aria;
 *  - response_start_ms: from the moment the student's voice fell silent to
 *    Aria's first sound after it, when she starts within the reply window.
 *    Live reports no end of a turn, so the student's silence is where the
 *    microphone's level fell, and a pause she resumes from is not counted;
 *  - reconnects: how many times the connection was opened again.
 * No audio and no words are involved.
 */
export class VoiceTimings {
  reconnects = 0;
  private asked: number | null = null;
  private connectedAt: number | null = null;
  private firstAudio = false;
  private waitingSince: number | null = null;
  private replies = 0;

  asking(now: number): void {
    this.asked = now;
    this.connectedAt = null;
    this.firstAudio = false;
    this.waitingSince = null;
    this.replies = 0;
  }

  connected(now: number): VoiceMetric | null {
    if (this.asked === null) return null;
    this.connectedAt = now;
    const metric = bounded("connect_ms", now - this.asked);
    this.asked = null;
    return metric;
  }

  /** The student stopped speaking, at `at` (where her level fell). */
  studentStopped(at: number): void {
    this.waitingSince = at;
  }

  /** She spoke again before Aria did: her turn goes on. */
  studentStarted(): void {
    this.waitingSince = null;
  }

  /** Nothing to time: the screen read aloud, or she recorded an answer, which Aria does not answer at once. */
  noReplyExpected(): void {
    this.waitingSince = null;
  }

  /** Aria's voice started, at `at`. */
  ariaStarted(at: number): VoiceMetric[] {
    const out: VoiceMetric[] = [];
    if (!this.firstAudio && this.connectedAt !== null) {
      this.firstAudio = true;
      const first = bounded("first_audio_ms", at - this.connectedAt);
      if (first) out.push(first);
    }
    if (this.waitingSince !== null) {
      const gap = at - this.waitingSince;
      this.waitingSince = null;
      if (gap <= LIVE_TUNING.replyWindowMs && this.replies < LIVE_TUNING.maxReplySamples) {
        const reply = bounded("response_start_ms", gap);
        if (reply) {
          this.replies += 1;
          out.push(reply);
        }
      }
    }
    return out;
  }

  /** At the end: how many times the connection was opened again, when it was. */
  closing(): VoiceMetric | null {
    return this.reconnects > 0 ? { metric: "reconnects", value: Math.min(this.reconnects, 100) } : null;
  }
}

/* ------------------------------ captions ------------------------------ */

/** A sound the voice model writes into its transcript, as "[sigh]" or "[chuckle]", in lower case: heard, and no word of hers (seen against the provider, 2026-12-09). */
const SOUND = /\[[a-z][a-z' -]{0,30}\]/g;
/** The start of one that has not closed yet (it can come over two deltas): held back until it does. */
const SOUND_OPEN = /\[[a-z' -]{0,30}$/;

/** Her words without the sounds between them. */
function wordsOf(raw: string): string {
  return raw
    .replace(SOUND, " ")
    .replace(SOUND_OPEN, "")
    .replace(/\s+/g, " ")
    .replace(/ ([?!.,;:])/g, "$1")
    .trim();
}

/**
 * Aria's words as she says them: `text` is what she is saying now (or said
 * last), `said` her last finished utterance. A caption is of what can be
 * heard: while the room keeps her sound off (the screen reads, a clip
 * plays, an answer is recorded) `heard` is false and her words are not
 * taken, so nothing she was not heard saying is shown or announced as said.
 */
export class Captions {
  text = "";
  said: string | null = null;
  heard = true;
  /** Her words as the provider wrote them, sounds included; `text` is what of them is shown. */
  private raw = "";
  private lastAt = 0;
  private ended = false;

  delta(delta: string, now: number): void {
    if (!this.heard) return;
    if (this.ended && now - this.lastAt >= LIVE_TUNING.captionGapMs) this.raw = "";
    this.ended = false;
    this.lastAt = now;
    const joined = (this.raw + delta).replace(/\s+/g, " ").trimStart();
    if (joined.length <= LIVE_TUNING.captionMaxChars) {
      this.raw = joined;
    } else {
      // A long turn keeps its latest words, from a word's start (a cut that falls on a space keeps the whole word after it).
      const tail = joined.slice(joined.length - LIVE_TUNING.captionMaxChars);
      const space = tail.indexOf(" ");
      this.raw = space >= 0 ? tail.slice(space + 1) : tail;
    }
    this.text = wordsOf(this.raw);
  }

  /** Her voice stopped: what she said is finished, for the screen reader's polite region. */
  end(now: number): void {
    this.ended = true;
    this.lastAt = Math.max(this.lastAt, now - LIVE_TUNING.captionGapMs);
    const text = this.text.trim();
    if (text !== "") this.said = text;
  }
}

/* ------------------------------ what the room tells Aria ------------------------------ */

function supportText(support: Partial<QuestionSupport> | null): string {
  if (!support) return "";
  const parts: string[] = [];
  if (support.simpler) parts.push(`Simpler wording: 1. ${support.simpler[0]} 2. ${support.simpler[1]}`);
  if (support.ideas && support.ideas.length > 0) parts.push(`Ideas: ${support.ideas.join("; ")}`);
  if (support.language && support.language.length > 0) parts.push(`Useful language: ${support.language.join("; ")}`);
  return parts.join(". ");
}

/**
 * Who presents the step on the screen. "aria": her live voice is in the
 * room and nothing was read aloud, so she presents it herself. "screen":
 * the screen has just read it aloud, word for word. "written": nobody now;
 * it is written on the screen (the student came back to an answer she has
 * already recorded, started answering at once, or the device cannot read).
 */
export type StepPresenter = "aria" | "screen" | "written";

/** A set as a step's note gives it: the words the screen shows. */
export type NoteSet = Pick<SetPromptView, "intro" | "questions" | "topic" | "sensitive">;

/** The step on the screen, as its note tells it. A clip is "unwatched" until the student has seen it to the end. */
export type NoteStep =
  | { kind: "choose"; response: ResponseKey; options: readonly NoteSet[] }
  | { kind: "answer"; response: ResponseKey; attempt: number; set: NoteSet; files: number; clip: "none" | "unwatched" | "watched" };

/** The last words of a step's note: who presents it. The instructions quote them (`notes` in voice/instructions.ts). */
const PRESENTED: Record<StepPresenter, string> = {
  aria: "Nothing was read aloud: yours to present.",
  screen: "The screen has read it aloud.",
  written: "It is written on the screen.",
};
const PRESENTED_BEFORE = "You were on this step before the connection dropped: do not present it again.";

function noteSet(set: NoteSet, withQuestions: boolean): string {
  const topic = set.topic && set.topic.en.trim() !== "" ? `Topic: ${set.topic.en.trim()}. ` : "";
  const questions = withQuestions ? ` Question 1: ${set.questions[0]} Question 2: ${set.questions[1]}` : "";
  return `${topic}Lead-in: ${set.intro}${questions}${set.sensitive ? " (A personal topic.)" : ""}`;
}

/**
 * The step on the screen, once it has settled: what it shows, in its exact
 * words, and who presents it. `again` is the note for a connection opened
 * after Aria was already told of this step: she picks up, and does not
 * present it a second time.
 *
 * The note's end says who presents, so it is never cut: two sets that would
 * not fit with their questions are given by their lead-ins (enough to offer
 * a choice; the chosen set's questions come with the next step's note, and
 * by the content rules one set always fits). Wording too long for any of
 * that is left to the screen, and the note says so.
 */
export function stepNote(step: NoteStep, presenter: StepPresenter, again = false): string {
  const tail = again ? PRESENTED_BEFORE : PRESENTED[presenter];
  if (step.kind === "choose") {
    const head = `set ${step.response}: the student chooses one of ${step.options.length} sets on the screen.`;
    const options = (withQuestions: boolean) => step.options.map((option, index) => `Option ${index + 1}. ${noteSet(option, withQuestions)}`).join(" ");
    return wholeNote([`${head} ${options(true)} ${tail}`, `${head} ${options(false)} The questions of each are on the screen. ${tail}`, `${head} Their wording is on the screen. ${tail}`]);
  }
  const attempt = step.attempt > 1 ? `, attempt ${step.attempt}: another attempt at the same set` : "";
  const clip =
    step.clip === "unwatched" ? " There is a video on the screen, and the student has not watched it yet." : step.clip === "watched" ? " The video is on the screen, and the student has watched it." : "";
  const files = step.files > 0 ? ` Recordings of this answer saved so far: ${step.files}.` : "";
  const head = `set ${step.response} is on the screen${attempt}.`;
  return wholeNote([`${head} ${noteSet(step.set, true)}${clip}${files} ${tail}`, `${head} Its wording is on the screen.${clip}${files} ${tail}`]);
}

/** The first wording of a step's note that goes out whole (the last one always does: it holds no content). */
function wholeNote(details: readonly string[]): string {
  return voiceNote("step", details.find((detail) => voiceNoteFits("step", detail)) ?? details[details.length - 1]);
}

export function answerStartedNote(response: ResponseKey): string {
  return voiceNote("answer_started", `the student is recording an answer to set ${response}.`);
}

export function answerSubmittedNote(response: ResponseKey): string {
  return voiceNote("answer_submitted", `the answer to set ${response} was submitted.`);
}

/** Help she asked the screen for herself (a button), with what the screen shows now. */
export function helpUsedNote(action: HelpAction, support: Partial<QuestionSupport> | null): string {
  if (action === "repeat_question") return voiceNote("help_used", "repeat_question: the screen has just read the questions aloud again, word for word.");
  if (action === "retry") return voiceNote("help_used", "retry: the student chose to answer again.");
  const shown = supportText(support);
  return voiceNote("help_used", `${action}: ${shown === "" ? "the screen shows nothing more." : `the screen shows: ${shown}`}`);
}

/** The screen began to read aloud (she asked to hear a set again): Aria's sound is off until it ends, and she knows why the student says nothing. */
export function readingStartedNote(): string {
  return voiceNote("reading_started", "the screen is reading aloud to the student.");
}

/** The clip began to play: her sound is off until it ends, and she knows why the student says nothing. */
export function clipStartedNote(): string {
  return voiceNote("clip_started", "the student is watching the video.");
}

export function clipEndedNote(): string {
  return voiceNote("clip_ended", "");
}

export function sessionEndingNote(): string {
  return voiceNote("session_ending", "");
}

/* ------------------------------ a help the backend asked for ------------------------------ */

/** What the screen did with a `use_help` call. */
export type HelpOutcome =
  | { kind: "read_again"; read: boolean }
  | { kind: "shown"; support: Partial<QuestionSupport> | null; already: boolean }
  | { kind: "confirm_retry" }
  | { kind: "nothing_to_retry" }
  | { kind: "recording" }
  | { kind: "no_answer" }
  | { kind: "failed" };

/** The result of the call, for the backend: what the screen did and shows now, in plain words, never more. */
export function toolOutput(action: HelpAction | null, outcome: HelpOutcome): string {
  let text: string;
  if (action === null) {
    text = "That help is not offered in this session.";
  } else {
    switch (outcome.kind) {
      case "read_again":
        text = outcome.read ? "The screen read the lead-in and the two questions again, word for word." : "The screen could not read the questions aloud; they are written on the screen.";
        break;
      case "shown": {
        const shown = supportText(outcome.support);
        text = `${outcome.already ? "This was already on the screen. " : ""}${shown === "" ? "The screen shows nothing more for this answer." : `The screen now shows: ${shown}.`}`;
        break;
      }
      case "confirm_retry":
        text = "The screen asks the student whether to delete what they recorded and answer again. The student decides there; nothing is deleted until they confirm.";
        break;
      case "nothing_to_retry":
        text = "Nothing is recorded for this answer yet, so there is nothing to do again: the student can simply answer.";
        break;
      case "recording":
        text = "The student is recording an answer now. Help waits until they stop.";
        break;
      case "no_answer":
        text = "No answer is open on the screen now: help is for an answer, once a set is chosen.";
        break;
      case "failed":
        text = "The help could not be given just now.";
        break;
    }
  }
  return text.length <= LIVE_TUNING.toolOutputMaxChars ? text : `${text.slice(0, LIVE_TUNING.toolOutputMaxChars - 3)}...`;
}

/* ------------------------------ a set chosen by voice ------------------------------ */

/** What the screen did with a `choose_set` call. */
export type ChoiceOutcome =
  /** The set's own button was run: the chosen set is on the screen. */
  | { kind: "chosen"; option: number }
  /** "Show two other sets" was run: two other sets are on the screen. */
  | { kind: "swapped" }
  /** No choice is open: a set is already chosen, or the session is elsewhere. */
  | { kind: "not_choosing" }
  | { kind: "no_such_option" }
  /** Another change is on its way to the server (the student pressed something at the same moment). */
  | { kind: "busy" }
  | { kind: "failed" };

/**
 * The result of the call, for the backend: what the screen did, in plain
 * words. It holds nothing of the sets: the step's note gives Aria what the
 * screen shows next.
 */
export function choiceOutput(choice: SetChoice | null, outcome: ChoiceOutcome): string {
  if (choice === null) return "That is not a choice the screen offers: it is the first set, the second set, or other sets.";
  switch (outcome.kind) {
    case "chosen":
      return `The screen chose set ${outcome.option} for the student. A note from the app now gives Aria the set to present.`;
    case "swapped":
      return "The screen now shows two other sets. A note from the app now gives them to Aria.";
    case "not_choosing":
      return "No choice is open on the screen now: a set is already chosen.";
    case "no_such_option":
      return "The screen does not show that option.";
    case "busy":
      return "The screen is busy with something the student pressed. The choice was not made: the student can press a set on the screen.";
    case "failed":
      return "The choice could not be made just now. The student can press a set on the screen.";
  }
}

/* ------------------------------ what the room may send ------------------------------ */

/** Why a live voice is off, as the room words it: a grant's reason, or a failure of the connection. */
export type LiveVoiceProblem =
  | "no_ai_consent"
  | "notice_not_read"
  | "not_configured"
  | "too_many_grants"
  | "voice_unavailable"
  | "connection_failed"
  | "not_supported";

const GRANT_REASONS: readonly string[] = ["no_ai_consent", "notice_not_read", "not_configured", "too_many_grants", "voice_unavailable"];

/** A grant's refusal as a problem the room knows; an exam never gets here (the room asks only where the view offers a voice). */
export function problemOf(reason: string | null): LiveVoiceProblem {
  return reason !== null && GRANT_REASONS.includes(reason) ? (reason as LiveVoiceProblem) : "voice_unavailable";
}
