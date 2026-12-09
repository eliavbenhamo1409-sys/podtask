/**
 * The tools of the model behind Aria's live voice, shared by the server that
 * declares them (`voice/instructions.ts`) and the room that answers their
 * calls (`lib/english-unit/client/live-voice-core.ts`), so the two never
 * drift apart.
 *
 * A tool only asks the screen to do what one of its own buttons does: the
 * room runs the button's code, with the button's guards, and the model is
 * told what the screen did. Nothing is decided here.
 */

/** `use_help`: the help actions of the mode. `choose_set`: a set the student chose by voice. */
export const VOICE_TOOLS = { help: "use_help", choose: "choose_set" } as const;

/** A spoken choice: the first or the second of the two sets on the screen, or two other sets. */
export const SET_CHOICES = ["1", "2", "other"] as const;
export type SetChoice = (typeof SET_CHOICES)[number];
