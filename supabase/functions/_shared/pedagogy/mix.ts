/**
 * From rubric weights to an interview MIX (spec §6, §7 "Coverage Planning").
 *
 * A 40 % weight does not mean 40 % of the questions: one answer can carry
 * evidence for several criteria, and presentation is observed in every
 * answer. The mix therefore plans in three question FAMILIES:
 *
 *   content   <- knowledge + understanding   (questions about the work itself)
 *   process   <- process + reflection        (how it was made, what was learned)
 *   critical  <- critical_thinking           (positions, alternatives, limits,
 *                                             still anchored in the work)
 *
 * `presentation` is cross-cutting: it never drives a dedicated question.
 *
 * Allocation: the family shares are the weights of their criteria,
 * renormalised without the cross-cutting ones; seats are given by largest
 * remainder; every active family then gets at least one question when the
 * total allows it, taken from the family with the largest surplus over its
 * exact quota. With the "knowledge and understanding" preset and 10
 * questions this yields 7 content, 2 process, 1 critical, the starting
 * point the spec suggests.
 */
import {
  CRITERION_KEYS,
  QUESTION_FAMILIES,
  type CriterionKey,
  type QuestionFamily,
  type Weights,
} from "./types.ts";

export const FAMILY_CRITERIA: Readonly<Record<QuestionFamily, readonly CriterionKey[]>> = {
  content: ["knowledge", "understanding"],
  process: ["process", "reflection"],
  critical: ["critical_thinking"],
};

export const CROSS_CUTTING_CRITERIA: readonly CriterionKey[] = ["presentation"];

export function familyOfCriterion(key: CriterionKey): QuestionFamily | null {
  for (const f of QUESTION_FAMILIES) if (FAMILY_CRITERIA[f].includes(key)) return f;
  return null;
}

export interface QuestionMix {
  total: number;
  families: Record<QuestionFamily, number>;
  /** Exact (fractional) quota per family, for reporting. */
  quotas: Record<QuestionFamily, number>;
  /** Active criteria (weight > 0). */
  active: CriterionKey[];
  /** Active, non-cross-cutting criteria that must be the planned target of at least one question. */
  mustTarget: CriterionKey[];
  /** Active criteria observed across all answers rather than asked about. */
  crossCutting: CriterionKey[];
}

export const MIN_QUESTIONS = 3;
export const MAX_QUESTIONS = 10;

export function planQuestionMix(weights: Weights, requestedTotal: number): QuestionMix {
  const total = Math.max(MIN_QUESTIONS, Math.min(MAX_QUESTIONS, Math.round(requestedTotal)));
  const active = CRITERION_KEYS.filter((k) => (weights[k] ?? 0) > 0);
  const crossCutting = active.filter((k) => CROSS_CUTTING_CRITERIA.includes(k));

  const familyWeight: Record<QuestionFamily, number> = { content: 0, process: 0, critical: 0 };
  for (const f of QUESTION_FAMILIES) {
    for (const k of FAMILY_CRITERIA[f]) familyWeight[f] += Math.max(0, weights[k] ?? 0);
  }
  const driving = QUESTION_FAMILIES.reduce((s, f) => s + familyWeight[f], 0);

  const families: Record<QuestionFamily, number> = { content: 0, process: 0, critical: 0 };
  const quotas: Record<QuestionFamily, number> = { content: 0, process: 0, critical: 0 };
  if (driving <= 0) {
    // Only cross-cutting criteria are weighted: ask about the work itself.
    families.content = total;
    quotas.content = total;
    return { total, families, quotas, active, mustTarget: [], crossCutting };
  }

  const order = (f: QuestionFamily) => QUESTION_FAMILIES.indexOf(f);
  for (const f of QUESTION_FAMILIES) {
    quotas[f] = (familyWeight[f] / driving) * total;
    families[f] = Math.floor(quotas[f]);
  }
  let assigned = QUESTION_FAMILIES.reduce((s, f) => s + families[f], 0);
  const byRemainder = QUESTION_FAMILIES.filter((f) => familyWeight[f] > 0).sort(
    (a, b) =>
      quotas[b] - Math.floor(quotas[b]) - (quotas[a] - Math.floor(quotas[a])) ||
      familyWeight[b] - familyWeight[a] ||
      order(a) - order(b),
  );
  for (let i = 0; assigned < total && byRemainder.length > 0; i++) {
    families[byRemainder[i % byRemainder.length]] += 1;
    assigned += 1;
  }

  // At least one question per active family, when the total allows it.
  const activeFamilies = QUESTION_FAMILIES.filter((f) => familyWeight[f] > 0);
  if (total >= activeFamilies.length) {
    for (const f of activeFamilies) {
      if (families[f] > 0) continue;
      const donor = QUESTION_FAMILIES.filter((g) => families[g] >= 2).sort(
        (a, b) => families[b] - quotas[b] - (families[a] - quotas[a]) || order(a) - order(b),
      )[0];
      if (!donor) break;
      families[donor] -= 1;
      families[f] += 1;
    }
  }

  const mustTarget = active.filter((k) => {
    if (CROSS_CUTTING_CRITERIA.includes(k)) return false;
    const f = familyOfCriterion(k);
    return f !== null && families[f] > 0;
  });
  return { total, families, quotas, active, mustTarget, crossCutting };
}
