/**
 * The grounded interview planner (spec §7): document map -> content map ->
 * candidate questions -> validation (+ judge) -> one repair round ->
 * coverage-aware selection.
 *
 * The model is injected (`ModelCaller`), so the whole pipeline runs in tests
 * with a scripted model, and the edge function wires the real one.
 */
import { planQuestionMix, type QuestionMix } from "../pedagogy/mix.ts";
import { bodySections, sectionById } from "./document-map.ts";
import { indexDocument, locateQuote } from "./locate.ts";
import {
  CONTENT_MAP_SCHEMA,
  JUDGE_SCHEMA,
  QUESTIONS_SCHEMA,
  contentMapPrompt,
  fence,
  judgePrompt,
  questionsPrompt,
  repairPrompt,
  type ContentMapRaw,
  type QuestionsRaw,
} from "./prompts.ts";
import { selectQuestions } from "./select.ts";
import {
  REPAIRABLE,
  applyJudgeVerdicts,
  buildKeyTerms,
  normalizeCandidate,
  validateCandidate,
  type JudgeVerdict,
  type ValidationContext,
} from "./validate.ts";
import type {
  ContentElement,
  ContentMap,
  CoverageReport,
  DocumentMap,
  ElementType,
  PlannedQuestion,
  PlannerSettings,
  Section,
} from "./types.ts";

export const PLANNER_VERSION = "grounded-planner/v1";
export const MIN_PLANNED_QUESTIONS = 3;

export interface ModelCall {
  stage: "content_map" | "questions" | "repair" | "judge";
  system: string;
  user: string;
  schemaName: string;
  schema: Record<string, unknown>;
}
export type ModelCaller = <T>(call: ModelCall) => Promise<T>;

export class PlannerError extends Error {
  code: string;
  constructor(code: string) {
    super(code);
    this.code = code;
    this.name = "PlannerError";
  }
}

export interface GroundedPlan {
  version: string;
  questions: PlannedQuestion[];
  pool: PlannedQuestion[];
  content: ContentMap;
  coverage: CoverageReport;
  mix: QuestionMix;
  validation: {
    generated: number;
    accepted: number;
    rejected: number;
    repaired: number;
    judged: boolean;
    rejectedByIssue: Record<string, number>;
  };
  document: {
    source: DocumentMap["source"];
    quality: DocumentMap["quality"];
    chars: number;
    pages: number | null;
    bodySections: number;
    injectionSignals: number;
  };
  warnings: string[];
}

const ELEMENT_TYPES = new Set<ElementType>(["claim", "concept", "event", "character", "finding", "method", "decision", "source", "conclusion", "theme", "data", "other"]);

/** Groups of body sections for the reader, ~`budget` characters each, at most `maxGroups`. */
export function groupSections(sections: Section[], budget = 45_000, maxGroups = 6): Section[][] {
  const total = sections.reduce((s, x) => s + (x.end - x.start), 0);
  const size = Math.max(budget, Math.ceil(total / maxGroups));
  const groups: Section[][] = [];
  let cur: Section[] = [];
  let curChars = 0;
  for (const s of sections) {
    const len = s.end - s.start;
    if (cur.length && curChars + len > size) {
      groups.push(cur);
      cur = [];
      curChars = 0;
    }
    cur.push(s);
    curChars += len;
  }
  if (cur.length) groups.push(cur);
  return groups;
}

/** Up to `n` body sections spread evenly over the body, beginning to end. */
export function coverageTargets(sections: Section[], n: number): Section[] {
  if (sections.length <= n) return sections;
  const out: Section[] = [];
  for (let i = 0; i < n; i++) out.push(sections[Math.round((i * (sections.length - 1)) / Math.max(1, n - 1))]);
  return [...new Set(out)];
}

export async function planGroundedInterview(map: DocumentMap, settings: PlannerSettings, model: ModelCaller): Promise<GroundedPlan> {
  if (map.quality.status === "empty") throw new PlannerError("document_unreadable");
  const body = bodySections(map);
  if (body.length === 0) throw new PlannerError("document_unreadable");
  const index = indexDocument(map);
  const mix = planQuestionMix(settings.weights, settings.questionCount);
  const warnings: string[] = [];
  if (map.quality.status !== "good") warnings.push(`document_quality:${map.quality.status}`);
  if (map.injectionSignals.length) warnings.push("document_injection_suspected");

  // 1. Reader.
  const boundary = fence(settings.seed);
  const groups = groupSections(body);
  const readings = await Promise.all(
    groups.map((g) => {
      const p = contentMapPrompt(map, g, settings, boundary);
      return model<ContentMapRaw>({ stage: "content_map", system: p.system, user: p.user, schemaName: "content_map", schema: CONTENT_MAP_SCHEMA as unknown as Record<string, unknown> });
    }),
  );
  const sectionSummaries = new Map<string, string>();
  const elements: ContentElement[] = [];
  let dropped = 0;
  const relationsRaw: Array<{ from_label: string; to_label: string; type: string }> = [];
  for (const r of readings) {
    for (const s of r?.sections ?? []) if (s?.section_id && s.summary) sectionSummaries.set(s.section_id, String(s.summary).slice(0, 400));
    for (const e of r?.elements ?? []) {
      const quote = String(e?.quote ?? "").trim();
      const hit = quote ? locateQuote(index, quote) : null;
      if (!hit?.found) {
        dropped += 1;
        continue;
      }
      const section = sectionById(map, hit.sectionId) ?? sectionById(map, e.section_id);
      if (!section || section.kind !== "body") {
        dropped += 1;
        continue;
      }
      elements.push({
        id: `e${elements.length + 1}`,
        sectionId: section.id,
        type: ELEMENT_TYPES.has(e.type as ElementType) ? (e.type as ElementType) : "other",
        label: String(e.label ?? "").slice(0, 80),
        summary: String(e.summary ?? "").slice(0, 300),
        quote: hit.excerpt ?? quote,
        quoteVerified: true,
        page: hit.page,
        position: hit.position,
        offset: hit.start,
        importance: e.importance === 3 ? 3 : e.importance === 1 ? 1 : 2,
      });
    }
    relationsRaw.push(...(r?.relations ?? []));
  }
  if (elements.length === 0) throw new PlannerError("no_grounded_elements");
  const byLabel = new Map(elements.map((e) => [e.label.trim().toLowerCase(), e.id]));
  const relations = relationsRaw
    .map((r) => ({ from: byLabel.get(String(r.from_label).trim().toLowerCase()), to: byLabel.get(String(r.to_label).trim().toLowerCase()), type: String(r.type ?? "other").slice(0, 20) }))
    .filter((r): r is { from: string; to: string; type: string } => Boolean(r.from && r.to && r.from !== r.to));

  // 2. Writer.
  const poolSize = Math.max(12, mix.total * 2 + settings.mandatoryQuestions.length);
  const targets = coverageTargets(body, Math.min(body.length, Math.max(mix.families.content + mix.families.critical, 3) * 2));
  const qp = questionsPrompt({ map, settings, mix, elements, sectionSummaries, coverageTargets: targets, poolSize });
  const written = await model<QuestionsRaw>({ stage: "questions", system: qp.system, user: qp.user, schemaName: "interview_questions", schema: QUESTIONS_SCHEMA as unknown as Record<string, unknown> });

  const content: ContentMap = {
    productType: String(written?.product_type ?? settings.productType ?? "other").slice(0, 40),
    summary: String(written?.summary ?? "").slice(0, 1500),
    themes: Array.isArray(written?.themes) ? written.themes.map((t) => String(t).slice(0, 80)).slice(0, 8) : [],
    elements,
    relations,
    droppedElements: dropped,
  };
  const ctx: ValidationContext = { map, index, content, settings, keyTerms: buildKeyTerms(map, content, settings.title) };

  // Mandatory lecturer questions are kept verbatim whatever the model returned for them.
  const rawQuestions = Array.isArray(written?.questions) ? written.questions : [];
  const lecturerRaw = settings.mandatoryQuestions.map((text, i) => {
    const tagged = rawQuestions.find((q) => q && (q as Record<string, unknown>).id === `L${i + 1}`) ?? {};
    return normalizeCandidate({ ...(tagged as Record<string, unknown>), id: `L${i + 1}`, question: text }, `L${i + 1}`, "lecturer");
  });
  const generatedRaw = rawQuestions
    .filter((q) => !/^L\d+$/.test(String((q as Record<string, unknown>)?.id ?? "")))
    .map((q, i) => normalizeCandidate(q as Record<string, unknown>, `g${i + 1}`, "generated"));
  // Unique ids.
  const seen = new Set<string>();
  for (const c of [...lecturerRaw, ...generatedRaw]) {
    let id = c.id;
    let k = 1;
    while (seen.has(id)) id = `${c.id}_${k++}`;
    c.id = id;
    seen.add(id);
  }

  let pool: PlannedQuestion[] = [];
  const validateAll = (cands: typeof generatedRaw) => {
    for (const c of cands) pool.push(validateCandidate(c, ctx, pool.filter((p) => p.validation.status === "accepted")));
  };
  validateAll(lecturerRaw);
  validateAll(generatedRaw);

  // 3. Judge (fail-open: a judge outage keeps the deterministic verdicts).
  const judgeOn = settings.judge !== false;
  let judged = false;
  const runJudge = async (ids: Set<string>) => {
    const items = pool
      .filter((q) => ids.has(q.id) && q.validation.status === "accepted" && q.origin !== "lecturer")
      .map((q) => ({ id: q.id, family: q.family, question: q.question, quote: q.source.quote, sectionTitle: q.source.sectionTitle ?? "" }));
    if (items.length === 0) return;
    try {
      const jp = judgePrompt({ settings, summary: content.summary, items });
      const res = await model<{ verdicts: JudgeVerdict[] }>({ stage: "judge", system: jp.system, user: jp.user, schemaName: "question_judge", schema: JUDGE_SCHEMA as unknown as Record<string, unknown> });
      pool = applyJudgeVerdicts(pool, Array.isArray(res?.verdicts) ? res.verdicts : [], settings);
      judged = true;
    } catch {
      warnings.push("judge_unavailable");
    }
  };
  if (judgeOn) await runJudge(new Set(pool.map((q) => q.id)));

  // 4. One repair round when a family is short of good candidates.
  let repaired = 0;
  const acceptedIn = (f: string) => pool.filter((q) => q.validation.status === "accepted" && q.family === f).length;
  const shortFamilies = (["content", "process", "critical"] as const).filter((f) => acceptedIn(f) < mix.families[f] + (mix.families[f] > 0 ? 1 : 0));
  if (shortFamilies.length > 0) {
    const fixable = pool
      .filter(
        (q) =>
          q.origin === "generated" &&
          q.validation.status === "rejected" &&
          shortFamilies.includes(q.family) &&
          q.validation.issues.filter((i) => i.blocking).every((i) => REPAIRABLE.has(i.code)),
      )
      .slice(0, 8);
    if (fixable.length > 0) {
      const items = fixable.map((q) => {
        const section = sectionById(map, q.source.sectionId) ?? targets[0];
        return {
          id: q.id,
          family: q.family,
          question: q.question,
          issues: q.validation.issues.filter((i) => i.blocking).map((i) => i.code),
          sectionId: section?.id ?? null,
          sectionText: section ? map.text.slice(section.start, section.end) : "",
          elements: elements.filter((e) => e.sectionId === section?.id).slice(0, 6),
        };
      });
      try {
        const rp = repairPrompt({ settings, items, boundary });
        const res = await model<QuestionsRaw>({ stage: "repair", system: rp.system, user: rp.user, schemaName: "interview_questions", schema: QUESTIONS_SCHEMA as unknown as Record<string, unknown> });
        const fixed = (Array.isArray(res?.questions) ? res.questions : []).map((q, i) => normalizeCandidate(q as Record<string, unknown>, `r${i + 1}`, "repaired"));
        for (const c of fixed) {
          if (seen.has(c.id)) c.id = `${c.id}_r`;
          seen.add(c.id);
        }
        const before = pool.length;
        validateAll(fixed);
        repaired = pool.slice(before).filter((q) => q.validation.status === "accepted").length;
        if (judgeOn) await runJudge(new Set(pool.slice(before).map((q) => q.id)));
        repaired = pool.slice(before).filter((q) => q.validation.status === "accepted").length;
      } catch {
        warnings.push("repair_unavailable");
      }
    }
  }

  // 5. Selection.
  const importance = new Map(elements.map((e) => [e.id, e.importance]));
  const sel = selectQuestions(pool, map, mix, settings.seed, (q) => Math.max(1, ...q.source.elementIds.map((id) => importance.get(id) ?? 1)));
  warnings.push(...sel.warnings);
  if (sel.selected.length < MIN_PLANNED_QUESTIONS) throw new PlannerError("insufficient_grounded_questions");

  const rejectedByIssue: Record<string, number> = {};
  for (const q of pool) {
    if (q.validation.status !== "rejected") continue;
    for (const i of q.validation.issues) if (i.blocking) rejectedByIssue[i.code] = (rejectedByIssue[i.code] ?? 0) + 1;
  }
  return {
    version: PLANNER_VERSION,
    questions: sel.selected,
    pool,
    content,
    coverage: sel.coverage,
    mix,
    validation: {
      generated: pool.filter((q) => q.origin !== "lecturer").length,
      accepted: pool.filter((q) => q.validation.status === "accepted").length,
      rejected: pool.filter((q) => q.validation.status === "rejected").length,
      repaired,
      judged,
      rejectedByIssue,
    },
    document: {
      source: map.source,
      quality: map.quality,
      chars: map.stats.chars,
      pages: map.stats.pages,
      bodySections: map.stats.bodySections,
      injectionSignals: map.injectionSignals.length,
    },
    warnings,
  };
}
