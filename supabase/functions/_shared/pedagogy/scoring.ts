/**
 * Evidence-based, deterministic scoring (spec §19).
 *
 * The model never computes the grade and never sees the weights' arithmetic.
 * It returns per-question JUDGMENTS: for each criterion, whether the answer
 * carries evidence for it at all, a level on the criterion's scale and the
 * student's own words as quotes (verified against the transcript elsewhere).
 * This module turns judgments into criterion results and one weighted score.
 *
 * Policies, stated once so they are auditable (all await pedagogical
 * validation, see docs/platform/PEDAGOGY.md):
 *   - A criterion is SUFFICIENTLY evidenced when at least
 *     `minVerifiedJudgments` judgments with evidence carry a quote that was
 *     found in the student's own words. Unverified evidence makes it LIMITED;
 *     no evidence makes it INSUFFICIENT. Neither is ever turned into a zero.
 *   - A wrong answer is evidence (a low level), not missing evidence: the
 *     evaluator separates `evidence: "present", level: 0..1` from
 *     `evidence: "absent"`.
 *   - Skipped or unanswered questions yield no judgments. They lower coverage
 *     and can leave a criterion insufficient; they are not scored as 0
 *     (unlike the legacy v2 engine, which counts them as 0 for knowledge).
 *   - Answers to host questions that were outside the assessment scope are
 *     excluded (`excluded: true`), so an off-scope question can never cost the
 *     student points.
 *   - Level -> score is linear: level / 4 * 100. Judgments from questions that
 *     targeted the criterion weigh 1, incidental ones 0.5.
 *   - The overall score is the weight-weighted mean over SUFFICIENT criteria
 *     only. When an active criterion is not sufficient the result is
 *     `partial`, says which share of the rubric weight it rests on and always
 *     requires human review; it must never be presented as a final grade.
 */
import { CRITERION_KEYS, type CriterionKey, type RubricSnapshot, type Weights } from "./types.ts";

export const SCORING_VERSION = "pedagogy-scoring/v1";

export const SCORING_RULES = {
  targetedWeight: 1,
  incidentalWeight: 0.5,
  minVerifiedJudgments: 1,
  /** A criterion with at least this weight backed by one judgment only is low confidence. */
  highWeightThreshold: 30,
  levelMax: 4,
} as const;

export type EvidenceStatus = "sufficient" | "limited" | "insufficient";
export type ResultConfidence = "high" | "medium" | "low" | "none";

export interface JudgmentQuote {
  text: string;
  verified: boolean;
}

export interface CriterionJudgment {
  questionId: string;
  criterion: CriterionKey;
  /** The question was planned to gather evidence for this criterion. */
  targeted: boolean;
  evidence: "present" | "absent";
  /** 0..4 when evidence is present (0 = the evidence shows no command of it). */
  level: number | null;
  quotes: JudgmentQuote[];
  rationale?: string;
  strengths?: string[];
  improvements?: string[];
  /** Answer to an off-scope host question: never counted. */
  excluded?: boolean;
}

export interface CriterionResult {
  key: CriterionKey;
  weight: number;
  active: boolean;
  status: EvidenceStatus;
  /** 0..100 from verified judgments only; null unless sufficient. */
  score: number | null;
  /** 0..100 from every judgment with evidence, verified or not; for the reviewer only. */
  provisionalScore: number | null;
  /** Mean level 0..4 (one decimal) behind `score`, or behind `provisionalScore` when limited. */
  level: number | null;
  judgments: number;
  verifiedJudgments: number;
  questionIds: string[];
  evidence: Array<{ questionId: string; text: string; verified: boolean }>;
  rationales: Array<{ questionId: string; text: string }>;
  strengths: string[];
  improvements: string[];
  confidence: ResultConfidence;
}

export type OverallStatus = "complete" | "partial" | "insufficient";

export interface AssessmentOutcome {
  scoringVersion: string;
  criteria: CriterionResult[];
  overall: {
    /** Weighted mean over sufficient criteria; null when none is sufficient. */
    score: number | null;
    status: OverallStatus;
    /** Share of the rubric weight (0..100) that the score rests on. */
    assessedWeight: number;
    /** Active criteria that are not sufficiently evidenced. */
    missing: CriterionKey[];
  };
  requiresHumanReview: boolean;
  reviewReasons: string[];
}

function clampLevel(n: unknown): number | null {
  if (typeof n !== "number" || !Number.isFinite(n)) return null;
  return Math.max(0, Math.min(SCORING_RULES.levelMax, n));
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function weightedMeanLevel(js: CriterionJudgment[]): number | null {
  let num = 0;
  let den = 0;
  for (const j of js) {
    const level = clampLevel(j.level);
    if (level === null) continue;
    const w = j.targeted ? SCORING_RULES.targetedWeight : SCORING_RULES.incidentalWeight;
    num += w * level;
    den += w;
  }
  return den > 0 ? num / den : null;
}

function toScore(level: number | null): number | null {
  return level === null ? null : Math.round((level / SCORING_RULES.levelMax) * 100);
}

function uniq(list: string[], max: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of list) {
    const s = (raw ?? "").trim();
    if (!s) continue;
    const key = s.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(s);
    if (out.length >= max) break;
  }
  return out;
}

export function weightsOf(rubric: RubricSnapshot | Weights): Weights {
  if ((rubric as RubricSnapshot).schema === "pedagogy-rubric/v1") {
    const out = {} as Weights;
    for (const k of CRITERION_KEYS) out[k] = 0;
    for (const c of (rubric as RubricSnapshot).criteria) out[c.key] = c.weight;
    return out;
  }
  return rubric as Weights;
}

export function aggregateCriterion(key: CriterionKey, weight: number, all: CriterionJudgment[]): CriterionResult {
  const mine = all.filter((j) => j.criterion === key && !j.excluded);
  const present = mine.filter((j) => j.evidence === "present" && clampLevel(j.level) !== null);
  const verified = present.filter((j) => j.quotes.some((q) => q.verified));
  const active = weight > 0;

  let status: EvidenceStatus;
  if (verified.length >= SCORING_RULES.minVerifiedJudgments) status = "sufficient";
  else if (present.length > 0) status = "limited";
  else status = "insufficient";

  const verifiedLevel = weightedMeanLevel(verified);
  const presentLevel = weightedMeanLevel(present);
  const score = status === "sufficient" ? toScore(verifiedLevel) : null;
  const provisionalScore = toScore(presentLevel);
  const level =
    status === "sufficient" && verifiedLevel !== null
      ? round1(verifiedLevel)
      : presentLevel !== null
        ? round1(presentLevel)
        : null;

  let confidence: ResultConfidence;
  if (status !== "sufficient") confidence = "none";
  else if (verified.length === 1 && weight >= SCORING_RULES.highWeightThreshold) confidence = "low";
  else if (verified.length === 1 || verified.every((j) => !j.targeted)) confidence = "medium";
  else confidence = "high";

  const evidence = present
    .flatMap((j) => j.quotes.map((q) => ({ questionId: j.questionId, text: q.text.trim(), verified: q.verified })))
    .filter((e) => e.text.length > 0)
    .sort((a, b) => Number(b.verified) - Number(a.verified))
    .slice(0, 8);

  return {
    key,
    weight,
    active,
    status,
    score,
    provisionalScore,
    level,
    judgments: present.length,
    verifiedJudgments: verified.length,
    questionIds: [...new Set(present.map((j) => j.questionId))],
    evidence,
    rationales: present
      .filter((j) => (j.rationale ?? "").trim())
      .map((j) => ({ questionId: j.questionId, text: (j.rationale ?? "").trim() }))
      .slice(0, 6),
    strengths: uniq(present.flatMap((j) => j.strengths ?? []), 4),
    improvements: uniq(present.flatMap((j) => j.improvements ?? []), 4),
    confidence,
  };
}

export function aggregateAssessment(rubric: RubricSnapshot | Weights, judgments: CriterionJudgment[]): AssessmentOutcome {
  const weights = weightsOf(rubric);
  const criteria = CRITERION_KEYS.map((k) => aggregateCriterion(k, weights[k] ?? 0, judgments));
  const active = criteria.filter((c) => c.active);
  const sufficient = active.filter((c) => c.status === "sufficient" && c.score !== null);
  const missing = active.filter((c) => c.status !== "sufficient").map((c) => c.key);

  const totalWeight = active.reduce((s, c) => s + c.weight, 0);
  const assessedWeightRaw = sufficient.reduce((s, c) => s + c.weight, 0);
  const score =
    assessedWeightRaw > 0
      ? Math.round(sufficient.reduce((s, c) => s + c.weight * (c.score as number), 0) / assessedWeightRaw)
      : null;
  const assessedWeight = totalWeight > 0 ? Math.round((assessedWeightRaw / totalWeight) * 100) : 0;

  let status: OverallStatus;
  if (sufficient.length === 0) status = "insufficient";
  else if (missing.length > 0) status = "partial";
  else status = "complete";

  const reviewReasons: string[] = [];
  if (status === "insufficient") reviewReasons.push("no_sufficient_evidence");
  for (const k of missing) reviewReasons.push(`insufficient_evidence:${k}`);
  if (active.some((c) => c.status === "sufficient" && c.confidence === "low")) reviewReasons.push("low_confidence_criterion");
  if (judgments.some((j) => j.excluded)) reviewReasons.push("off_scope_questions_excluded");

  return {
    scoringVersion: SCORING_VERSION,
    criteria,
    overall: { score, status, assessedWeight, missing },
    requiresHumanReview: status !== "complete" || reviewReasons.length > 0,
    reviewReasons,
  };
}
