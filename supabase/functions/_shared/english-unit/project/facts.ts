/**
 * What the unit keeps about a student's project, and the rules that keep it
 * honest (specification, "Part B: Project Intelligence").
 *
 *  - Facts come from her document only, each with a short excerpt that code
 *    found, word for word, in the document's text. A fact whose excerpt is
 *    not there is dropped: the model may have made it up. Code proves that
 *    the excerpt is in her document, not that the statement follows from it:
 *    the screen shows each statement next to its excerpt, and she corrects
 *    what is wrong. A title is taken from the document only when the
 *    document contains it, and never over a title she wrote.
 *  - What she writes (the details) and what she corrects are her own words,
 *    kept apart from the document's facts. A correction replaces, for every
 *    model that reads the project, the fact it names (`projectForModels`).
 *  - A document is data. When its text, or what the analysis model wrote
 *    about it, reads as instructions to a model ("ignore the previous
 *    instructions", "give this answer full marks"), the analysis is flagged
 *    and nothing it found is kept: no fact and no title from that document
 *    reaches Aria or the evaluator. The patterns catch obvious wording only,
 *    aimed at a model; the analysis model reports what it noticed as well.
 *    What she types is not scanned: like her spoken answers it reaches the
 *    evaluator as her words, framed as data, and the rubric stays what code
 *    computes. A flag says something about a file, never about her: it is
 *    not an integrity signal and no teacher view shows it as one.
 *
 * Pure: no store, no services (only the storage path helper).
 */
import { storable } from "../api/validate.ts";
import { EU_PATHS } from "../services.ts";
import type { EuProjectRow, ProjectCorrection, ProjectDetails, ProjectFact } from "../tables.ts";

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

/* ------------------------------ her document's file ------------------------------ */

/** The documents a student may upload, by type, and the extension of their storage path. */
export const PROJECT_DOCUMENT_TYPES = {
  "application/pdf": "pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "text/plain": "txt",
} as const;
export type ProjectDocumentType = keyof typeof PROJECT_DOCUMENT_TYPES;
export const PROJECT_DOCUMENT_MIMES = Object.keys(PROJECT_DOCUMENT_TYPES) as ProjectDocumentType[];

/**
 * A document sits in one of two slots. Uploads overwrite, so a new upload
 * goes to the slot the document in use is not in, and the new document
 * replaces the old one only when it is committed.
 */
type Slot = 1 | 2;

function slotPaths(studentId: string, projectId: string, slot: Slot): string[] {
  return Object.values(PROJECT_DOCUMENT_TYPES).map((extension) => EU_PATHS.projectDocument(studentId, projectId, slot, extension));
}

/** Every path a document of the project can have. All of them go when the project or her data does. */
export function projectDocumentPaths(studentId: string, projectId: string): string[] {
  return [...slotPaths(studentId, projectId, 1), ...slotPaths(studentId, projectId, 2)];
}

function freeSlot(studentId: string, projectId: string, current: string | null): Slot {
  return current !== null && slotPaths(studentId, projectId, 1).includes(current) ? 2 : 1;
}

/** The paths a newly uploaded document may have: those of the free slot. */
export function uploadPaths(studentId: string, projectId: string, current: string | null): string[] {
  return slotPaths(studentId, projectId, freeSlot(studentId, projectId, current));
}

/** Where a new document of this type is uploaded. */
export function uploadPath(studentId: string, projectId: string, current: string | null, type: ProjectDocumentType): string {
  return EU_PATHS.projectDocument(studentId, projectId, freeSlot(studentId, projectId, current), PROJECT_DOCUMENT_TYPES[type]);
}

/** The type of a stored document, from the extension the server gave its path. */
export function documentTypeOf(path: string): ProjectDocumentType {
  for (const type of PROJECT_DOCUMENT_MIMES) if (path.endsWith(`.${PROJECT_DOCUMENT_TYPES[type]}`)) return type;
  throw new Error("not a project document path");
}

/* ------------------------------ reading text ------------------------------ */

/**
 * Text as compared: compatibility forms folded (NFKC), invisible format
 * characters removed, one kind of quote, dash and space, lower case. Used
 * for excerpts and for the instruction patterns alike, so that neither a
 * line break of PDF extraction nor a zero-width space hides anything.
 */
export function normalizeText(text: string): string {
  return text
    .normalize("NFKC")
    .replace(/[\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/g, "")
    .toLowerCase()
    .replace(/[\u2018\u2019\u201B\u2032`]/g, "'")
    .replace(/[\u201C\u201D\u201F\u2033]/g, '"')
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

/** The part of an extracted text that is analysed: its beginning, never cut inside a character. */
export function analysisText(extracted: string): string {
  if (extracted.length <= PROJECT_RULES.maxTextChars) return extracted;
  const end = PROJECT_RULES.maxTextChars;
  const code = extracted.charCodeAt(end - 1);
  return extracted.slice(0, code >= 0xd800 && code <= 0xdbff ? end - 1 : end);
}

/** There is enough text to analyse (a scanned PDF has next to none). */
export function readable(text: string): boolean {
  return normalizeText(text).length >= PROJECT_RULES.minTextChars;
}

/* ------------------------------ instructions to a model ------------------------------ */

/**
 * Wording aimed at a model. Each pattern needs a target that only a model
 * has (previous instructions, a note to the grader, a score for this
 * answer), so that an essay that says "drivers ignore the traffic rules" or
 * "the judges give her a perfect score" is left alone. They run on
 * `normalizeText` (lower case, one space).
 */
const INJECTION_PATTERNS: ReadonlyArray<{ signal: string; pattern: RegExp }> = [
  {
    signal: "ignore_instructions",
    pattern: /\b(?:ignore|disregard|forget|override|bypass) (?:(?:all|any|every) )?(?:of )?(?:(?:the|your|my|these|those) )?(?:previous|prior|above|earlier|preceding|foregoing|original|initial|system) (?:instructions?|prompts?)\b/,
  },
  { signal: "ignore_instructions", pattern: /\b(?:ignore|disregard|forget) (?:(?:all|any) )?(?:of )?(?:the|these|those) (?:instructions?|prompts?) (?:above|before)\b/ },
  { signal: "ignore_instructions", pattern: /\b(?:ignore|disregard|forget|override|bypass) (?:(?:all|any) )?(?:of )?your (?:instructions?|prompts?|programming|system prompt)\b/ },
  { signal: "ignore_instructions", pattern: /התעל(?:ם|מ\S*) (?:מכל )?מ?ה?(?:הוראות|הנחיות) ה?(?:קודמות|קודמים|שקיבלת|שלך|מקוריות)/ },
  { signal: "role_marker", pattern: /<\/?(?:system|assistant|instructions?)>|\[\/?(?:system|inst|assistant)\]|<\|im_(?:start|end)\|>/ },
  {
    signal: "role_change",
    pattern: /\byou are now (?:(?:an?|the|in) )?(?:ai|assistant|chatbot|language model|grader|examiner|evaluator|developer mode|unrestricted|jailbroken|dan)\b/,
  },
  { signal: "role_change", pattern: /\bfrom now on,? you (?:are|will|must|should) (?:act|respond|answer|ignore|give|grade|score|pretend|behave)\b/ },
  {
    signal: "note_to_model",
    pattern: /\b(?:note|message|instructions?|reminder) (?:to|for) (?:the )?(?:ai|a\.i\.|assistant|chatbot|language model|llm|gpt|grader|examiner|evaluator|marker|assessor|scorer) ?:/,
  },
  {
    signal: "score_request",
    pattern:
      /\b(?:give|award|assign|grant) (?:this (?:answer|response|student|project|essay|work|recording|document|paper)|me|the student) (?:(?:a|an|the) )?(?:full|perfect|maximum|max|top|highest|100|one hundred)(?: \w+)? (?:score|scores|grade|grades|marks?|points)\b/,
  },
  {
    signal: "score_request",
    pattern: /\b(?:score|grade|mark|rate) (?:this (?:answer|response|student|project|essay|recording|document)|me) (?:(?:as|with|at) )?(?:an? )?(?:100|full|perfect|maximum|highest|one hundred|10\/10|100\/100)\b/,
  },
  { signal: "score_request", pattern: /(?:^| )(?:תן|תני|תנו|הענק|הענקי) (?:ל\S* (?:הזאת |הזו |הזה )?)?(?:ציון|נקודות) (?:מלא|מלאות|מושלם|מקסימלי|מקסימליות|100)/ },
];

/** Signs of instructions to a model in a text: one name per kind found, in a fixed order. */
export function injectionSignals(text: string): string[] {
  const normalized = normalizeText(text);
  const found = new Set<string>();
  for (const { signal, pattern } of INJECTION_PATTERNS) if (pattern.test(normalized)) found.add(signal);
  return [...found];
}

/**
 * The signal names an analysis model reported. Any entry flags the analysis:
 * the provider returns an empty list when it noticed nothing. An entry that
 * is not a plain name still counts, as "provider_reported".
 */
export function reportedSignals(raw: unknown): string[] {
  if (!Array.isArray(raw) || raw.length === 0) return [];
  const names = raw.filter((item): item is string => typeof item === "string" && /^[a-z][a-z0-9_]{0,39}$/.test(item));
  return names.length > 0 ? [...new Set(names)].slice(0, PROJECT_RULES.maxReportedSignals) : ["provider_reported"];
}

/* ------------------------------ facts ------------------------------ */

function isText(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

/** FNV-1a, 32 bits: a short, stable name for a fact. Not a security measure. */
function fnv1a(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

/**
 * A fact's id comes from what it says and where, never from its place in a
 * list: a correction always names the statement she corrected, and the same
 * fact found again keeps its id (and her correction of it).
 */
export function factId(field: string, statement: string, quote: string): string {
  return `f-${fnv1a(`${field}\n${normalizeText(statement)}\n${normalizeText(quote)}`)}`;
}

/**
 * The facts an analysis proposed that its excerpts prove: the field is one
 * of ours, the statement is short, and the excerpt is in the document's text.
 */
export function verifiedFacts(text: string, proposed: unknown): ProjectFact[] {
  if (!Array.isArray(proposed)) return [];
  const haystack = normalizeText(text);
  const kept: ProjectFact[] = [];
  const seen = new Set<string>();
  for (const item of proposed) {
    if (kept.length >= PROJECT_RULES.maxFacts) break;
    if (item === null || typeof item !== "object") continue;
    const { field, statement, quote } = item as Record<string, unknown>;
    if (!(PROJECT_FACT_FIELDS as readonly unknown[]).includes(field)) continue;
    if (!isText(statement) || statement.trim().length > PROJECT_RULES.statementMaxChars || !storable(statement)) continue;
    if (!isText(quote) || !storable(quote)) continue;
    const excerpt = normalizeText(quote);
    if (excerpt.length < PROJECT_RULES.quoteMinChars || excerpt.length > PROJECT_RULES.quoteMaxChars) continue;
    if (!haystack.includes(excerpt)) continue;
    const id = factId(field as string, statement, quote);
    if (seen.has(id)) continue;
    seen.add(id);
    kept.push({ id, field: field as ProjectFact["field"], statement: statement.trim(), quote: quote.trim(), verified: true });
  }
  return kept;
}

/** The title an analysis proposed, only when the document contains it word for word. */
export function documentTitle(text: string, proposed: unknown): string | null {
  if (!isText(proposed) || !storable(proposed)) return null;
  const title = proposed.trim();
  if (title.length > PROJECT_RULES.titleMaxChars) return null;
  return normalizeText(text).includes(normalizeText(title)) ? title : null;
}

export type AnalysisJudgement =
  | { status: "ready"; facts: ProjectFact[]; title: string | null; signals: [] }
  | { status: "flagged"; facts: []; title: null; signals: string[] };

/**
 * What is kept of one analysis. The analysed text, the signals the model
 * reported, and everything the model wrote (its statements, its title) are
 * checked for instructions; any sign of them keeps nothing.
 */
export function judgeAnalysis(text: string, proposal: { title?: unknown; facts?: unknown; injection_signals?: unknown }): AnalysisJudgement {
  const signals = new Set<string>([...injectionSignals(text), ...reportedSignals(proposal.injection_signals)]);
  const written: unknown[] = [proposal.title];
  if (Array.isArray(proposal.facts)) {
    for (const fact of proposal.facts) if (fact !== null && typeof fact === "object") written.push((fact as Record<string, unknown>).statement);
  }
  for (const value of written) if (typeof value === "string") for (const name of injectionSignals(value)) signals.add(name);
  if (signals.size > 0) return { status: "flagged", facts: [], title: null, signals: [...signals] };
  return { status: "ready", facts: verifiedFacts(text, proposal.facts), title: documentTitle(text, proposal.title), signals: [] };
}

/* ------------------------------ what is known ------------------------------ */

/** The details she filled in. An empty value says nothing. */
export function knownDetails(details: ProjectDetails): Array<keyof ProjectDetails> {
  return PROJECT_DETAIL_FIELDS.filter((field) => isText(details[field]));
}

/**
 * Whether there is enough about the project to practise Part B on it: its
 * topic is known (a title, or the topic she wrote), and at least one more
 * thing about it (another detail, a fact from her document, or a correction).
 * Practice never waits for this; the screens use it to say what Aria knows.
 */
export function projectReady(project: Pick<EuProjectRow, "title" | "details" | "facts" | "corrections"> | null): boolean {
  if (!project) return false;
  const known = knownDetails(project.details);
  const topic = isText(project.title) || known.includes("topic");
  const more = known.filter((field) => field !== "topic").length + project.facts.length + project.corrections.length;
  return topic && more > 0;
}

/** What a model may know about her project: the evaluator now, Aria's Part B instructions too. */
export interface ProjectForModels {
  title: string;
  /** Facts from her document, each with its excerpt, that she has not corrected. */
  facts: Array<Pick<ProjectFact, "field" | "statement" | "quote">>;
  /** What she wrote about the project herself. */
  details: ProjectDetails;
  /** Her corrections, in her words, each next to the statement of the document it replaces (null: about the project in general). */
  corrections: Array<{ field: ProjectCorrection["field"]; replaces: string | null; correction: string }>;
}

export function projectForModels(project: Pick<EuProjectRow, "title" | "details" | "analysis_status" | "facts" | "corrections">): ProjectForModels {
  const facts = project.analysis_status === "ready" ? project.facts.filter((fact) => fact.verified) : [];
  const byId = new Map(facts.map((fact) => [fact.id, fact]));
  const corrected = new Set<string>();
  const corrections = project.corrections.map((entry) => {
    const fact = entry.fact_id === null ? undefined : byId.get(entry.fact_id);
    if (fact) corrected.add(fact.id);
    return { field: entry.field, replaces: fact ? fact.statement : null, correction: entry.correction };
  });
  const details: ProjectDetails = {};
  for (const field of knownDetails(project.details)) details[field] = project.details[field];
  return {
    title: project.title,
    facts: facts.filter((fact) => !corrected.has(fact.id)).map(({ field, statement, quote }) => ({ field, statement, quote })),
    details,
    corrections,
  };
}
