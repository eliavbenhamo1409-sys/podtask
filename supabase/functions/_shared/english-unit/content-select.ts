/**
 * Which content a session may be built from, for a student's level and a
 * mode. One place, used by the session builder, the home and practice
 * screens (is this part available?) and the content screens (can a
 * simulation be built yet?).
 */
import { isApproved, questionSetUsable, videoUsable } from "./content-rules.ts";
import type { EuStore } from "./store.ts";
import type { EuQuestionSetRow, EuVideoRow } from "./tables.ts";
import type { ExamPart, SessionMode, UnitLevel } from "./types.ts";

export interface UsableClip {
  video: EuVideoRow;
  /** Set 1 (basic understanding) and set 2 (understanding and interpretation). */
  c1: EuQuestionSetRow;
  c2: EuQuestionSetRow;
}

/** Published Part A or Part B sets a session in this mode may use at this level, in key order. */
export async function usableSets(store: EuStore, query: { part: "A" | "B"; level: UnitLevel; mode: SessionMode }): Promise<EuQuestionSetRow[]> {
  const rows = await store.find("eu_question_sets", { where: { part: query.part, publication_status: "published" }, orderBy: "key" });
  return rows.filter((set) => set.levels.includes(query.level) && questionSetUsable(set, query.mode));
}

/** Clips a session in this mode may use at this level: the clip and BOTH of its sets have to be usable. */
export async function usableClips(store: EuStore, query: { level: UnitLevel; mode: SessionMode }): Promise<UsableClip[]> {
  const videos = await store.find("eu_videos", { where: { publication_status: "published" }, orderBy: "key" });
  const sets = await store.find("eu_question_sets", { where: { part: "C", publication_status: "published" }, orderBy: "key" });
  const clips: UsableClip[] = [];
  for (const video of videos) {
    if (!video.levels.includes(query.level) || !videoUsable(video, query.mode)) continue;
    const own = sets.filter((set) => set.video_id === video.id && set.levels.includes(query.level) && questionSetUsable(set, query.mode));
    const c1 = own.find((set) => set.set_no === 1);
    const c2 = own.find((set) => set.set_no === 2);
    if (c1 && c2) clips.push({ video, c1, c2 });
  }
  return clips;
}

/** Why a part cannot be practised at this level right now. Empty means it can. */
export async function partBlockers(store: EuStore, part: ExamPart, level: UnitLevel, mode: "learning" | "practice"): Promise<string[]> {
  if (part === "C") return (await usableClips(store, { level, mode })).length > 0 ? [] : ["no_published_clip"];
  return (await usableSets(store, { part, level, mode })).length > 0 ? [] : ["no_published_sets"];
}

/**
 * Why a simulation cannot be built at this level right now. A simulation
 * needs two Part A sets on different topics, one Part B set, and one clip
 * that a person approved together with both of its sets.
 */
export async function simulationBlockers(store: EuStore, level: UnitLevel): Promise<string[]> {
  const blockers: string[] = [];
  if (!enoughForPartA(await usableSets(store, { part: "A", level, mode: "exam" }))) blockers.push("no_part_a_sets");
  if ((await usableSets(store, { part: "B", level, mode: "exam" })).length < 1) blockers.push("no_part_b_set");
  if ((await usableClips(store, { level, mode: "exam" })).length < 1) blockers.push("no_approved_clip");
  return blockers;
}

/** Two Part A sets on different topics. */
function enoughForPartA(sets: readonly EuQuestionSetRow[]): boolean {
  return sets.length >= 2 && new Set(sets.map((set) => set.topic)).size >= 2;
}

/**
 * Why a simulation built now at this level would not count as a full one.
 * Its result is full only when a person approved every piece of content
 * behind it (`results.ts`), and a simulation may use Part A and Part B sets
 * that are published but not approved. The builder takes approved sets
 * first (`sessions/form.ts`), so it is full as soon as each part has enough
 * of them. Part C is approved already, or there is no simulation at all
 * (`simulationBlockers`). Empty means it would be full.
 */
export async function fullSimulationBlockers(store: EuStore, level: UnitLevel): Promise<string[]> {
  const blockers: string[] = [];
  if (!enoughForPartA((await usableSets(store, { part: "A", level, mode: "exam" })).filter(isApproved))) blockers.push("part_a_not_approved");
  if (!(await usableSets(store, { part: "B", level, mode: "exam" })).some(isApproved)) blockers.push("part_b_not_approved");
  return blockers;
}
