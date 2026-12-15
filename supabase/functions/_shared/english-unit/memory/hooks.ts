/**
 * The learning profile follows the assessments (`EuHooks`, wired in
 * `api/actions.ts`).
 *
 * After an evaluation and after a teacher's decision, the evidence of that
 * one answer is brought in line with what is in force for it now, and the
 * student's profile is computed again from all of her evidence. Both hooks
 * do exactly that: they read the state of the answer, not the event that
 * called them.
 *
 * Evidence rows are append-only. Bringing an answer in line writes a row for
 * each skill whose evidence changed (a new run, a fact a teacher corrected)
 * and a row of weight 0 for a skill that no longer has any (the teacher sent
 * the answer back, a new run gave no score). The profile reads only the
 * latest row of each answer and skill (`currentEvidence`), so nothing is
 * counted twice and nothing withdrawn counts. Running it again writes nothing.
 *
 * An answer gives evidence when its session is assessed (practice or a
 * simulation: learning mode never is), it was recorded, and its result in
 * force is a score. A zero is a rule of the exam, not a measure of a skill,
 * and an answer that waits for a person gives nothing until she decides.
 *
 * Evidence is dated when the student spoke (the answer's submission), so a
 * review made weeks later does not make an old answer look recent.
 *
 * The profile is a cache of the evidence: computed again in full every
 * time, so a write that raced another one is put right by the next.
 *
 * Nothing here is read by an evaluation, a score or a teacher's decision.
 */
import { modePolicy } from "../modes.ts";
import { buildSessionResult, latestReview } from "../results.ts";
import type { EuHooks } from "../services.ts";
import { duplicatePrimaryKey, type EuStore } from "../store.ts";
import type { EuLearningProfileRow, EuResponseRow, EuSessionRow, EuSkillEvidenceRow } from "../tables.ts";
import { PART_OF_RESPONSE } from "../types.ts";
import { measureWeight, measuredSkills } from "./evidence.ts";
import { chooseGoal, estimateSkills } from "./profile.ts";

type Basis = EuSkillEvidenceRow["basis"];

interface Wanted {
  level: number;
  weight: number;
  basis: Basis;
}

/**
 * Whether the set was new to her when she gave this answer: no other answer
 * of hers to the same set (any version of it) was submitted before, and no
 * earlier attempt of this answer exists. Relative to this answer, so an old
 * answer stays what it was when it is brought in line again later.
 */
async function wasNewToHer(store: EuStore, response: EuResponseRow): Promise<boolean> {
  const set = await store.get("eu_question_sets", response.question_set_id);
  const ids = set ? (await store.find("eu_question_sets", { where: { key: set.key } })).map((row) => row.id) : [];
  if (!ids.includes(response.question_set_id)) ids.push(response.question_set_id);
  const answers = await store.find("eu_responses", { where: { student_id: response.student_id }, anyOf: { column: "question_set_id", values: ids } });
  const at = response.submitted_at ?? response.created_at;
  return !answers.some(
    (other) =>
      other.id !== response.id &&
      ((other.session_id === response.session_id && other.response_key === response.response_key && other.attempt < response.attempt) ||
        (other.submitted_at !== null && other.submitted_at < at)),
  );
}

/** The evidence one answer should have now, by skill, and who decided that (for a row that withdraws). */
async function evidenceInForce(store: EuStore, session: EuSessionRow, response: EuResponseRow): Promise<{ wanted: Map<string, Wanted>; source: Basis["source"] }> {
  const wanted = new Map<string, Wanted>();
  if (!modePolicy(session.mode).assessed || response.availability !== "recorded") return { wanted, source: "evaluation" };
  const evaluation = response.current_evaluation_id ? await store.get("eu_evaluations", response.current_evaluation_id) : null;
  const reviews = await store.find("eu_reviews", { where: { response_id: response.id } });
  const last = latestReview(reviews, response.id);
  const review = evaluation && last && last.evaluation_id === evaluation.id ? last : null;
  const source: Basis["source"] = review ? "teacher_review" : "evaluation";
  if (!evaluation) return { wanted, source };
  // What is in force, by the one rule every screen uses.
  const result = buildSessionResult({ session, responses: [response], evaluations: [evaluation], reviews, contentApproved: () => true }).responses[0] ?? null;
  if (!result || result.score === null || result.score.status !== "scored") return { wanted, source };

  const assistance = response.assistance.level;
  const newQuestion = await wasNewToHer(store, response);
  const stated = result.source === "teacher" ? review : null;
  for (const measure of measuredSkills(PART_OF_RESPONSE[response.response_key], evaluation, stated)) {
    const weight = measureWeight({ mode: session.mode, assistance, audio: evaluation.audio.quality, stated: measure.stated });
    if (!(weight > 0)) continue;
    wanted.set(measure.skill, { level: measure.level, weight, basis: { source: measure.stated ? "teacher_review" : "evaluation", assistance, new_question: newQuestion } });
  }
  return { wanted, source };
}

function sameEvidence(row: EuSkillEvidenceRow, wanted: Wanted): boolean {
  return (
    Math.abs(row.level - wanted.level) < 1e-9 &&
    Math.abs(row.weight - wanted.weight) < 1e-9 &&
    row.basis.source === wanted.basis.source &&
    row.basis.assistance === wanted.basis.assistance &&
    row.basis.new_question === wanted.basis.new_question
  );
}

/** Brings one answer's evidence in line with what is in force for it. Returns the number of rows written. */
export async function syncAnswerEvidence(store: EuStore, session: EuSessionRow, response: EuResponseRow): Promise<number> {
  const { wanted, source } = await evidenceInForce(store, session, response);
  // In the order written: the last row of a skill is its current one.
  const rows = await store.find("eu_skill_evidence", { where: { response_id: response.id }, orderBy: "created_at" });
  const current = new Map<string, EuSkillEvidenceRow>();
  for (const row of rows) current.set(row.skill, row);
  const spokenAt = response.submitted_at ?? response.created_at;
  let written = 0;
  const write = async (skill: string, value: Wanted) => {
    await store.insert("eu_skill_evidence", {
      id: store.newId(),
      student_id: response.student_id,
      skill,
      session_id: response.session_id,
      response_id: response.id,
      level: value.level,
      weight: value.weight,
      basis: value.basis,
      created_at: spokenAt,
    });
    written += 1;
  };
  for (const [skill, value] of wanted) {
    const row = current.get(skill);
    if (row && sameEvidence(row, value)) continue;
    await write(skill, value);
  }
  for (const [skill, row] of current) {
    if (wanted.has(skill) || row.weight === 0) continue;
    await write(skill, { level: row.level, weight: 0, basis: { ...row.basis, source } });
  }
  return written;
}

/**
 * Computes a student's profile again from all of her evidence and the latest
 * feedback, and stores it. Returns null, and stores nothing, when there is
 * nothing to say and no profile yet.
 */
export async function refreshProfile(store: EuStore, studentId: string): Promise<EuLearningProfileRow | null> {
  const now = store.now();
  const [evidence, feedback, existing] = await Promise.all([
    store.find("eu_skill_evidence", { where: { student_id: studentId }, orderBy: "created_at" }),
    store.find("eu_feedback", { where: { student_id: studentId }, orderBy: "created_at", descending: true, limit: 1 }),
    store.get("eu_learning_profiles", studentId),
  ]);
  const skills = estimateSkills(evidence, now);
  const goal = chooseGoal(skills, feedback[0]?.next_action.skill ?? null);
  if (!existing && Object.keys(skills).length === 0 && goal === null) return null;
  const row: EuLearningProfileRow = { student_id: studentId, skills, goal, updated_at: now };
  if (existing) {
    await store.update("eu_learning_profiles", studentId, { skills, goal, updated_at: now });
    return row;
  }
  try {
    await store.insert("eu_learning_profiles", row);
  } catch (error) {
    // Another call stored the first profile meanwhile: this one is computed from at least as much.
    if (!duplicatePrimaryKey(error)) throw error;
    await store.update("eu_learning_profiles", studentId, { skills, goal, updated_at: now });
  }
  return row;
}

async function follow(store: EuStore, session: EuSessionRow, response: EuResponseRow): Promise<void> {
  // The hook's copy of the answer may be older than the store's.
  const fresh = (await store.get("eu_responses", response.id)) ?? response;
  await syncAnswerEvidence(store, session, fresh);
  await refreshProfile(store, fresh.student_id);
}

export const LEARNING_HOOKS: EuHooks = {
  afterEvaluation: async ({ store, session, response }) => {
    await follow(store, session, response);
  },
  afterReview: async ({ store, session, response }) => {
    await follow(store, session, response);
  },
};
