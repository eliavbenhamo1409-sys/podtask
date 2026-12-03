/**
 * Types of the grounded interview planner (spec §7).
 *
 * Runtime-neutral: Deno edge functions and Node tests.
 */
import type { BloomLevel, CriterionKey, QuestionFamily, Weights } from "../pedagogy/types.ts";

export type DocumentSource = "pdf_text" | "docx_text" | "plain_text" | "model_transcript";

export interface DocPage {
  page: number;
  text: string;
}

export interface DocumentInput {
  /** Page-separated text when the format has pages (PDF). */
  pages?: DocPage[];
  /** Whole text otherwise (DOCX / TXT). Ignored when `pages` is given. */
  text?: string;
  source: DocumentSource;
  filename?: string;
}

export type Position = "beginning" | "middle" | "end";
export type SectionKind = "front" | "toc" | "body" | "references" | "appendix";

export interface Section {
  id: string;
  index: number;
  title: string;
  level: number;
  kind: SectionKind;
  /** Char offsets into DocumentMap.text. */
  start: number;
  end: number;
  pageStart: number | null;
  pageEnd: number | null;
  position: Position;
  words: number;
  /** True when the title came from a real heading, false for a fallback segment. */
  headed: boolean;
}

export type QualityStatus = "good" | "partial" | "poor" | "empty";

export interface ExtractionQuality {
  status: QualityStatus;
  /** Share of non-space characters that are letters or digits (0..1). */
  readableRatio: number;
  issues: string[];
  /** Pages with almost no text (likely images / scans). */
  lowTextPages: number[];
}

export interface DocumentMap {
  text: string;
  source: DocumentSource;
  sections: Section[];
  pages: Array<{ page: number; start: number; end: number }> | null;
  stats: { chars: number; words: number; pages: number | null; bodySections: number };
  quality: ExtractionQuality;
  /** Phrases that look like instructions to an AI, found in the submission. */
  injectionSignals: string[];
}

export type ElementType =
  | "claim"
  | "concept"
  | "event"
  | "character"
  | "finding"
  | "method"
  | "decision"
  | "source"
  | "conclusion"
  | "theme"
  | "data"
  | "other";

/** One significant component of the work, tied to a verbatim excerpt. */
export interface ContentElement {
  id: string;
  sectionId: string;
  type: ElementType;
  label: string;
  summary: string;
  quote: string;
  quoteVerified: boolean;
  page: number | null;
  position: Position | null;
  offset: number | null;
  importance: 1 | 2 | 3;
}

export interface ContentRelation {
  from: string;
  to: string;
  type: string;
}

export interface ContentMap {
  productType: string;
  summary: string;
  themes: string[];
  elements: ContentElement[];
  relations: ContentRelation[];
  /** Elements the model proposed whose quote was not found in the document. */
  droppedElements: number;
}

export type LegacyKind = "opening" | "concept" | "evidence" | "process" | "counter" | "application" | "reflection" | "detail";

export interface QuestionSource {
  sectionId: string | null;
  sectionTitle: string | null;
  elementIds: string[];
  quote: string;
  verified: boolean;
  page: number | null;
  position: Position | null;
  offset: number | null;
}

export type IssueCode =
  | "empty_question"
  | "too_short"
  | "too_long"
  | "invalid_family"
  | "transfer_not_allowed"
  | "no_active_criteria"
  | "source_unverified"
  | "not_grounded_in_source"
  | "not_specific"
  | "external_knowledge"
  | "external_knowledge_marker"
  | "duplicate"
  | "excluded_topic"
  | "judge_outside_knowledge"
  | "judge_not_answerable"
  | "judge_generic"
  | "judge_false_premise"
  | "possible_unsupported_premise"
  | "reveals_answer"
  | "same_source";

export interface ValidationIssue {
  code: IssueCode;
  blocking: boolean;
  detail?: string;
}

/**
 * One planned question. The first block of fields is the legacy contract
 * read by interview_outline, both voice prompts and the v2 grading engine;
 * keep it intact. The rest is the grounding record (spec §7 "Question
 * Grounding").
 */
export interface PlannedQuestion {
  id: string;
  topic: string;
  kind: LegacyKind;
  question: string;
  /** = source.quote: the verified verbatim excerpt (empty for an ungrounded process question). */
  anchor: string;
  key_points: string[];
  follow_ups: string[];
  recommended_seconds: number;

  family: QuestionFamily;
  criteria: CriterionKey[];
  bloom: BloomLevel;
  purpose: string;
  source: QuestionSource;
  expected_evidence: string[];
  quality_answer: string;
  requires_external_knowledge: boolean;
  origin: "generated" | "repaired" | "lecturer";
  validation: { status: "accepted" | "rejected"; issues: ValidationIssue[] };
}

export interface PlannerSettings {
  /** Language the plan is written in (the assignment language). */
  language: "he" | "en";
  title: string;
  instructions: string;
  subject?: string;
  level?: string;
  productType?: string;
  weights: Weights;
  questionCount: number;
  complexity: "basic" | "standard" | "advanced";
  /** The student may look at their work during the interview. */
  allowDocumentReference: boolean;
  externalKnowledge: { allowed: boolean; scope?: string };
  approvedMaterials?: string;
  mandatoryQuestions: string[];
  excludedTopics: string[];
  /** Deterministic selection seed (the interview id hash). */
  seed: number;
  /** Run the semantic judge (an extra model call). Default true. */
  judge?: boolean;
}

export interface CoverageReport {
  bodySections: number;
  sectionsCovered: string[];
  positions: Record<Position, number>;
  maxSectionShare: number;
  families: Record<QuestionFamily, { target: number; actual: number }>;
  criteriaTargeted: Partial<Record<CriterionKey, number>>;
  mustTargetMissing: CriterionKey[];
}
