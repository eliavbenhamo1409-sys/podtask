/**
 * Building and reading the immutable rubric snapshot an assignment is
 * published with (spec §5 "keep a fixed version of the rubric in every
 * published assignment", §9 "changes after publication are versioned").
 */
import { CRITERION_KEYS, type CriterionKey, type PresetKey, type RubricCriterionConfig, type RubricSnapshot, type Weights } from "./types.ts";
import { isPresetKey, PRESET_VERSION } from "./presets.ts";
import { isCustomized, validateWeights } from "./weights.ts";

export const ENGINE_VERSION = "pedagogy-engine/v1";

export const SNAPSHOT_LIMITS = {
  descriptorChars: 400,
  notesChars: 600,
} as const;

export interface RubricInput {
  presetKey: PresetKey | null;
  weights: Weights;
  /** Optional lecturer-written descriptors / notes per criterion. */
  details?: Partial<Record<CriterionKey, { descriptors?: Partial<Record<"1" | "2" | "3" | "4", string>>; notes?: string }>>;
  /** Preset weights in force (system setting), to decide `customized`. */
  presetWeightsOf?: (k: PresetKey) => Weights;
}

export class RubricError extends Error {
  code: string;
  constructor(code: string) {
    super(code);
    this.code = code;
    this.name = "RubricError";
  }
}

function clip(s: unknown, max: number): string | undefined {
  if (typeof s !== "string") return undefined;
  const t = s.replace(/\s+/g, " ").trim();
  return t ? t.slice(0, max) : undefined;
}

export function buildRubricSnapshot(input: RubricInput): RubricSnapshot {
  const v = validateWeights(input.weights);
  if (!v.ok) throw new RubricError(v.issues[0]?.code === "sum" ? "weights_sum_not_100" : "weights_invalid");
  const criteria: RubricCriterionConfig[] = CRITERION_KEYS.map((key) => {
    const d = input.details?.[key];
    const cfg: RubricCriterionConfig = { key, weight: input.weights[key] };
    if (d?.descriptors) {
      const out: Partial<Record<"1" | "2" | "3" | "4", string>> = {};
      for (const lvl of ["1", "2", "3", "4"] as const) {
        const t = clip(d.descriptors[lvl], SNAPSHOT_LIMITS.descriptorChars);
        if (t) out[lvl] = t;
      }
      if (Object.keys(out).length) cfg.descriptors = out;
    }
    const notes = clip(d?.notes, SNAPSHOT_LIMITS.notesChars);
    if (notes) cfg.notes = notes;
    return cfg;
  });
  const presetKey = input.presetKey && isPresetKey(input.presetKey) ? input.presetKey : null;
  return {
    schema: "pedagogy-rubric/v1",
    engineVersion: ENGINE_VERSION,
    presetKey,
    presetVersion: PRESET_VERSION,
    customized: isCustomized(presetKey, input.weights, input.presetWeightsOf) || criteria.some((c) => c.descriptors || c.notes),
    criteria,
  };
}

/** Tolerant reader for a snapshot stored as jsonb. Returns null when it is not a valid rubric. */
export function parseRubricSnapshot(value: unknown): RubricSnapshot | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (v.schema !== "pedagogy-rubric/v1" || !Array.isArray(v.criteria)) return null;
  const weights = {} as Weights;
  for (const k of CRITERION_KEYS) weights[k] = 0;
  const criteria: RubricCriterionConfig[] = [];
  for (const raw of v.criteria) {
    if (!raw || typeof raw !== "object") continue;
    const c = raw as Record<string, unknown>;
    const key = c.key as CriterionKey;
    if (!CRITERION_KEYS.includes(key)) continue;
    const weight = typeof c.weight === "number" ? c.weight : 0;
    weights[key] = weight;
    const cfg: RubricCriterionConfig = { key, weight };
    if (c.descriptors && typeof c.descriptors === "object") cfg.descriptors = c.descriptors as RubricCriterionConfig["descriptors"];
    if (typeof c.notes === "string") cfg.notes = c.notes;
    criteria.push(cfg);
  }
  if (!validateWeights(weights).ok) return null;
  return {
    schema: "pedagogy-rubric/v1",
    engineVersion: typeof v.engineVersion === "string" ? v.engineVersion : ENGINE_VERSION,
    presetKey: isPresetKey(v.presetKey) ? v.presetKey : null,
    presetVersion: typeof v.presetVersion === "string" ? v.presetVersion : PRESET_VERSION,
    customized: Boolean(v.customized),
    criteria,
  };
}

export function snapshotWeights(s: RubricSnapshot): Weights {
  const out = {} as Weights;
  for (const k of CRITERION_KEYS) out[k] = 0;
  for (const c of s.criteria) out[c.key] = c.weight;
  return out;
}
