/**
 * What the room hands to its steps: the session as the server sees it, the
 * two devices, Aria's live voice, and the few ways a step may change anything. A step never
 * talks to the server around these, so one place decides what an error
 * means and that only one change runs at a time.
 */
import type { ReactNode } from "react";
import type { SpeakOutcome } from "@/lib/english-unit/client/speech";
import type { EuActionName, EuInput, EuOutput, SessionStep, SessionView } from "@/lib/english-unit/types";
import type { Mic, Voice } from "./use-devices";
import type { LiveRoom } from "./use-live-voice";

export type ReadyStepView = Extract<SessionStep, { kind: "ready" }>;
export type ChooseStepView = Extract<SessionStep, { kind: "choose" }>;
export type AnswerStepView = Extract<SessionStep, { kind: "answer" }>;
export type FinishedStepView = Extract<SessionStep, { kind: "finished" }>;

/** The one change that is on its way to the server, if any. */
export type Busy = "begin" | "choose" | "swap" | "submit" | "discard" | "help" | "retry" | "finish" | "clip";

/** What the microphone is doing, as the answer step reports it. */
export type Activity = "idle" | "listening" | "processing";

/**
 * Whether the device read the lines aloud. "blocked": the browser waits for
 * a touch first. "unavailable": this device cannot read English aloud, and
 * the lines are shown in writing.
 */
export type VoiceState = "unknown" | "ok" | "blocked" | "unavailable";

/** A problem shown above the step: a key of `euSession.problem`, and what "try again" does, when something can be tried again. */
export interface RoomProblem {
  key: string;
  retry?: () => void;
}

export interface RoomTools {
  view: SessionView;
  busy: Busy | null;
  online: boolean;
  mic: Mic;
  voice: Voice;
  voiceState: VoiceState;
  /** Aria's live voice, where the session offers it: notes, hushes, help through the voice. */
  live: LiveRoom;
  /** Seconds left on the exam clock, counted down on this device from the server's figure. Null when the session has no clock. */
  remaining: number | null;
  /**
   * One change at a time, with its errors handled. A session the server answers with is put on screen. Resolves null when it failed or another change is running.
   * `told` runs once the server has answered and before the new view is on screen: what follows the `await` runs after the new step's effects, which is too late for anything the new step must already know.
   */
  act<N extends EuActionName>(key: Busy, action: N, input: EuInput<N>, told?: (output: EuOutput<N>) => void): Promise<EuOutput<N> | null>;
  /** A call that runs next to others (a recording's upload target, its commit). The caller passes errors to `fail`. */
  call<N extends EuActionName>(action: N, input: EuInput<N>, options?: { signal?: AbortSignal }): Promise<EuOutput<N>>;
  /** Shows what went wrong. `retry` is offered when the same thing can be tried again. */
  fail(error: unknown, retry?: () => void): void;
  report(problem: RoomProblem | null): void;
  /** Changes how many files the current answer has, after a recording was saved or deleted. */
  setFiles(files: number): void;
  /** Reads lines aloud, as written. The Part C clip pauses first. */
  say(lines: readonly string[]): Promise<SpeakOutcome>;
  /** Pauses the Part C clip, if one is on screen: before the microphone opens. */
  pauseClip(): void;
  /** Part C: the clip on screen was watched to its end on this visit (Aria is told, so she asks about it only after it was seen). */
  clipWatched: boolean;
  setActivity(activity: Activity): void;
  openFinish(): void;
  /** Opens the notice; `then` runs once the student has confirmed it. */
  openNotice(then?: () => void): void;
  /** The answer the student submitted last on this visit, so that she can try it again. */
  lastSubmitted: string | null;
  submitted(responseId: string): void;
}

/**
 * The bottom bar, the same for every step: "finish" at its start (the room
 * adds it), the step's main control in the centre, a second action at its
 * end, and one line of hint under them.
 */
export type BarRender = (parts: { centre?: ReactNode; end?: ReactNode; hint?: ReactNode; locked?: boolean }) => ReactNode;

/** `m:ss`, for a recording's length and the exam clock. */
export function clockText(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

/** Whether an action answered with the session itself. */
export function isSessionView(value: unknown): value is SessionView {
  return value !== null && typeof value === "object" && "step" in value && "progress" in value && "clock" in value;
}

/** Identifies the step on screen: a new value means a new step (read it, move focus to it). */
export function stepKey(step: SessionStep): string {
  switch (step.kind) {
    case "answer":
      return `answer:${step.response_id}:${step.attempt}`;
    case "choose":
      return `choose:${step.response}:${step.options.map((option) => option.set_id).join(",")}`;
    default:
      return step.kind;
  }
}
