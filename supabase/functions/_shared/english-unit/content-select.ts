/**
 * Which content a session may be built from, for a student's level and a
 * mode. One place, used by the session builder, the home and practice
 * screens (is this part available?) and the content screens (can a
 * simulation be built yet?).
 */
import { questionSetUsable, videoUsable } from "./content-rules.ts";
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
  const a = await usableSets(store, { part: "A", level, mode: "exam" });
  if (a.length < 2 || new Set(a.map((set) => set.topic)).size < 2) blockers.push("no_part_a_sets");
  if ((await usableSets(store, { part: "B", level, mode: "exam" })).length < 1) blockers.push("no_part_b_set");
  if ((await usableClips(store, { level, mode: "exam" })).length < 1) blockers.push("no_approved_clip");
  return blockers;
}
