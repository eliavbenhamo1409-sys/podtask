/**
 * The plain rules of a student's project: its limits, the fields she fills
 * in, and the documents she may upload.
 *
 * Nothing here is imported at run time, so the project screen uses these
 * very rules without pulling the analysis code (`facts.ts`: the excerpt
 * checks, the patterns aimed at a model) into a browser bundle. `facts.ts`
 * re-exports all of it; the engine imports it from there.
 */
import type { ProjectCorrection, ProjectDetails, ProjectFact } from "../tables.ts";

/** Product limits. They are ours, not the Ministry's. */
export const PROJECT_RULES = {
  titleMaxChars: 200,
  detailMaxChars: 2000,
  /** Facts kept from one analysis. */
  maxFacts: 40,
  statementMaxChars: 400,
  /** An excerpt shorter than this matches too easily to prove anything. */
  quoteMinChars: 12,
  quoteMaxChars: 400,
  /** What is sent to the analysis: the beginning of a longer document. */
  maxTextChars: 120_000,
  /** Less text than this is a scan or an empty file: nothing to analyse. */
  minTextChars: 200,
  /** A correction is at least this long: one letter says nothing. */
  correctionMinChars: 2,
  correctionMaxChars: 1000,
  maxCorrections: 50,
  /** An analysis still "pending" this long after it started died on the way, and may be started again. */
  analysisStaleMs: 5 * 60_000,
  /** Signal names an analysis model may report, at most. */
  maxReportedSignals: 10,
} as const;

export const PROJECT_DETAIL_FIELDS = [
  "topic",
  "why_chosen",
  "research_question",
  "goals",
  "key_information",
  "conclusions",
  "sources",
  "process",
  "challenges",
] as const satisfies ReadonlyArray<keyof ProjectDetails>;

export const PROJECT_FACT_FIELDS = [...PROJECT_DETAIL_FIELDS, "example", "insight"] as const satisfies ReadonlyArray<ProjectFact["field"]>;
export const PROJECT_CORRECTION_FIELDS = [...PROJECT_FACT_FIELDS, "general"] as const satisfies ReadonlyArray<ProjectCorrection["field"]>;

/** The documents a student may upload, by type, and the extension of their storage path. */
export const PROJECT_DOCUMENT_TYPES = {
  "application/pdf": "pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "text/plain": "txt",
} as const;
export type ProjectDocumentType = keyof typeof PROJECT_DOCUMENT_TYPES;
export const PROJECT_DOCUMENT_MIMES = Object.keys(PROJECT_DOCUMENT_TYPES) as ProjectDocumentType[];
