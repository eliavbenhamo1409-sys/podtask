/**
 * Which of a step's lines a natural voice reads, and how long one of its
 * clips is waited for. Pure: the room turns the answer into the reader's
 * source (`reading-voice.ts`), and `student.read_aloud` decides again on
 * the server for every line.
 *
 *   learning, practice  the step's lines, where the server offers a natural
 *                       voice (AI consent, the notice, a provider): each is
 *                       synthesised when asked for.
 *   a simulation        only when every line it reads was recorded in
 *                       advance (`recorded_reading`): the recordings are
 *                       played, and no provider is called. Before it begins,
 *                       the equipment check plays the first line of the
 *                       instructions, so what is checked is what will read.
 *
 * Everywhere else there is no plan, and the device's own voice reads.
 */
import type { SessionView } from "../../../supabase/functions/_shared/english-unit/api/types.ts";

export interface ReadingPlan {
  /** The step's own lines, from its first: a clip is asked for by a line's place among them. */
  lines: string[];
  timeoutMs: number;
}

/**
 * Product decisions (ours). A recorded line only has to arrive from our own
 * server, and a simulation's clock is running while it does: it is waited
 * for half as long as a line that is synthesised on request.
 */
export const CLIP_WAIT_MS = { natural: 8000, recorded: 4000 } as const;

export function readingPlan(view: Pick<SessionView, "mode" | "voice" | "recorded_reading" | "step">): ReadingPlan | null {
  const step = view.step;
  if (step.kind === "finished" || step.say.length === 0) return null;
  if (view.mode === "exam") {
    if (view.recorded_reading !== true) return null;
    // Before a simulation begins only the first line of its instructions is spoken (the equipment check); the rest she reads.
    return { lines: step.kind === "ready" ? step.say.slice(0, 1) : [...step.say], timeoutMs: CLIP_WAIT_MS.recorded };
  }
  // Outside a simulation nothing is read before the session begins.
  if (!view.voice.available || step.kind === "ready") return null;
  return { lines: [...step.say], timeoutMs: CLIP_WAIT_MS.natural };
}

/**
 * The line the equipment check plays: in a simulation with a recorded voice,
 * the first line of its instructions, in that voice. Null: the device's own
 * sample.
 */
export function recordedSample(view: Pick<SessionView, "mode" | "voice" | "recorded_reading" | "step">): string | null {
  const plan = view.step.kind === "ready" && view.mode === "exam" ? readingPlan(view) : null;
  return plan ? plan.lines[0] : null;
}
