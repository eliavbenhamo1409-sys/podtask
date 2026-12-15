/**
 * Weight rules (spec §5):
 *   - six integer percentages, each 0..100, summing to exactly 100;
 *   - a criterion at 0 % takes no part in the grade and needs no question;
 *   - normalisation is explicit (the lecturer presses a button), never silent;
 *   - an assignment cannot be published unless the sum is 100.
 */
import { CRITERION_KEYS, type CriterionKey, type PresetKey, type Weights } from "./types.ts";
import { PRESETS } from "./presets.ts";

export const WEIGHT_TOTAL = 100;

export type WeightIssue =
  | { code: "missing"; criterion: CriterionKey }
  | { code: "not_integer"; criterion: CriterionKey }
  | { code: "out_of_range"; criterion: CriterionKey }
  | { code: "sum"; sum: number }
  | { code: "all_zero" };

export interface WeightValidation {
  ok: boolean;
  sum: number;
  issues: WeightIssue[];
}

export function sumWeights(w: Partial<Record<CriterionKey, number>>): number {
  let s = 0;
  for (const k of CRITERION_KEYS) {
    const v = w[k];
    if (typeof v === "number" && Number.isFinite(v)) s += v;
  }
  return Math.round(s * 1000) / 1000;
}

export function validateWeights(input: unknown): WeightValidation {
  const issues: WeightIssue[] = [];
  const w = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  for (const k of CRITERION_KEYS) {
    const v = w[k];
    if (typeof v !== "number" || !Number.isFinite(v)) {
      issues.push({ code: "missing", criterion: k });
      continue;
    }
    if (!Number.isInteger(v)) issues.push({ code: "not_integer", criterion: k });
    if (v < 0 || v > WEIGHT_TOTAL) issues.push({ code: "out_of_range", criterion: k });
  }
  const sum = sumWeights(w as Partial<Weights>);
  if (issues.length === 0) {
    if (sum === 0) issues.push({ code: "all_zero" });
    else if (sum !== WEIGHT_TOTAL) issues.push({ code: "sum", sum });
  }
  return { ok: issues.length === 0, sum, issues };
}

export function isValidWeights(input: unknown): input is Weights {
  return validateWeights(input).ok;
}

/**
 * Scales the weights to sum to 100 with integer values (largest remainder
 * method). Zeros stay zero; ties go to the criterion with the larger raw
 * value, then to the canonical criterion order, so the result is
 * deterministic. All-zero input returns all zeros (nothing to normalise).
 */
export function normalizeWeights(input: Partial<Record<CriterionKey, number>>): Weights {
  const raw: Weights = {
    knowledge: 0,
    understanding: 0,
    process: 0,
    critical_thinking: 0,
    reflection: 0,
    presentation: 0,
  };
  for (const k of CRITERION_KEYS) {
    const v = input[k];
    raw[k] = typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0;
  }
  const total = sumWeights(raw);
  if (total <= 0) return raw;
  const quotas = CRITERION_KEYS.map((k, order) => {
    const exact = (raw[k] / total) * WEIGHT_TOTAL;
    return { k, order, exact, floor: Math.floor(exact), frac: exact - Math.floor(exact), raw: raw[k] };
  });
  let assigned = quotas.reduce((s, q) => s + q.floor, 0);
  const byRemainder = [...quotas]
    .filter((q) => q.raw > 0)
    .sort((a, b) => b.frac - a.frac || b.raw - a.raw || a.order - b.order);
  const out = { ...raw };
  for (const q of quotas) out[q.k] = q.floor;
  let i = 0;
  while (assigned < WEIGHT_TOTAL && byRemainder.length > 0) {
    out[byRemainder[i % byRemainder.length].k] += 1;
    assigned += 1;
    i += 1;
  }
  return out;
}

export function activeCriteria(w: Partial<Record<CriterionKey, number>>): CriterionKey[] {
  return CRITERION_KEYS.filter((k) => (w[k] ?? 0) > 0);
}

export function weightsEqual(a: Partial<Weights>, b: Partial<Weights>): boolean {
  return CRITERION_KEYS.every((k) => (a[k] ?? 0) === (b[k] ?? 0));
}

/** The preset whose weights these are exactly, if any. */
export function matchingPreset(w: Partial<Weights>): PresetKey | null {
  const hit = PRESETS.find((p) => weightsEqual(p.weights, w));
  return hit ? hit.key : null;
}

/** True when the weights differ from the chosen preset's defaults. */
export function isCustomized(presetKey: PresetKey | null, w: Partial<Weights>, presetWeightsOf?: (k: PresetKey) => Weights): boolean {
  if (!presetKey) return true;
  const base = presetWeightsOf ? presetWeightsOf(presetKey) : PRESETS.find((p) => p.key === presetKey)?.weights;
  return !base || !weightsEqual(base, w);
}

/** Clamp one slider edit to an integer 0..100 without touching the others. */
export function setWeight(w: Weights, key: CriterionKey, value: number): Weights {
  const v = Math.max(0, Math.min(WEIGHT_TOTAL, Math.round(Number.isFinite(value) ? value : 0)));
  return { ...w, [key]: v };
}
