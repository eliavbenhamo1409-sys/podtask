/**
 * Coverage planning and selection (spec §7 "Coverage Planning").
 *
 * From the validated pool, choose the interview's questions so that:
 *   - the lecturer's mandatory questions are always asked;
 *   - each family gets the seats the rubric mix gives it (`mix.ts`);
 *   - content and critical questions sample the work representatively:
 *     the beginning, the middle and the end are each represented when the
 *     interview is long enough, and no single section takes more than its
 *     share (rules 4 and 5);
 *   - every active criterion is the target of at least one question;
 *   - the order is natural: an opening, the work in document order, the
 *     critical look, then process and reflection.
 *
 * Selection is deterministic for a given seed (the interview id), so a
 * reload never reshuffles, while different students get different subsets
 * of the same structure.
 */
import { QUESTION_FAMILIES, type CriterionKey, type QuestionFamily } from "../pedagogy/types.ts";
import type { QuestionMix } from "../pedagogy/mix.ts";
import { bodySections } from "./document-map.ts";
import type { CoverageReport, DocumentMap, PlannedQuestion, Position } from "./types.ts";

function hash32(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function jitter(seed: number, id: string): number {
  return (hash32(`${seed}:${id}`) % 1000) / 2000; // [0, 0.5)
}

interface State {
  selected: PlannedQuestion[];
  sectionUse: Map<string, number>;
  positions: Record<Position, number>;
  criteria: Map<CriterionKey, number>;
}

function addToState(st: State, q: PlannedQuestion): void {
  st.selected.push(q);
  if (q.source.sectionId) st.sectionUse.set(q.source.sectionId, (st.sectionUse.get(q.source.sectionId) ?? 0) + 1);
  if (q.source.position && q.family !== "process") st.positions[q.source.position] += 1;
  for (const k of q.criteria) st.criteria.set(k, (st.criteria.get(k) ?? 0) + 1);
}

export interface SelectionResult {
  selected: PlannedQuestion[];
  coverage: CoverageReport;
  warnings: string[];
}

export function selectQuestions(
  pool: PlannedQuestion[],
  map: DocumentMap,
  mix: QuestionMix,
  seed: number,
  importanceOf: (q: PlannedQuestion) => number = () => 1,
): SelectionResult {
  const warnings: string[] = [];
  const accepted = pool.filter((q) => q.validation.status === "accepted");
  const total = mix.total;
  const body = bodySections(map);
  const maxPerSection = Math.max(1, Math.ceil(total / Math.max(1, Math.min(body.length, total))));
  const st: State = {
    selected: [],
    sectionUse: new Map(),
    positions: { beginning: 0, middle: 0, end: 0 },
    criteria: new Map(),
  };

  // 1. Mandatory lecturer questions.
  for (const q of accepted.filter((x) => x.origin === "lecturer")) {
    if (st.selected.length >= total) {
      warnings.push("mandatory_questions_exceed_total");
      break;
    }
    addToState(st, q);
  }

  const remaining: Record<QuestionFamily, number> = { content: 0, process: 0, critical: 0 };
  for (const f of QUESTION_FAMILIES) {
    const used = st.selected.filter((q) => q.family === f).length;
    remaining[f] = Math.max(0, mix.families[f] - used);
  }
  // Seats taken by mandatory questions beyond their family's quota come out of the largest family.
  let overflow = st.selected.length - (total - QUESTION_FAMILIES.reduce((s, f) => s + remaining[f], 0));
  while (overflow > 0) {
    const f = [...QUESTION_FAMILIES].sort((a, b) => remaining[b] - remaining[a])[0];
    if (remaining[f] <= 0) break;
    remaining[f] -= 1;
    overflow -= 1;
  }

  const score = (q: PlannedQuestion): number => {
    let s = importanceOf(q);
    if (q.family !== "process" && q.source.position && st.positions[q.source.position] === 0) s += 3;
    if (q.source.sectionId) {
      const use = st.sectionUse.get(q.source.sectionId) ?? 0;
      s += use === 0 ? 2 : use >= maxPerSection ? -6 : -1;
    }
    for (const k of q.criteria) if (mix.mustTarget.includes(k) && !st.criteria.has(k)) s += 2;
    if (q.source.elementIds.length >= 2) s += 1;
    s -= 1.5 * q.validation.issues.filter((i) => !i.blocking).length;
    return s + jitter(seed, q.id);
  };

  const available = (f: QuestionFamily | null) =>
    accepted.filter((q) => !st.selected.includes(q) && q.origin !== "lecturer" && (f === null || q.family === f));

  // 2. Fill families, the one with most seats left first.
  for (;;) {
    const open = QUESTION_FAMILIES.filter((f) => remaining[f] > 0);
    if (open.length === 0 || st.selected.length >= total) break;
    const f = open.sort((a, b) => remaining[b] - remaining[a] || QUESTION_FAMILIES.indexOf(a) - QUESTION_FAMILIES.indexOf(b))[0];
    const candidates = available(f);
    if (candidates.length === 0) {
      warnings.push(`family_shortfall:${f}`);
      remaining[f] = 0;
      continue;
    }
    const best = candidates.reduce((a, b) => (score(b) > score(a) ? b : a));
    addToState(st, best);
    remaining[f] -= 1;
  }

  // 3. Seats left by short families go to the best remaining questions.
  while (st.selected.length < total) {
    const candidates = available(null);
    if (candidates.length === 0) break;
    addToState(st, candidates.reduce((a, b) => (score(b) > score(a) ? b : a)));
  }
  if (st.selected.length < total) warnings.push(`fewer_questions_than_requested:${st.selected.length}/${total}`);

  const selected = orderForInterview(st.selected);
  const coverage = coverageReport(selected, map, mix);
  if (coverage.mustTargetMissing.length) warnings.push(`criteria_not_targeted:${coverage.mustTargetMissing.join(",")}`);
  if (total >= 3 && body.length >= 3) {
    for (const p of ["beginning", "middle", "end"] as const) {
      if (coverage.positions[p] === 0 && selected.some((q) => q.family !== "process")) warnings.push(`position_not_covered:${p}`);
    }
  }
  return { selected, coverage, warnings };
}

const FAMILY_ORDER: Record<QuestionFamily, number> = { content: 0, critical: 1, process: 2 };

export function orderForInterview(qs: PlannedQuestion[]): PlannedQuestion[] {
  const opening = qs.filter((q) => q.kind === "opening").slice(0, 1);
  const rest = qs.filter((q) => !opening.includes(q));
  rest.sort((a, b) => {
    const ra = a.kind === "reflection" ? 1 : 0;
    const rb = b.kind === "reflection" ? 1 : 0;
    if (ra !== rb) return ra - rb;
    if (FAMILY_ORDER[a.family] !== FAMILY_ORDER[b.family]) return FAMILY_ORDER[a.family] - FAMILY_ORDER[b.family];
    return (a.source.offset ?? Number.MAX_SAFE_INTEGER) - (b.source.offset ?? Number.MAX_SAFE_INTEGER);
  });
  return [...opening, ...rest];
}

export function coverageReport(selected: PlannedQuestion[], map: DocumentMap, mix: QuestionMix): CoverageReport {
  const body = bodySections(map);
  const positions: Record<Position, number> = { beginning: 0, middle: 0, end: 0 };
  const sectionUse = new Map<string, number>();
  const criteriaTargeted: Partial<Record<CriterionKey, number>> = {};
  for (const q of selected) {
    if (q.source.position && q.family !== "process") positions[q.source.position] += 1;
    if (q.source.sectionId) sectionUse.set(q.source.sectionId, (sectionUse.get(q.source.sectionId) ?? 0) + 1);
    for (const k of q.criteria) criteriaTargeted[k] = (criteriaTargeted[k] ?? 0) + 1;
  }
  const grounded = selected.filter((q) => q.source.sectionId).length;
  const maxUse = Math.max(0, ...sectionUse.values());
  const families = {} as CoverageReport["families"];
  for (const f of QUESTION_FAMILIES) families[f] = { target: mix.families[f], actual: selected.filter((q) => q.family === f).length };
  return {
    bodySections: body.length,
    sectionsCovered: [...sectionUse.keys()],
    positions,
    maxSectionShare: grounded > 0 ? Math.round((maxUse / grounded) * 100) / 100 : 0,
    families,
    criteriaTargeted,
    mustTargetMissing: mix.mustTarget.filter((k) => !criteriaTargeted[k]),
  };
}
