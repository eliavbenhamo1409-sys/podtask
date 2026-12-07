/**
 * Shared vocabulary of the English Unit: practice and assessment for the
 * Israeli computerized oral Bagrut in English (COBE).
 *
 * Runtime-neutral (Deno edge functions, Node tests, the Next.js app): no
 * imports outside `_shared/`, explicit `.ts` extensions, no enums.
 *
 * Every number that affects a score lives in `rubric-registry.ts` and
 * `cobe-structure.ts` next to its official source; nothing here is a rule.
 */

/** Levels offered to students in phase 1. */
export const UNIT_LEVELS = [4, 5] as const;
export type UnitLevel = (typeof UNIT_LEVELS)[number];

/**
 * Levels the data model already has room for. They are never offered,
 * never scored and never shown as active until a rubric version exists.
 */
export const RESERVED_UNIT_LEVELS = [3] as const;

export type CefrLevel = "A2" | "B1" | "B2";

export const EXAM_PARTS = ["A", "B", "C"] as const;
export type ExamPart = (typeof EXAM_PARTS)[number];

/**
 * The four graded responses of one exam. Part C is two sets recorded
 * separately, each graded on the rubric on its own.
 */
export const RESPONSE_KEYS = ["A", "B", "C1", "C2"] as const;
export type ResponseKey = (typeof RESPONSE_KEYS)[number];

export const PART_OF_RESPONSE: Record<ResponseKey, ExamPart> = { A: "A", B: "B", C1: "C", C2: "C" };

export const CRITERION_KEYS = ["topic_development", "delivery", "vocabulary", "language"] as const;
export type CriterionKey = (typeof CRITERION_KEYS)[number];

/** `band_1` is the top band, `band_4` the bottom one. */
export const BAND_KEYS = ["band_1", "band_2", "band_3", "band_4"] as const;
export type BandKey = (typeof BAND_KEYS)[number];

/**
 * The three modes are separate products as far as permissions go
 * (`modes.ts`); a session is created in one mode and never changes it.
 */
export const SESSION_MODES = ["learning", "practice", "exam"] as const;
export type SessionMode = (typeof SESSION_MODES)[number];

export type UiLocale = "he" | "en";
export interface LocalizedText {
  he: string;
  en: string;
}

/** A pointer into `sources.ts`. `page` is the PDF page, 1-based. */
export interface Citation {
  sourceId: string;
  page: number | null;
  /** What exactly the page establishes, in our words. */
  establishes?: string;
}

/**
 * A decision this product made where the official documents are silent.
 * Never presented as an official rule; listed in SCORING-RULES.md.
 */
export interface ProductDecision {
  id: string;
  decision: string;
  reason: string;
  /** True while nobody with authority has confirmed it. */
  needsConfirmation: boolean;
}
