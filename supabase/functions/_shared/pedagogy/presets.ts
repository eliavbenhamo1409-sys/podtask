/**
 * The three pedagogical focus templates (spec §5) and their default weights.
 *
 * These weights are initial PRODUCT decisions for pedagogical validation,
 * not official Ministry of Education weights. A Super Admin can change the
 * defaults (system setting `pedagogy_presets`); published assignments keep
 * the snapshot they were published with.
 */
import type { PresetDefinition, PresetKey, Weights } from "./types.ts";

export const PRESET_VERSION = "presets-v1";

export const PRESETS: readonly PresetDefinition[] = [
  {
    key: "knowledge_understanding",
    label: { he: "ידע והבנה", en: "Knowledge and understanding" },
    description: {
      he: "מיקוד בבקיאות בתוצר ובהבנה מעמיקה של תוכנו.",
      en: "Focus on command of the product and a deep understanding of its content.",
    },
    suitedFor: {
      he: "עבודות עיוניות, ספרים, יצירות ספרותיות ועבודות סיכום.",
      en: "Theoretical papers, books, literary works and summary papers.",
    },
    icon: "book",
    weights: {
      knowledge: 30,
      understanding: 40,
      process: 10,
      critical_thinking: 10,
      reflection: 5,
      presentation: 5,
    },
  },
  {
    key: "learning_process",
    label: { he: "תהליך הלמידה", en: "Learning process" },
    description: {
      he: "מיקוד בתהליך יצירת התוצר, במעורבות האישית ובהתפתחות הלומד.",
      en: "Focus on how the product was made, personal engagement and the learner's growth.",
    },
    suitedFor: {
      he: "עבודות חקר, פרויקטים, תלקיטים ומטלות ביצוע.",
      en: "Research projects, projects, portfolios and performance tasks.",
    },
    icon: "route",
    weights: {
      knowledge: 15,
      understanding: 20,
      process: 40,
      critical_thinking: 5,
      reflection: 20,
      presentation: 0,
    },
  },
  {
    key: "higher_order",
    label: { he: "חשיבה מסדר גבוה", en: "Higher-order thinking" },
    description: {
      he: "מיקוד בניתוח, הנמקה, חשיבה ביקורתית, בחינת חלופות וקול אישי.",
      en: "Focus on analysis, reasoning, critical thinking, weighing alternatives and personal voice.",
    },
    suitedFor: {
      he: "עבודות עמ\"ר, עבודות חקר ומטלות מורכבות.",
      en: "Values-engagement-relevance (OMER) tasks, research papers and complex assignments.",
    },
    icon: "spark",
    weights: {
      knowledge: 10,
      understanding: 25,
      process: 10,
      critical_thinking: 40,
      reflection: 15,
      presentation: 0,
    },
  },
];

export const DEFAULT_PRESET: PresetKey = "knowledge_understanding";

export function presetDefinition(key: PresetKey): PresetDefinition {
  const p = PRESETS.find((x) => x.key === key);
  if (!p) throw new Error(`unknown_preset:${key}`);
  return p;
}

export function isPresetKey(value: unknown): value is PresetKey {
  return typeof value === "string" && PRESETS.some((p) => p.key === value);
}

/**
 * The preset weights, optionally overridden by the system setting
 * `pedagogy_presets` (shape: { [presetKey]: { weights: Weights } }). An
 * override that is not a valid rubric is ignored, so a bad setting can never
 * produce an assignment whose weights do not sum to 100.
 */
export function presetWeights(key: PresetKey, overrides?: unknown, validate?: (w: unknown) => boolean): Weights {
  const base = presetDefinition(key).weights;
  if (overrides && typeof overrides === "object") {
    const entry = (overrides as Record<string, unknown>)[key];
    const w = entry && typeof entry === "object" ? (entry as Record<string, unknown>).weights : undefined;
    if (w && (!validate || validate(w))) return { ...(w as Weights) };
  }
  return { ...base };
}
