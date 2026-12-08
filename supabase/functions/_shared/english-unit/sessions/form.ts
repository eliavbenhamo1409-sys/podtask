/**
 * The form of a session: which set (and clip) each answer is given on.
 *
 * The server builds the form when the session is created, from the content
 * a session in that mode may use at the student's level
 * (`content-select.ts`), and stores it on the session. In exam mode nothing
 * in it changes afterwards, except that the student chooses one of the two
 * Part A sets, once.
 *
 *   Part A   one slot, TWO offered sets on different topics, none chosen yet
 *   Part B   one slot, one set, chosen
 *   Part C   two slots (C1, C2): the clip's set 1 and set 2, chosen, one clip
 *   a simulation is all four slots
 *
 * Selection is deterministic: content the student has not had before comes
 * first, then what she had longest ago, then by key. In exam mode content a
 * person approved comes before all of that: a simulation counts as a full
 * one only when every piece behind it was approved (`results.ts`), and it
 * may use Part A and Part B sets that are only published. In learning and
 * practice she may ask for a topic (Part A) or a clip (Part C); in exam mode
 * what she asks for is ignored and the server chooses.
 */
import { isApproved } from "../content-rules.ts";
import { simulationBlockers, usableClips, usableSets, type UsableClip } from "../content-select.ts";
import { modePolicy } from "../modes.ts";
import { conflict, type EuStore } from "../store.ts";
import type { EuQuestionSetRow, EuSessionRow, EuVideoRow, FormSlot, IsoTime } from "../tables.ts";
import { PART_OF_RESPONSE, type ExamPart, type SessionMode, type UnitLevel } from "../types.ts";

export type SetRef = FormSlot["offered"][number];

export function setRef(set: Pick<EuQuestionSetRow, "id" | "content_version">): SetRef {
  return { question_set_id: set.id, content_version: set.content_version };
}

/** When the student last had an answer on each set: set id to the time of her latest response on it. */
export type SetUsage = ReadonlyMap<string, IsoTime>;

export async function loadUsage(store: EuStore, studentId: string): Promise<Map<string, IsoTime>> {
  const usage = new Map<string, IsoTime>();
  for (const row of await store.find("eu_responses", { where: { student_id: studentId } })) {
    const last = usage.get(row.question_set_id);
    if (!last || row.created_at > last) usage.set(row.question_set_id, row.created_at);
  }
  return usage;
}

/** New first, then least recently used, then by key. */
function byNovelty<T>(items: readonly T[], lastUsed: (item: T) => IsoTime | null, key: (item: T) => string): T[] {
  return [...items].sort((a, b) => {
    const x = lastUsed(a);
    const y = lastUsed(b);
    if (x === null && y !== null) return -1;
    if (x !== null && y === null) return 1;
    if (x !== null && y !== null && x !== y) return x < y ? -1 : 1;
    const ka = key(a);
    const kb = key(b);
    return ka < kb ? -1 : ka > kb ? 1 : 0;
  });
}

export function rankSets(sets: readonly EuQuestionSetRow[], usage: SetUsage): EuQuestionSetRow[] {
  return byNovelty(sets, (set) => usage.get(set.id) ?? null, (set) => set.key);
}

/** Approved sets first, each group in the order it had (the sort is stable). */
export function approvedFirst(sets: readonly EuQuestionSetRow[]): EuQuestionSetRow[] {
  return [...sets].sort((a, b) => Number(isApproved(b)) - Number(isApproved(a)));
}

export function rankClips(clips: readonly UsableClip[], usage: SetUsage): UsableClip[] {
  const lastUsed = (clip: UsableClip): IsoTime | null => {
    const one = usage.get(clip.c1.id) ?? null;
    const two = usage.get(clip.c2.id) ?? null;
    if (one === null) return two;
    if (two === null) return one;
    return one > two ? one : two;
  };
  return byNovelty(clips, lastUsed, (clip) => clip.video.key);
}

/**
 * The sets to offer in Part A, from sets already in rank order: the first
 * (of the requested topic when there is one), and the best one on a
 * different topic. With too little content it offers what there is.
 */
export function offerPartA(ranked: readonly EuQuestionSetRow[], topic?: string): EuQuestionSetRow[] {
  if (ranked.length === 0) return [];
  const first = (topic ? ranked.find((set) => set.topic === topic) : undefined) ?? ranked[0];
  const second = ranked.find((set) => set.id !== first.id && set.topic !== first.topic) ?? ranked.find((set) => set.id !== first.id);
  return second ? [first, second] : [first];
}

function slotA(offered: readonly EuQuestionSetRow[]): FormSlot {
  // A choice between one set is no choice: a lone set is chosen at once.
  return { response: "A", offered: offered.map(setRef), chosen: offered.length === 1 ? setRef(offered[0]) : null, video: null };
}

function slotB(set: EuQuestionSetRow): FormSlot {
  return { response: "B", offered: [setRef(set)], chosen: setRef(set), video: null };
}

export interface FormRequest {
  level: UnitLevel;
  mode: SessionMode;
  /** Part A, learning and practice only. */
  topic?: string;
  /** Part C, learning and practice only. */
  videoId?: string;
}

/** The slots of one part. Refuses with the code the part's availability is reported under when there is no content. */
export async function buildPartSlots(store: EuStore, part: ExamPart, request: FormRequest, usage: SetUsage): Promise<FormSlot[]> {
  const { level, mode } = request;
  // "as_in_exam": the student chooses nothing but one of the two Part A sets.
  const free = modePolicy(mode).choice === "free";
  // In exam mode approved content first: Part C has nothing else (`questionSetUsable`).
  const rank = (sets: EuQuestionSetRow[]) => (free ? rankSets(sets, usage) : approvedFirst(rankSets(sets, usage)));
  if (part === "A") {
    const ranked = rank(await usableSets(store, { part: "A", level, mode }));
    const offered = offerPartA(ranked, free ? request.topic : undefined);
    if (offered.length === 0) throw conflict(free ? "no_published_sets" : "no_part_a_sets");
    // The exam offers two sets on different topics, always.
    if (!free && (offered.length < 2 || offered[0].topic === offered[1].topic)) throw conflict("no_part_a_sets");
    return [slotA(offered)];
  }
  if (part === "B") {
    const [set] = rank(await usableSets(store, { part: "B", level, mode }));
    if (!set) throw conflict(free ? "no_published_sets" : "no_part_b_set");
    return [slotB(set)];
  }
  const clips = rankClips(await usableClips(store, { level, mode }), usage);
  const asked = free && request.videoId ? clips.find((clip) => clip.video.id === request.videoId) : undefined;
  const clip = asked ?? clips[0];
  if (!clip) throw conflict(free ? "no_published_clip" : "no_approved_clip");
  const video = { video_id: clip.video.id, content_version: clip.video.content_version };
  return [
    { response: "C1", offered: [setRef(clip.c1)], chosen: setRef(clip.c1), video },
    { response: "C2", offered: [setRef(clip.c2)], chosen: setRef(clip.c2), video },
  ];
}

/** The whole exam form. Refused, naming the first thing that is missing, when a simulation cannot be built. */
export async function buildSimulationForm(store: EuStore, level: UnitLevel, usage: SetUsage): Promise<FormSlot[]> {
  const blockers = await simulationBlockers(store, level);
  if (blockers.length > 0) throw conflict(blockers[0]);
  const request: FormRequest = { level, mode: "exam" };
  return [
    ...(await buildPartSlots(store, "A", request, usage)),
    ...(await buildPartSlots(store, "B", request, usage)),
    ...(await buildPartSlots(store, "C", request, usage)),
  ];
}

/**
 * A slot with other content, for a student who asked for a different set
 * (learning and practice only; the caller checks the mode). Part A gets two
 * other sets and no choice; Part B another set. A clip is chosen when the
 * session is started, so Part C has nothing to swap.
 */
export async function swapSlot(store: EuStore, session: Pick<EuSessionRow, "mode" | "unit_level">, slot: FormSlot, usage: SetUsage): Promise<FormSlot> {
  const part = PART_OF_RESPONSE[slot.response];
  if (part === "C") throw conflict("swap_not_for_this_part");
  const shown = new Set(slot.offered.map((ref) => ref.question_set_id));
  const usable = await usableSets(store, { part, level: session.unit_level, mode: session.mode });
  const others = rankSets(
    usable.filter((set) => !shown.has(set.id)),
    usage,
  );
  if (others.length === 0) throw conflict("no_other_set");
  return part === "A" ? slotA(offerPartA(others)) : slotB(others[0]);
}

/* ------------------------------ the content behind a form ------------------------------ */

export interface FormContent {
  sets: Map<string, EuQuestionSetRow>;
  videos: Map<string, EuVideoRow>;
}

/** The set and clip rows a form points at. What of them a student may see is decided by the views, not here. */
export async function loadFormContent(store: EuStore, form: readonly FormSlot[]): Promise<FormContent> {
  const setIds = new Set<string>();
  const videoIds = new Set<string>();
  for (const slot of form) {
    for (const ref of slot.offered) setIds.add(ref.question_set_id);
    if (slot.chosen) setIds.add(slot.chosen.question_set_id);
    if (slot.video) videoIds.add(slot.video.video_id);
  }
  const sets = new Map<string, EuQuestionSetRow>();
  if (setIds.size > 0) {
    for (const row of await store.find("eu_question_sets", { anyOf: { column: "id", values: [...setIds] } })) sets.set(row.id, row);
  }
  const videos = new Map<string, EuVideoRow>();
  for (const id of videoIds) {
    const row = await store.get("eu_videos", id);
    if (row) videos.set(row.id, row);
  }
  return { sets, videos };
}

/**
 * Whether anything behind the form was not approved by a person: the set a
 * slot is answered on (every offered set while none is chosen) and its clip.
 * Such a session is shown as practice material.
 */
export function isPracticeMaterial(form: readonly FormSlot[], content: FormContent): boolean {
  for (const slot of form) {
    for (const ref of slot.chosen ? [slot.chosen] : slot.offered) {
      const set = content.sets.get(ref.question_set_id);
      if (!set || !isApproved(set)) return true;
    }
    if (slot.video) {
      const video = content.videos.get(slot.video.video_id);
      if (!video || !isApproved(video)) return true;
    }
  }
  return false;
}
