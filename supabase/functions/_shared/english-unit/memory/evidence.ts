/**
 * What one assessed answer tells the learning profile.
 *
 * The profile learns only from measurements. An assessed answer carries two,
 * each about one learner skill:
 *
 *   answer_both_questions  how many of the set's two questions the answer
 *                          addressed: code counts a question only with a
 *                          quote it found in the transcript, or a teacher
 *                          stated the number after listening
 *   speak_long_enough      the answer's length against the part's speaking
 *                          time, where the part has one (Part B: 60 seconds)
 *
 * A criterion grade is never copied onto the skills under it. A grade for
 * "language" does not say which of its three skills held the answer back,
 * and a profile built that way would name goals it has no evidence for. The
 * other skills get evidence when something measures them, not before.
 *
 * The facts are the ones the score in force was computed from: the
 * evaluation's, or, once a teacher adjusted or assessed the answer, hers
 * where she stated them (`reviewedFacts`, the rule her score uses).
 *
 * How much a piece of evidence counts: the mode's weight reduced by the
 * help she had (`evidenceWeight` in `modes.ts`: a simulation counts more
 * than practice), and a measurement code made on poor audio counts half
 * (`EVIDENCE_WEIGHTS`), while a fact a teacher stated after listening is
 * not discounted. A question met before counts half and old evidence fades;
 * those two are applied when the estimate is made (`profile.ts`). The
 * numbers are product choices, listed for confirmation in the docs.
 */
import { COBE_PARTS } from "../cobe-structure.ts";
import { evidenceWeight as modeWeight } from "../modes.ts";
import { reviewedFacts } from "../review/decide.ts";
import { QUESTIONS_PER_SET } from "../scoring.ts";
import type { AssistanceLevel, AudioFindings, EuEvaluationRow, EuReviewRow } from "../tables.ts";
import type { ExamPart, SessionMode } from "../types.ts";
import type { LearnerSkillId } from "./skills.ts";

export const EVIDENCE_WEIGHTS = {
  /** A measurement code made on audio of poor quality counts this much of its weight. */
  poorAudio: 0.5,
  needsConfirmation: true,
} as const;

export interface MeasuredSkill {
  skill: LearnerSkillId;
  /** 0..1 */
  level: number;
  /** A teacher stated the fact after listening; otherwise the evaluation measured it. */
  stated: boolean;
}

function unit(value: number): number {
  return Math.round(Math.min(1, Math.max(0, value)) * 1000) / 1000;
}

/**
 * The skills an answer's facts measure. `review` is the teacher's decision in
 * force on the evaluation when she adjusted or assessed the answer, else null.
 */
export function measuredSkills(
  part: ExamPart,
  evaluation: Pick<EuEvaluationRow, "audio" | "coverage">,
  review: Pick<EuReviewRow, "facts"> | null,
): MeasuredSkill[] {
  const facts = review?.facts ?? null;
  const { lengthSeconds, questionsAnswered } = reviewedFacts(evaluation, facts);
  const out: MeasuredSkill[] = [];
  if (questionsAnswered !== null) {
    out.push({ skill: "answer_both_questions", level: unit(questionsAnswered / QUESTIONS_PER_SET), stated: facts?.questions_answered !== undefined });
  }
  const target = COBE_PARTS[part].speakingSeconds;
  if (target !== null && lengthSeconds !== null) {
    out.push({ skill: "speak_long_enough", level: unit(lengthSeconds / target.min), stated: facts?.length_seconds !== undefined });
  }
  return out;
}

/** How much one measured skill counts, before novelty and age. Zero: it does not count at all. */
export function measureWeight(input: { mode: SessionMode; assistance: AssistanceLevel; audio: AudioFindings["quality"]; stated: boolean }): number {
  const base = modeWeight(input.mode, input.assistance);
  if (input.stated) return base;
  if (input.audio === "unusable") return 0;
  return input.audio === "poor" ? unit(base * EVIDENCE_WEIGHTS.poorAudio) : base;
}
