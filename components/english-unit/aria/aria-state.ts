/**
 * Aria's state in the room, from what is really happening and nothing else.
 * Pure, so a test can walk every combination
 * (tests/english-unit/aria-state.test.ts).
 *
 *   completed     the session is over
 *   reconnecting  the browser says it is offline
 *   speaking      the reading voice is between its engine's "start" and
 *                 "end" events (lib/english-unit/client/speech.ts), or
 *                 Aria's live voice is audibly playing
 *   listening     the microphone is recording, or the live voice hears the
 *                 student speak
 *   processing    an answer is being saved, a request is running, or the
 *                 model behind the live voice is working on a reply
 *   idle          nothing is happening
 *
 * The live voice's states come from its real audio and events
 * (lib/english-unit/client/live-voice.ts): a level above a threshold, never
 * a guess about the student.
 *
 * Nothing about an answer is an input, so in a simulation the mind shows
 * only these technical states and never how an answer went.
 */
export type AriaState = "idle" | "listening" | "processing" | "speaking" | "reconnecting" | "completed";

export interface AriaInputs {
  /** The session has ended. */
  finished: boolean;
  /** The browser says it is connected. */
  online: boolean;
  /** The reading voice is speaking. */
  speaking: boolean;
  /** What the answer step reports: recording, or saving what was recorded. */
  activity: "idle" | "listening" | "processing";
  /** A request to the server is running. */
  busy: boolean;
  /** Aria's live voice, when one is open: her voice plays, she hears the student, the model behind her works. */
  live?: { speaking: boolean; listening: boolean; working: boolean } | null;
}

export function ariaStateOf({ finished, online, speaking, activity, busy, live = null }: AriaInputs): AriaState {
  if (finished) return "completed";
  if (!online) return "reconnecting";
  if (speaking || live?.speaking) return "speaking";
  if (activity === "listening" || live?.listening) return "listening";
  if (activity === "processing" || busy || live?.working) return "processing";
  return "idle";
}

/**
 * What the neural mind draws for each state. Only real speech moves it as
 * speech and only real work as thinking: a dropped connection and the end
 * of the session are still (the room says which in words, the end also with
 * the yellow check).
 */
export const MIND_OF: Readonly<Record<AriaState, "idle" | "listening" | "thinking" | "speaking">> = {
  idle: "idle",
  listening: "listening",
  processing: "thinking",
  speaking: "speaking",
  reconnecting: "idle",
  completed: "idle",
};
