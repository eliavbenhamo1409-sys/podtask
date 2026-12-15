/**
 * The fixed lines of a simulation.
 *
 * In exam mode nothing is generated. What the student hears is exactly
 * these lines, read as written, followed by the lead-in and the two
 * questions of the set as they are stored. No voice model takes part, so no
 * model can rephrase a question, add one, hint or comment.
 *
 * The lines are OURS: plain English, written after the examiner's general
 * instructions in the Ministry's simulation (S4 p.2-3) and the part
 * descriptions in `cobe-structure.ts`. They are not the Ministry's script,
 * and they say that this is practice, never the official exam. Every number
 * in them is read from the exam structure, not typed here.
 *
 * A change to any line is a new `EXAM_SCRIPT_VERSION`.
 *
 * Who says the lines is not decided here. The device's own voice reads
 * them, or, when every line of a simulation was recorded in advance, that
 * recording is played (`voice/recorded.ts`): the same words either way.
 * `examSpokenScript` lists the fixed lines that are spoken at all.
 */
import { COBE_EXAM, COBE_PARTS } from "../cobe-structure.ts";
import type { EuQuestionSetRow } from "../tables.ts";
import type { ResponseKey } from "../types.ts";

export const EXAM_SCRIPT_VERSION = "eu-exam-script-1";

type Prompt = Pick<EuQuestionSetRow, "intro" | "questions">;

const NUMBER_WORDS = ["zero", "one", "two", "three", "four", "five", "six"];

function inWords(n: number): string {
  return NUMBER_WORDS[n] ?? String(n);
}

function counted(n: number, unit: string): string {
  return `${inWords(n)} ${unit}${n === 1 ? "" : "s"}`;
}

/** A length of time as it is said aloud: "30 minutes", "37 minutes and 30 seconds". */
export function spokenDuration(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds));
  const minutes = Math.floor(whole / 60);
  const rest = whole - minutes * 60;
  const say = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`;
  if (minutes === 0) return say(rest, "second");
  return rest === 0 ? say(minutes, "minute") : `${say(minutes, "minute")} and ${say(rest, "second")}`;
}

/** A set as it is read aloud: its lead-in, then its two questions. Nothing else of the set. */
export function setLines(set: Prompt): string[] {
  return [set.intro, set.questions[0], set.questions[1]];
}

const RECORDINGS = `Answer each set of questions in one recording. You may use up to ${inWords(COBE_EXAM.maxAudioFilesPerQuestion)} recordings for one answer.`;

const WELCOME = "Welcome to the speaking simulation.";

/**
 * The line the equipment check plays before a simulation whose voice is
 * recorded: the first line of the instructions. The instructions are shown
 * in writing, and nothing else of them is spoken.
 */
export function examVoiceCheckLine(): string {
  return WELCOME;
}

/** Before the simulation begins. `limitSeconds` is this student's own time, extra time included. */
export function examReadyLines(limitSeconds: number): string[] {
  return [
    WELCOME,
    "This is practice. It is not the official exam, and its result is not an official grade.",
    `The simulation has three parts. You have ${spokenDuration(limitSeconds)} for all of them, and the clock on the screen shows how much time is left.`,
    "To answer, start a recording and speak. Stop the recording when you have finished.",
    RECORDINGS,
    "Give clear and detailed answers, and relate to every question in the set.",
    "Do not use notes.",
    "To change an answer, delete it and record the whole answer again.",
    "The clock starts when you begin.",
  ];
}

const PART_B_TIME = COBE_PARTS.B.speakingSeconds;

export const EXAM_LINES = {
  partA: [
    "Part A. About you.",
    `You will hear ${counted(COBE_PARTS.A.setsOffered, "set")} of questions, each on a different topic.`,
    `Listen to both, then choose ${inWords(COBE_PARTS.A.setsAnswered)}. Answer only the set you choose.`,
  ],
  choose: "Now choose the set you want to answer.",
  chosen: ["This is the set you chose. Answer all of its questions."],
  partB: [
    "Part B. Your project.",
    "You will hear one set of questions about your project.",
    ...(PART_B_TIME ? [`Speak for at least ${spokenDuration(PART_B_TIME.min)}, and for up to ${spokenDuration(PART_B_TIME.max)}.`] : []),
  ],
  partC: [
    "Part C. A short clip.",
    COBE_EXAM.clipMayBeReplayed ? "Watch the clip. You may watch it again if time allows." : "Watch the clip.",
    `There are ${counted(COBE_PARTS.C.setsAnswered, "set")} of questions about the clip. Answer each set in its own recording. You must answer both sets.`,
    "This is the first set.",
  ],
  partCSecond: ["This is the second set of questions about the clip.", "Record a separate answer for this set."],
} as const;

/** How an offered set is announced: "Set one.", "Set two.". */
function setLabel(index: number): string {
  return `Set ${inWords(index + 1)}.`;
}

/** Part A, before the choice: the part's lines, then each offered set in turn. */
export function examChooseLines(options: readonly Prompt[]): string[] {
  const lines: string[] = [...EXAM_LINES.partA];
  options.forEach((set, index) => {
    lines.push(setLabel(index), ...setLines(set));
  });
  lines.push(EXAM_LINES.choose);
  return lines;
}

/** The lines before an answer is recorded: the part's fixed lines, then the set as stored. */
export function examAnswerLines(response: ResponseKey, set: Prompt): string[] {
  const fixed: readonly string[] =
    response === "A" ? EXAM_LINES.chosen : response === "B" ? EXAM_LINES.partB : response === "C1" ? EXAM_LINES.partC : EXAM_LINES.partCSecond;
  return [...fixed, ...setLines(set)];
}

/**
 * Every fixed line a simulation speaks, whatever its sets: the equipment
 * check's sample, each part's lines and the label of each set Part A
 * offers. With the lines of the sets themselves, this is all a simulation
 * reads aloud, and so all that is recorded for its recorded voice. A test
 * walks whole simulations and finds every line they read in one of the two
 * (`voice-recorded.test.ts`).
 */
export function examSpokenScript(): string[] {
  const labels = Array.from({ length: COBE_PARTS.A.setsOffered }, (_, index) => setLabel(index));
  return [examVoiceCheckLine(), ...EXAM_LINES.partA, ...labels, EXAM_LINES.choose, ...EXAM_LINES.chosen, ...EXAM_LINES.partB, ...EXAM_LINES.partC, ...EXAM_LINES.partCSecond];
}
