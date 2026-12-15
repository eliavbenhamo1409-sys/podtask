/**
 * The official structure of the exam, as data with its source. The exam
 * orchestrator, the simulation screens and the question bank read it; none
 * of them hard-codes a number of points, minutes or files.
 *
 * Source: S1 (Winter - Summer 2027), pages as cited. S4 and S7 describe how
 * the same structure is taken in practice and are cited where they add a
 * detail S1 does not print.
 */
import type { Citation, ExamPart, ResponseKey } from "./types.ts";

export interface PartSpec {
  part: ExamPart;
  /** The part's name as the Table of Specifications prints it. */
  officialName: string;
  points: number;
  /** The graded responses this part produces. */
  responses: readonly ResponseKey[];
  /** Question sets offered to the student, and how many the student answers. */
  setsOffered: number;
  setsAnswered: number;
  /** The whole time frame of the part, in minutes. */
  timeFrameMinutes: { min: number; max: number };
  /** What the time frame covers, in our words. */
  timeFrameCovers: string;
  /** Speaking time the part requires, when the specification states one. */
  speakingSeconds: { min: number; max: number } | null;
  /** How the answer is recorded, in our words. */
  recording: string;
  citation: Citation;
}

export const COBE_PARTS: Readonly<Record<ExamPart, PartSpec>> = {
  A: {
    part: "A",
    officialName: "Personal Response to a Prompt",
    points: 25,
    responses: ["A"],
    setsOffered: 2,
    setsAnswered: 1,
    timeFrameMinutes: { min: 2, max: 3 },
    timeFrameCovers: "listening to both sets, viewing the questions and answering",
    speakingSeconds: null,
    recording: "The student hears two sets on different topics, chooses one and answers all its questions in one recording.",
    citation: { sourceId: "S1", page: 4, establishes: "Part A row of the Table of Specifications." },
  },
  B: {
    part: "B",
    officialName: "Project / Bridging Project Presentation - Responding to a Prompt",
    points: 25,
    responses: ["B"],
    setsOffered: 1,
    setsAnswered: 1,
    timeFrameMinutes: { min: 1, max: 2 },
    timeFrameCovers: "speaking time",
    speakingSeconds: { min: 60, max: 120 },
    recording: "One set about the student's own project, answered in one recording. At least one minute of speaking is required.",
    citation: { sourceId: "S1", page: 5, establishes: "Part B row of the Table of Specifications; the length deductions are on p.9." },
  },
  C: {
    part: "C",
    officialName: "Response to an Audio-Visual Prompt",
    points: 50,
    responses: ["C1", "C2"],
    setsOffered: 2,
    setsAnswered: 2,
    timeFrameMinutes: { min: 4, max: 5 },
    timeFrameCovers: "listening to the questions, viewing the clip and answering both sets",
    speakingSeconds: null,
    recording:
      "One clip, two sets recorded separately: the first on basic understanding of events and content, the second on understanding and interpretation. 25 points each.",
    citation: { sourceId: "S1", page: 6, establishes: "Part C row of the Table of Specifications and the note under it." },
  },
};

export const COBE_EXAM = {
  /** Whole exam, without accommodations (S1 p.3). */
  totalMinutes: 30,
  totalPoints: 100,
  /** A third audio file for one question is not possible; two are allowed without a deduction (S1 p.10). */
  maxAudioFilesPerQuestion: 2,
  /** Deleting an answer deletes all of its files and the answer starts again (S1 p.11). */
  deleteRemovesWholeAnswer: true,
  /** The clip and its questions may be viewed again, time permitting (S7 p.2; S6 p.6). */
  clipMayBeReplayed: true,
  /** Extra-time accommodations apply to the whole exam (S1 p.3). */
  extraTimeApplies: true,
  citations: {
    totalMinutes: { sourceId: "S1", page: 3, establishes: "30 minutes to complete and submit; extra-time accommodations apply." } as Citation,
    files: { sourceId: "S1", page: 10, establishes: "No more than two files per question; two files carry no deduction." } as Citation,
    replay: {
      sourceId: "S7",
      page: 2,
      establishes: "Students may view the clip and the prompts as many times as they like, time permitting.",
    } as Citation,
    examinerScript: {
      sourceId: "S4",
      page: 2,
      establishes: "The examiner's general instructions: answer in no more than one or two recordings, relate to all questions, no notes.",
    } as Citation,
  },
} as const;

/** What is still not established by the documents that were read. Shown in COBE-SPECIFICATION.md. */
export const COBE_OPEN_QUESTIONS: readonly string[] = [
  "How many times the clip can be replayed inside the official exam software, beyond \"time permitting\".",
  "Whether the official software enforces a maximum recording length per answer.",
  "The exact accommodations available in the COBE besides extra time (the accommodations page is linked from S2 and S3 but lists them for the written modules).",
  "How the Ministry counts silence when it measures the length of a Part B answer.",
];

export function partPoints(part: ExamPart): number {
  return COBE_PARTS[part].points;
}
