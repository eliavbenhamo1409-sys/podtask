/**
 * The question the forest room keeps in large type while the conversation
 * goes on around it.
 *
 * WHY. The big text used to be "the host's latest line", so every new host
 * turn replaced the question: her reply after the student cut in, a
 * follow-up, a silence nudge. Now a host turn only takes the big text when
 * the room resolves it to a NEW planned question (the same detection that
 * moves the question counter), and only the question part of it, from the
 * ordinal announcement on. Everything else she says stays in the transcript
 * list below.
 *
 * The pinned text is what she actually said, not the plan's wording: the
 * plan is written in the assignment language and she rephrases it in the
 * interview language. It is read from the paced captions, so a new question
 * appears in step with her voice and the previous one stays until then.
 *
 * Pure and framework-free; the room keeps the list of pins.
 */

export interface QuestionPin {
  /** 0-based planned-question index. */
  index: number;
  /** The caption turn (CaptionPacer snapshot id) she asked it in; null if unmatched. */
  captionId: string | null;
  /** That turn's full text when it was pinned. */
  text: string;
  /** Where the question starts in `text` (after the ordinal announcement). */
  start: number;
  /**
   * From an explicit ordinal announcement or a swap. A pin from a fuzzy
   * match gives way to a firm one for the same question.
   */
  firm: boolean;
}

export interface QuestionPinCandidate {
  index: number;
  firm: boolean;
  /** The first host turn after a swap: always becomes the pin. */
  forced: boolean;
}

/**
 * Whether a host turn resolved to `candidate` replaces the current pin.
 * `currentWasCut`: the student spoke over the turn the current pin came
 * from, so it may hold only part of the question; her re-ask of the same
 * question (a firm announcement) then takes over.
 */
export function shouldRepinQuestion(
  current: QuestionPin | null,
  candidate: QuestionPinCandidate,
  currentWasCut = false,
): boolean {
  if (candidate.forced || !current) return true;
  if (candidate.index > current.index) return true;
  return (
    candidate.index === current.index &&
    candidate.firm &&
    (!current.firm || currentWasCut)
  );
}

/**
 * What the big text shows: the newest pin whose question part she has
 * already started saying, else the pin before it; null before the first
 * question. Pass every caption turn, empty ones included: a pinned turn
 * with nothing revealed yet must not fall back to its full text.
 */
export function visibleQuestionPin(
  pins: readonly QuestionPin[],
  captions: readonly { id: string; text: string }[],
): { index: number; text: string } | null {
  for (let i = pins.length - 1; i >= 0; i--) {
    const pin = pins[i];
    const caption = pin.captionId
      ? captions.find((c) => c.id === pin.captionId)
      : undefined;
    const spoken = caption ? caption.text : pin.text;
    const body = spoken.length > pin.start ? spoken.slice(pin.start).trim() : "";
    if (body) return { index: pin.index, text: body };
  }
  return null;
}
