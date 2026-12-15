/**
 * Shared vocabulary of the pedagogical assessment engine.
 *
 * Runtime-neutral (Deno edge functions, Node tests, the Next.js app): no
 * imports outside this folder, explicit `.ts` extensions.
 *
 * Three independent layers (spec §6):
 *   A. the assessment rubric   what is assessed and how the grade is computed
 *                              (`criteria.ts`, `presets.ts`, `weights.ts`, `scoring.ts`)
 *   B. the interview blueprint which questions, why, in which order, which
 *                              evidence each one looks for (`mix.ts` here, the
 *                              planner in `../grounding/`)
 *   C. content scope/coverage  what material may be examined and which parts of
 *                              the submission must be represented (`../grounding/`)
 */

export const CRITERION_KEYS = [
  "knowledge",
  "understanding",
  "process",
  "critical_thinking",
  "reflection",
  "presentation",
] as const;
export type CriterionKey = (typeof CRITERION_KEYS)[number];

/** Integer percentages, one per criterion. A valid rubric sums to exactly 100. */
export type Weights = Record<CriterionKey, number>;

export const PRESET_KEYS = ["knowledge_understanding", "learning_process", "higher_order"] as const;
export type PresetKey = (typeof PRESET_KEYS)[number];

export type UiLocale = "he" | "en";
export interface LocalizedText {
  he: string;
  en: string;
}

/** Revised Bloom taxonomy (Anderson & Krathwohl, 2001). */
export const BLOOM_LEVELS = ["remember", "understand", "apply", "analyze", "evaluate", "create"] as const;
export type BloomLevel = (typeof BLOOM_LEVELS)[number];

/** 1 = beginning, 2 = developing, 3 = proficient, 4 = excellent. */
export type PerformanceLevel = 1 | 2 | 3 | 4;

export interface PerformanceDescriptor {
  level: PerformanceLevel;
  label: LocalizedText;
  descriptor: LocalizedText;
}

export interface CriterionDefinition {
  key: CriterionKey;
  label: LocalizedText;
  /** One line for cards and sliders. */
  short: LocalizedText;
  /** What the criterion covers (spec §4). */
  description: LocalizedText;
  /** What counts as evidence for it in a spoken answer (for the evaluator). */
  evidenceFocus: LocalizedText;
  /** Bloom levels a question aimed at this criterion usually engages. */
  bloom: BloomLevel[];
  levels: PerformanceDescriptor[];
  /** Fairness rule stated to the evaluator and the lecturer, when there is one. */
  fairness?: LocalizedText;
}

export interface PresetDefinition {
  key: PresetKey;
  label: LocalizedText;
  description: LocalizedText;
  suitedFor: LocalizedText;
  /** Icon name in components/podtask/icons.tsx. */
  icon: string;
  weights: Weights;
}

/** The three question families the interview mix is planned in. */
export const QUESTION_FAMILIES = ["content", "process", "critical"] as const;
export type QuestionFamily = (typeof QUESTION_FAMILIES)[number];

/** One criterion inside a stored rubric. */
export interface RubricCriterionConfig {
  key: CriterionKey;
  weight: number;
  /** Lecturer's own performance descriptors (level -> text), optional. */
  descriptors?: Partial<Record<`${PerformanceLevel}`, string>>;
  /** Extra, assignment-specific things to look for, optional. */
  notes?: string;
}

/**
 * The immutable rubric a published assignment is graded with. Stored once per
 * assignment version (`assignment_rubric_versions`); later edits make a new
 * version and never change earlier evaluations.
 */
export interface RubricSnapshot {
  schema: "pedagogy-rubric/v1";
  engineVersion: string;
  presetKey: PresetKey | null;
  presetVersion: string;
  customized: boolean;
  criteria: RubricCriterionConfig[];
}
