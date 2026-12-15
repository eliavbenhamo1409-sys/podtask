/**
 * Question validation (spec §7 "Question Validation" and the ten iron rules).
 *
 * Deterministic checks run on every candidate before it can reach the voice
 * layer. A blocking issue rejects the question; a soft issue only lowers its
 * rank in selection. The optional semantic judge (`applyJudgeVerdicts`)
 * adds model verdicts on top; it can reject, never rescue.
 *
 *   rule                                        check
 *   1  the submission is the main source        content/critical questions need a verified source passage
 *   2  invent nothing                           the source quote must be found in the document
 *   3  no unapproved outside knowledge          self-report + phrase markers + the judge
 *   4  varied, significant parts                selection (select.ts), not here
 *   5  not only the opening / the end           selection (select.ts)
 *   6  critical questions anchored in the work  critical family needs a source like content
 *   7  specific, not generic                    shared vocabulary with the source / the work's key terms
 *   8  no repeats                               token Jaccard against accepted questions
 *   9  difficulty explaining is not cheating    stated in the prompts and the rubric, not here
 *  10  only questions the rubric justifies      at least one ACTIVE criterion, family-consistent
 */
import { activeCriteria } from "../pedagogy/weights.ts";
import { isCriterionKey } from "../pedagogy/criteria.ts";
import { BLOOM_LEVELS, type BloomLevel, type CriterionKey, type QuestionFamily } from "../pedagogy/types.ts";
import { sectionById } from "./document-map.ts";
import { contentTokens, jaccard, locateQuote, type DocIndex } from "./locate.ts";
import { tokenize } from "../overlap.ts";
import { isStopword } from "./text.ts";
import type {
  ContentMap,
  DocumentMap,
  IssueCode,
  LegacyKind,
  PlannedQuestion,
  PlannerSettings,
  QuestionSource,
  ValidationIssue,
} from "./types.ts";

export const VALIDATION_VERSION = "question-validation/v1";

export const VALIDATION_RULES = {
  minWords: 4,
  maxWords: 60,
  duplicateJaccard: 0.6,
  excludedTopicCoverage: 0.6,
  unsupportedTermShare: 0.6,
  recommendedSeconds: 90,
} as const;

/** Criteria a question of each family may be tagged with (presentation is observed everywhere). */
export const FAMILY_CRITERIA_ALLOWED: Record<QuestionFamily, readonly CriterionKey[]> = {
  content: ["knowledge", "understanding", "presentation"],
  process: ["process", "reflection", "presentation"],
  critical: ["critical_thinking", "understanding", "presentation"],
};

export const FAMILY_KINDS: Record<QuestionFamily, readonly LegacyKind[]> = {
  content: ["detail", "concept", "evidence", "opening"],
  process: ["process", "reflection", "opening"],
  critical: ["counter", "application"],
};

const LEGACY_KINDS: readonly LegacyKind[] = ["opening", "concept", "evidence", "process", "counter", "application", "reflection", "detail"];

const EXTERNAL_MARKERS: RegExp[] = [
  /באופן כללי/,
  /בעידן ה?מודרני/,
  /\bבימינו\b|בימינו/,
  /בעולם של היום|בחברה של היום|בחברה המודרנית/,
  /לפי מה שאת?ה? יודע|לפי מה שאת יודעת|לפי הידע שלך|מהידע הכללי/,
  /מחוץ לעבודה|מעבר לעבודה|מעבר למה שכתבת/,
  /בהקשר ה?רחב/,
  /מה את?ה? יודע(ת)? על/,
  /\bin general\b/i,
  /\bnowadays\b/i,
  /\bin today'?s (world|society)\b/i,
  /\bmodern (era|times|day)\b/i,
  /\bbeyond (your|the) (work|paper|essay|book)\b/i,
  /\bwhat do you know about\b/i,
  /\bin a (broader|wider) context\b/i,
  /\bfrom your (general )?knowledge\b/i,
];

const WORK_REFERENCE: RegExp[] = [
  /בעבודה|בעבודתך|שכתבת|שתיארת|שהצגת|בפרק|בספר שלך|בספרך|בחיבור|במחקר שלך|במחקרך|בתוצר/,
  /\b(your (work|paper|essay|book|project|research|chapter)|you wrote|you describe|in chapter)\b/i,
];

/** True when the text asks for knowledge beyond the work and does not refer back to it (used by the grading scope audit). */
export function hasExternalMarker(text: string): boolean {
  if (!EXTERNAL_MARKERS.some((re) => re.test(text))) return false;
  return !WORK_REFERENCE.some((re) => re.test(text));
}

/** The model's raw candidate after light normalisation, before validation. */
export interface CandidateQuestion {
  id: string;
  family: QuestionFamily;
  kind: LegacyKind;
  criteria: CriterionKey[];
  bloom: BloomLevel;
  purpose: string;
  topic: string;
  question: string;
  sourceElementIds: string[];
  sourceQuote: string;
  expectedEvidence: string[];
  qualityAnswer: string;
  keyPoints: string[];
  followUps: string[];
  requiresExternalKnowledge: boolean;
  origin: PlannedQuestion["origin"];
}

export interface ValidationContext {
  map: DocumentMap;
  index: DocIndex;
  content: ContentMap;
  settings: PlannerSettings;
  /** Content tokens of the title, section titles and element labels. */
  keyTerms: Set<string>;
}

export function buildKeyTerms(map: DocumentMap, content: ContentMap, title: string): Set<string> {
  const out = contentTokens(title);
  for (const s of map.sections) if (s.kind === "body") for (const t of contentTokens(s.title)) out.add(t);
  for (const e of content.elements) for (const t of contentTokens(e.label)) out.add(t);
  for (const t of content.themes) for (const x of contentTokens(t)) out.add(x);
  return out;
}

function words(s: string): number {
  return (s.trim().match(/\S+/g) ?? []).length;
}

function issue(code: IssueCode, blocking: boolean, detail?: string): ValidationIssue {
  return detail ? { code, blocking, detail } : { code, blocking };
}

function clip(s: unknown, max: number): string {
  return typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

function list(v: unknown, max: number, itemMax = 240): string[] {
  return Array.isArray(v) ? v.map((x) => clip(x, itemMax)).filter(Boolean).slice(0, max) : [];
}

/** Light normalisation of one model-written question object. */
export function normalizeCandidate(raw: Record<string, unknown>, fallbackId: string, origin: PlannedQuestion["origin"]): CandidateQuestion {
  const family = (["content", "process", "critical"] as const).includes(raw.family as QuestionFamily) ? (raw.family as QuestionFamily) : "content";
  const kind = LEGACY_KINDS.includes(raw.kind as LegacyKind) ? (raw.kind as LegacyKind) : FAMILY_KINDS[family][0];
  const criteria = Array.isArray(raw.criteria) ? (raw.criteria.filter(isCriterionKey) as CriterionKey[]) : [];
  const bloom = BLOOM_LEVELS.includes(raw.bloom as BloomLevel) ? (raw.bloom as BloomLevel) : "understand";
  const id = typeof raw.id === "string" && /^[a-z0-9_-]{1,32}$/i.test(raw.id) ? raw.id : fallbackId;
  return {
    id,
    family,
    kind,
    criteria: [...new Set(criteria)],
    bloom,
    purpose: clip(raw.purpose, 300),
    topic: clip(raw.topic, 60),
    question: clip(raw.question, 600),
    sourceElementIds: list(raw.source_element_ids, 4, 40),
    sourceQuote: clip(raw.source_quote, 500),
    expectedEvidence: list(raw.expected_evidence, 5),
    qualityAnswer: clip(raw.quality_answer, 600),
    keyPoints: list(raw.key_points, 4),
    followUps: list(raw.follow_ups, 3, 300),
    requiresExternalKnowledge: raw.requires_external_knowledge === true,
    origin,
  };
}

function resolveSource(c: CandidateQuestion, ctx: ValidationContext): QuestionSource {
  const elements = c.sourceElementIds
    .map((id) => ctx.content.elements.find((e) => e.id === id))
    .filter((e): e is NonNullable<typeof e> => Boolean(e));
  const verifiedElement = elements.find((e) => e.quoteVerified);
  let quote = c.sourceQuote;
  let located = quote ? locateQuote(ctx.index, quote) : null;
  if ((!located || !located.found) && verifiedElement) {
    // The question cites a verified element; use its quote as the anchor.
    quote = verifiedElement.quote;
    located = locateQuote(ctx.index, quote);
  }
  const verified = Boolean(located?.found);
  const sectionId = verified ? located!.sectionId : (verifiedElement?.sectionId ?? elements[0]?.sectionId ?? null);
  const section = sectionById(ctx.map, sectionId);
  return {
    sectionId: section?.id ?? null,
    sectionTitle: section?.title ?? null,
    elementIds: elements.map((e) => e.id),
    quote: verified ? (located!.excerpt ?? quote) : quote,
    verified,
    page: verified ? located!.page : (verifiedElement?.page ?? null),
    position: verified ? located!.position : (section?.position ?? null),
    offset: verified ? located!.start : (verifiedElement?.offset ?? null),
  };
}

export function validateCandidate(
  c: CandidateQuestion,
  ctx: ValidationContext,
  accepted: PlannedQuestion[],
): PlannedQuestion {
  const issues: ValidationIssue[] = [];
  const s = ctx.settings;
  const lecturer = c.origin === "lecturer";
  const n = words(c.question);
  if (!c.question) issues.push(issue("empty_question", true));
  else if (n < VALIDATION_RULES.minWords) issues.push(issue("too_short", true));
  else if (n > VALIDATION_RULES.maxWords && !lecturer) issues.push(issue("too_long", true));

  // Rule 10: the rubric must justify the question.
  const active = activeCriteria(s.weights);
  const allowed = FAMILY_CRITERIA_ALLOWED[c.family];
  let criteria = c.criteria.filter((k) => active.includes(k) && allowed.includes(k));
  if (criteria.length === 0 && lecturer) {
    criteria = allowed.filter((k) => active.includes(k) && k !== "presentation").slice(0, 1);
  }
  if (criteria.filter((k) => k !== "presentation").length === 0 && !lecturer) {
    issues.push(issue("no_active_criteria", true, c.criteria.join(",")));
  }

  let kind = c.kind;
  if (!FAMILY_KINDS[c.family].includes(kind)) kind = FAMILY_KINDS[c.family][0];
  if (kind === "application" && !s.externalKnowledge.allowed) {
    if (lecturer) kind = "counter";
    else issues.push(issue("transfer_not_allowed", true));
  }

  // Rules 1, 2, 6: grounding in the submission.
  const source = resolveSource(c, ctx);
  const needsSource = c.family === "content" || c.family === "critical";
  if (needsSource && !source.verified && !lecturer) {
    issues.push(issue("source_unverified", true, c.sourceQuote.slice(0, 80)));
  }

  const qTokens = contentTokens(c.question);
  const workReferenced = WORK_REFERENCE.some((re) => re.test(c.question));

  // Rule 3: outside knowledge.
  if (c.requiresExternalKnowledge && !s.externalKnowledge.allowed && !lecturer) {
    issues.push(issue("external_knowledge", true));
  }
  const marker = EXTERNAL_MARKERS.find((re) => re.test(c.question));
  if (marker && !s.externalKnowledge.allowed && !lecturer) {
    issues.push(issue("external_knowledge_marker", !workReferenced, c.question.match(marker)?.[0]));
  }

  // Rule 7: specific to this work.
  if (!lecturer) {
    if (needsSource && source.verified) {
      const sourceTokens = contentTokens(source.quote);
      for (const id of source.elementIds) {
        const e = ctx.content.elements.find((x) => x.id === id);
        if (e) for (const t of contentTokens(`${e.label} ${e.summary}`)) sourceTokens.add(t);
      }
      if (source.sectionTitle) for (const t of contentTokens(source.sectionTitle)) sourceTokens.add(t);
      if (![...qTokens].some((t) => sourceTokens.has(t))) issues.push(issue("not_grounded_in_source", true));
    }
    if (c.family === "process") {
      const linked = source.verified || source.elementIds.length > 0;
      const shared = [...qTokens].some((t) => ctx.keyTerms.has(t));
      if (!linked && !shared) issues.push(issue("not_specific", true));
    }
  }

  // Rule 8: no repeats.
  for (const a of accepted) {
    if (jaccard(qTokens, contentTokens(a.question)) >= VALIDATION_RULES.duplicateJaccard) {
      issues.push(issue("duplicate", true, a.id));
      break;
    }
    if (a.family === c.family && source.elementIds.length > 0 && source.elementIds.some((id) => a.source.elementIds.includes(id))) {
      issues.push(issue("same_source", false, a.id));
      break;
    }
  }

  // Lecturer-excluded topics.
  for (const topic of s.excludedTopics) {
    const tt = contentTokens(topic);
    if (tt.size === 0) continue;
    let hit = 0;
    for (const t of tt) if (qTokens.has(t)) hit += 1;
    if (hit / tt.size >= VALIDATION_RULES.excludedTopicCoverage) {
      issues.push(issue("excluded_topic", true, topic.slice(0, 60)));
      break;
    }
  }

  // Soft: vocabulary that appears nowhere in the work may hide a false premise.
  if (!lecturer && c.family !== "process") {
    const novel = [...qTokens].filter((t) => !ctx.index.positions.has(t) && !isStopword(t));
    if (novel.length >= 3 && novel.length / Math.max(1, qTokens.size) > VALIDATION_RULES.unsupportedTermShare) {
      issues.push(issue("possible_unsupported_premise", false, novel.slice(0, 5).join(" ")));
    }
  }
  // Soft: a question that reads a long passage aloud.
  if (tokenize(c.question).length > 25 && locateQuote(ctx.index, c.question).found) {
    issues.push(issue("reveals_answer", false));
  }

  const blocking = issues.some((i) => i.blocking);
  return {
    id: c.id,
    topic: c.topic || (source.sectionTitle ?? "").slice(0, 40),
    kind,
    question: c.question,
    anchor: source.verified ? source.quote : "",
    key_points: c.keyPoints,
    follow_ups: c.followUps,
    recommended_seconds: VALIDATION_RULES.recommendedSeconds,
    family: c.family,
    criteria: criteria.length ? criteria : c.criteria,
    bloom: c.bloom,
    purpose: c.purpose,
    source,
    expected_evidence: c.expectedEvidence,
    quality_answer: c.qualityAnswer,
    requires_external_knowledge: c.requiresExternalKnowledge,
    origin: c.origin,
    validation: { status: blocking ? "rejected" : "accepted", issues },
  };
}

export interface JudgeVerdict {
  id: string;
  answerable_from_work: boolean;
  requires_outside_knowledge: boolean;
  specific_to_work: boolean;
  premise_supported: boolean;
  note: string;
}

/** Adds the semantic judge's findings. The judge can reject a question, never rescue one. */
export function applyJudgeVerdicts(questions: PlannedQuestion[], verdicts: JudgeVerdict[], settings: PlannerSettings): PlannedQuestion[] {
  const byId = new Map(verdicts.map((v) => [v.id, v]));
  return questions.map((q) => {
    if (q.validation.status === "rejected" || q.origin === "lecturer") return q;
    const v = byId.get(q.id);
    if (!v) return q;
    const add: ValidationIssue[] = [];
    if (v.requires_outside_knowledge && !settings.externalKnowledge.allowed) add.push(issue("judge_outside_knowledge", true, v.note.slice(0, 160)));
    if (!v.answerable_from_work && q.family !== "process") add.push(issue("judge_not_answerable", true, v.note.slice(0, 160)));
    if (!v.specific_to_work) add.push(issue("judge_generic", true, v.note.slice(0, 160)));
    if (!v.premise_supported) add.push(issue("judge_false_premise", true, v.note.slice(0, 160)));
    if (add.length === 0) return q;
    return { ...q, validation: { status: "rejected", issues: [...q.validation.issues, ...add] } };
  });
}

/** Issues the repair round can fix by rewriting the question against its section. */
export const REPAIRABLE: ReadonlySet<IssueCode> = new Set<IssueCode>([
  "source_unverified",
  "not_grounded_in_source",
  "not_specific",
  "external_knowledge",
  "external_knowledge_marker",
  "too_long",
  "transfer_not_allowed",
  "judge_outside_knowledge",
  "judge_generic",
  "judge_false_premise",
  "judge_not_answerable",
]);
