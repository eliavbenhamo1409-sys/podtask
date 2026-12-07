/**
 * The personal learning profile: what the accumulated evidence says about
 * each learner skill, and the one goal the next practice works on.
 *
 * Rules this file holds (specification, "Personal Learning Memory"):
 *  - Nothing is concluded from a single session. A skill gets an estimate
 *    only on evidence from several sessions and enough total weight; until
 *    then it has none, and screens show no level for it.
 *  - Evidence counts by its quality: how independent the answer was, whether
 *    the question was new to the student, and how recent it is.
 *  - One main goal, at most two secondary ones.
 *  - The profile is for learning only. Nothing here is ever read by the
 *    evaluation pipeline (`evaluation/*` imports nothing from `memory/`).
 *
 * A level is a word ("building", "steady", "strong"), never a number: the
 * estimates below never reach a screen as figures.
 */
import type { EvidenceLevel } from "../api/types.ts";
import type { EuLearningProfileRow, EuSkillEvidenceRow, IsoTime, SessionGoal, SkillEstimate } from "../tables.ts";
import type { ExamPart } from "../types.ts";
import { goalFor, LEARNER_SKILLS, learnerSkill, skillsForPart } from "./skills.ts";

/** Product thresholds. They are ours, not the Ministry's, and are listed for confirmation in the docs. */
export const EVIDENCE_RULES = {
  /** A skill is estimated only on evidence from at least this many sessions... */
  minSessions: 3,
  /** ...whose weights add up to at least this much. */
  minSupport: 2,
  /** A part's level is named only when at least this many of its skills have an estimate. */
  minSkillsForPart: 2,
  /** Estimates at or above these are "steady" and "strong". Below: "building". */
  steadyFrom: 0.5,
  strongFrom: 0.75,
  /** Evidence loses half of its weight after this many days. */
  halfLifeDays: 45,
  /** Evidence on a question the student has answered before counts this much of its weight. */
  repeatedQuestionFactor: 0.5,
  needsConfirmation: true,
} as const;

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * The evidence in force. Rows are append-only: for each answer and skill
 * only the latest row counts (a later row replaces an earlier one, and a
 * row of weight 0 withdraws it). Evidence that belongs to no answer stands
 * on its own. "Latest" is by `created_at`, then by the order the rows come
 * in, which is the order they were written (`orderBy` keeps it for ties).
 */
export function currentEvidence(rows: readonly EuSkillEvidenceRow[]): EuSkillEvidenceRow[] {
  const ordered = rows.map((row, index) => ({ row, index })).sort((a, b) => (a.row.created_at < b.row.created_at ? -1 : a.row.created_at > b.row.created_at ? 1 : a.index - b.index));
  const loose: EuSkillEvidenceRow[] = [];
  const latest = new Map<string, EuSkillEvidenceRow>();
  for (const { row } of ordered) {
    if (row.response_id === null) loose.push(row);
    else latest.set(`${row.response_id} ${row.skill}`, row);
  }
  return [...loose, ...latest.values()];
}

/** The estimate of one skill from its current evidence (`currentEvidence`), as of `now`. */
export function estimateSkill(rows: readonly EuSkillEvidenceRow[], now: IsoTime): SkillEstimate {
  const nowMs = Date.parse(now);
  const sessions = new Set<string>();
  let sum = 0;
  let support = 0;
  let updated: IsoTime | null = null;
  for (const row of rows) {
    const ageDays = Math.max(0, (nowMs - Date.parse(row.created_at)) / 86_400_000);
    const weight = row.weight * (row.basis.new_question ? 1 : EVIDENCE_RULES.repeatedQuestionFactor) * Math.pow(0.5, ageDays / EVIDENCE_RULES.halfLifeDays);
    if (!(weight > 0)) continue;
    sum += Math.min(1, Math.max(0, row.level)) * weight;
    support += weight;
    sessions.add(row.session_id);
    if (updated === null || row.created_at > updated) updated = row.created_at;
  }
  const enough = sessions.size >= EVIDENCE_RULES.minSessions && support >= EVIDENCE_RULES.minSupport;
  return { estimate: enough ? round2(sum / support) : null, support: round2(support), sessions: sessions.size, updated_at: updated };
}

/** Every skill's estimate from all of a student's evidence rows, withdrawn and replaced ones included. */
export function estimateSkills(rows: readonly EuSkillEvidenceRow[], now: IsoTime): Record<string, SkillEstimate> {
  const bySkill = new Map<string, EuSkillEvidenceRow[]>();
  for (const row of currentEvidence(rows)) {
    if (!learnerSkill(row.skill)) continue;
    const list = bySkill.get(row.skill);
    if (list) list.push(row);
    else bySkill.set(row.skill, [row]);
  }
  const out: Record<string, SkillEstimate> = {};
  for (const skill of LEARNER_SKILLS) {
    const own = bySkill.get(skill.id);
    if (own) out[skill.id] = estimateSkill(own, now);
  }
  return out;
}

/** The word for an estimate. Null when there is none. */
export function evidenceLevel(estimate: number | null | undefined): EvidenceLevel | null {
  if (estimate === null || estimate === undefined) return null;
  if (estimate >= EVIDENCE_RULES.strongFrom) return "strong";
  if (estimate >= EVIDENCE_RULES.steadyFrom) return "steady";
  return "building";
}

export function skillLevel(profile: Pick<EuLearningProfileRow, "skills"> | null, skill: string): EvidenceLevel | null {
  return evidenceLevel(profile?.skills[skill]?.estimate);
}

/** The level of an exam part: the mean of its skills that have an estimate, when enough of them do. */
export function partLevel(profile: Pick<EuLearningProfileRow, "skills"> | null, part: ExamPart): EvidenceLevel | null {
  if (!profile) return null;
  const estimates: number[] = [];
  for (const skill of skillsForPart(part)) {
    const estimate = profile.skills[skill.id]?.estimate;
    if (typeof estimate === "number") estimates.push(estimate);
  }
  if (estimates.length < EVIDENCE_RULES.minSkillsForPart) return null;
  return evidenceLevel(estimates.reduce((a, b) => a + b, 0) / estimates.length);
}

/**
 * The goal of the next practice: the estimated skill with the most room to
 * grow, and up to two more that are still "building". A skill the evidence
 * shows "strong" is never the goal: when every estimated skill is strong (or
 * none has an estimate yet), the skill the latest feedback pointed at (it
 * rests on one assessed answer, which is evidence, though not yet a
 * pattern), unless the evidence already shows that one strong too. With
 * neither there is no goal, and screens say nothing about one.
 */
export function chooseGoal(skills: Readonly<Record<string, SkillEstimate>>, latestFeedbackSkill: string | null): SessionGoal | null {
  const open = LEARNER_SKILLS.map((skill) => ({ id: skill.id, estimate: skills[skill.id]?.estimate ?? null })).filter(
    (entry): entry is { id: (typeof LEARNER_SKILLS)[number]["id"]; estimate: number } => entry.estimate !== null && entry.estimate < EVIDENCE_RULES.strongFrom,
  );
  if (open.length > 0) {
    // A stable sort keeps the catalogue's order between equal estimates.
    const ordered = [...open].sort((a, b) => a.estimate - b.estimate);
    const secondary = ordered
      .slice(1)
      .filter((entry) => entry.estimate < EVIDENCE_RULES.steadyFrom)
      .slice(0, 2)
      .map((entry) => entry.id);
    return goalFor(ordered[0].id, secondary);
  }
  const shownStrong = (id: string) => (skills[id]?.estimate ?? -1) >= EVIDENCE_RULES.strongFrom;
  if (latestFeedbackSkill !== null && learnerSkill(latestFeedbackSkill) && !shownStrong(latestFeedbackSkill)) return goalFor(latestFeedbackSkill);
  return null;
}
