/**
 * The notes the session screen sends Aria during a live session, shared by
 * the instructions that explain them (`voice/instructions.ts`) and the room
 * that writes them (`lib/english-unit/client/live-voice-core.ts`), so the
 * two never drift apart.
 *
 * A note says what the screen did or shows, never what to answer: the
 * instructions say how Aria acts on each kind. It holds what the screen
 * shows at that moment and nothing else. A step's note carries the set on
 * the screen in its exact words, because on GPT-Live Aria presents it
 * herself, and the sets on the screen can change after her instructions
 * were built (the student asks for two other sets).
 */

/** The start of every note the app sends Aria during a session. The main product's notes have prefixes of their own. */
export const VOICE_NOTE_PREFIX = "[ROOM NOTE]";

/** What a note can tell Aria. */
export const VOICE_NOTE_KINDS = ["step", "answer_started", "answer_submitted", "help_used", "reading_started", "clip_started", "clip_ended", "session_ending"] as const;
export type VoiceNoteKind = (typeof VOICE_NOTE_KINDS)[number];

/** A note is appended to a live session's instructions, which takes about 500 tokens at a time: the main product's bound. */
export const VOICE_NOTE_MAX_CHARS = 1400;

function compose(kind: VoiceNoteKind, detail: string): string {
  const body = detail.replaceAll(VOICE_NOTE_PREFIX, "(note)").replace(/\s+/g, " ").trim();
  return `${VOICE_NOTE_PREFIX} ${kind}${body === "" ? "" : `: ${body}`}`;
}

/** One note: the prefix, its kind, and what the screen did or shows, on one line, within the bound. */
export function voiceNote(kind: VoiceNoteKind, detail: string): string {
  const text = compose(kind, detail);
  return text.length <= VOICE_NOTE_MAX_CHARS ? text : `${text.slice(0, VOICE_NOTE_MAX_CHARS - 3).trimEnd()}...`;
}

/** Whether a note goes out whole. A note whose end matters (a step's note ends by saying who presents it) is written shorter when it would be cut. */
export function voiceNoteFits(kind: VoiceNoteKind, detail: string): boolean {
  return compose(kind, detail).length <= VOICE_NOTE_MAX_CHARS;
}
