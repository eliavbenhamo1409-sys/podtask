/**
 * Versions of content rows (videos and question sets).
 *
 * A session stores the id and the content version of every set and clip it
 * was built from, and an evaluation is read against exactly that content.
 * So a row that students may have met is never edited:
 *
 *   draft                edited in place (nobody has seen it)
 *   published, disabled  saving changes makes a NEW row: a new id, the same
 *                        `key`, the next `content_version`, a draft, to be
 *                        reviewed again. The old row is not touched and
 *                        keeps serving until the new one is published.
 *
 * A new version of a video also gets copies of its question sets that point
 * at the new video row, because a Part C set describes one exact clip.
 *
 * A clip's analysis drafted by a model (`content.video_analyze`) follows the
 * same rule, and the row it lands in is an AI draft (`ai_draft`).
 *
 * Publishing a row takes the place of any other published row with the same
 * key: there is one published version of a piece of content at a time.
 */
import { conflict, invalid, notFound, type EuStore } from "../store.ts";
import type { EuQuestionSetRow, EuVideoRow } from "../tables.ts";

/**
 * The content of a row: the fields an editor may change (`SetFields`,
 * `VideoFields`), and for a video the record of how its analysis was made,
 * which the server sets when the analysis changes. A save that changes none
 * of them changes nothing.
 */
export const SET_CONTENT_FIELDS = [
  "key",
  "part",
  "set_no",
  "video_id",
  "levels",
  "topic",
  "skills",
  "intro",
  "questions",
  "keywords",
  "answer_key",
  "support",
  "sensitive",
  "bank",
] as const satisfies ReadonlyArray<keyof EuQuestionSetRow>;

export const VIDEO_CONTENT_FIELDS = [
  "key",
  "title",
  "source_url",
  "provider",
  "provider_ref",
  "creator",
  "rights_status",
  "rights_notes",
  "official_reference",
  "duration_seconds",
  "playback_start",
  "playback_end",
  "cefr_level",
  "levels",
  "transcript",
  "transcript_status",
  "events",
  "visual_summary",
  "spoken_summary",
  "main_idea",
  "key_facts",
  "vocabulary",
  "analysis_meta",
  "bank",
] as const satisfies ReadonlyArray<keyof EuVideoRow>;

/** The fields that make up a clip's analysis. Changing any of them makes the analysis a person's (`analysis_meta`). */
export const VIDEO_ANALYSIS_FIELDS = ["events", "visual_summary", "spoken_summary", "main_idea", "key_facts", "vocabulary"] as const satisfies ReadonlyArray<keyof EuVideoRow>;

/** What the player is pointed at. A playback check is about exactly these. */
const PLAYBACK_FIELDS = ["source_url", "provider", "provider_ref", "playback_start", "playback_end"] as const satisfies ReadonlyArray<keyof EuVideoRow>;

type Versioned = Pick<EuVideoRow, "publication_status" | "review_status" | "content_version">;

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((item, index) => sameValue(item, b[index]));
  }
  const x = a as Record<string, unknown>;
  const y = b as Record<string, unknown>;
  // The order of keys says nothing, and a key that is absent is the same as one that is undefined.
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].every((key) => sameValue(x[key], y[key]));
}

/** Whether two rows say the same thing in the given fields. */
export function sameContent<R extends object>(a: R, b: R, fields: ReadonlyArray<keyof R>): boolean {
  return fields.every((field) => sameValue(a[field], b[field]));
}

/** A draft has never been in front of a student, so it is edited in place. Anything else gets a new version. */
export function editedInPlace(row: Pick<Versioned, "publication_status">): boolean {
  return row.publication_status === "draft";
}

/** The origin of a row that a person changed: built-in content that was edited is not built-in any more. */
function originAfterEdit<O extends EuQuestionSetRow["origin"]>(origin: O): O | "authored" {
  return origin === "builtin" ? "authored" : origin;
}

/** What a changed draft keeps of its review: an approval covered the old text, not the new one. */
function reviewAfterEdit(row: Pick<EuQuestionSetRow, "review_status" | "reviewed_by" | "reviewed_at">): Pick<EuQuestionSetRow, "review_status" | "reviewed_by" | "reviewed_at"> {
  if (row.review_status !== "approved") return { review_status: row.review_status, reviewed_by: row.reviewed_by, reviewed_at: row.reviewed_at };
  return { review_status: "in_review", reviewed_by: null, reviewed_at: null };
}

function pick<R extends object, K extends keyof R>(row: R, fields: ReadonlyArray<K>): Pick<R, K> {
  const out = {} as Pick<R, K>;
  for (const field of fields) out[field] = row[field];
  return out;
}

/**
 * The rule about keys. A key names a piece of content across its versions,
 * so it can change only while the row is a draft that is the only row of its
 * key, and only to a key nobody else has.
 */
function assertKeyChange(current: { id: string; key: string }, nextKey: string, sameKey: ReadonlyArray<{ id: string }>, takers: ReadonlyArray<{ id: string }>, inPlace: boolean): void {
  if (nextKey === current.key) return;
  if (!inPlace || sameKey.some((row) => row.id !== current.id)) throw invalid("key_is_fixed");
  if (takers.some((row) => row.id !== current.id)) throw conflict("key_taken");
}

/* ------------------------------ question sets ------------------------------ */

async function nextSetVersion(store: EuStore, key: string): Promise<number> {
  const rows = await store.find("eu_question_sets", { where: { key } });
  return rows.reduce((max, row) => Math.max(max, row.content_version), 0) + 1;
}

function newSetVersion(store: EuStore, actorId: string, from: EuQuestionSetRow, version: number, now: string): EuQuestionSetRow {
  return {
    ...from,
    id: store.newId(),
    content_version: version,
    origin: originAfterEdit(from.origin),
    review_status: "in_review",
    publication_status: "draft",
    created_by: actorId,
    reviewed_by: null,
    reviewed_at: null,
    created_at: now,
    updated_at: now,
  };
}

/**
 * Stores a changed set by the version rule. `next` is the row as it should
 * read after the save (the current row with the editor's fields over it).
 * Returns the row that now holds the change: the same row for a draft, a new
 * one otherwise.
 */
export async function saveSetChange(store: EuStore, actorId: string, current: EuQuestionSetRow, next: EuQuestionSetRow): Promise<EuQuestionSetRow> {
  const sameKey = await store.find("eu_question_sets", { where: { key: current.key } });
  const takers = next.key === current.key ? [] : await store.find("eu_question_sets", { where: { key: next.key } });
  const inPlace = editedInPlace(current);
  assertKeyChange(current, next.key, sameKey, takers, inPlace);
  const now = store.now();

  if (inPlace) {
    const updated = await store.update(
      "eu_question_sets",
      current.id,
      { ...pick(next, SET_CONTENT_FIELDS), ...reviewAfterEdit(current), updated_at: now },
      { publication_status: "draft", updated_at: current.updated_at },
    );
    // Changed or published in the meantime: the caller reads the row again, and nobody's edit is lost.
    if (!updated) throw conflict("content_changed");
    return updated;
  }
  // One draft per piece of content: changes go to the draft that already exists.
  if (sameKey.some((row) => row.id !== current.id && row.publication_status === "draft")) throw conflict("draft_version_exists");
  const version = sameKey.reduce((max, row) => Math.max(max, row.content_version), 0) + 1;
  return await store.insert("eu_question_sets", newSetVersion(store, actorId, { ...current, ...pick(next, SET_CONTENT_FIELDS) }, version, now));
}

/** Publishing a set takes the place of every other published set with its key. Returns the ids that were disabled. */
export async function supersedeSets(store: EuStore, published: Pick<EuQuestionSetRow, "id" | "key">, now: string): Promise<string[]> {
  const others = (await store.find("eu_question_sets", { where: { key: published.key, publication_status: "published" } })).filter((row) => row.id !== published.id);
  for (const row of others) await store.update("eu_question_sets", row.id, { publication_status: "disabled", updated_at: now });
  return others.map((row) => row.id);
}

/* ------------------------------ videos ------------------------------ */

export interface SavedVideo {
  video: EuVideoRow;
  /** Copies of the clip's question sets made for a new video version. Empty for a draft edited in place. */
  sets: EuQuestionSetRow[];
}

/**
 * The sets a clip offers: of the given sets (those of one video row), for
 * each key its latest version that is neither disabled nor rejected. A new
 * version of the clip gets copies of these, and publishing the clip checks
 * them and publishes those not yet published (`content/publish.ts`).
 */
export function clipSetsOnOffer(sets: readonly EuQuestionSetRow[]): EuQuestionSetRow[] {
  const latest = new Map<string, EuQuestionSetRow>();
  for (const set of sets) {
    if (set.publication_status === "disabled" || set.review_status === "rejected") continue;
    const seen = latest.get(set.key);
    if (!seen || set.content_version > seen.content_version) latest.set(set.key, set);
  }
  return [...latest.values()].sort((a, b) => (a.set_no ?? 0) - (b.set_no ?? 0) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

/** The review of a row whose change a model made: an AI draft until a person checks it, whatever review the row had. */
const MODEL_DRAFT = { review_status: "ai_draft", reviewed_by: null, reviewed_at: null } as const;

/**
 * Stores a changed video by the version rule. A playback check is carried
 * over only when what the player is pointed at did not change. A change a
 * model made (`madeByModel`, `content.video_analyze`) leaves the row an AI
 * draft on either path; a person's change leaves it to be reviewed again.
 */
export async function saveVideoChange(store: EuStore, actorId: string, current: EuVideoRow, next: EuVideoRow, options: { madeByModel?: boolean } = {}): Promise<SavedVideo> {
  const sameKey = await store.find("eu_videos", { where: { key: current.key } });
  const takers = next.key === current.key ? [] : await store.find("eu_videos", { where: { key: next.key } });
  const inPlace = editedInPlace(current);
  assertKeyChange(current, next.key, sameKey, takers, inPlace);
  const now = store.now();
  const availability = sameContent(current, next, PLAYBACK_FIELDS) ? current.availability : null;

  if (inPlace) {
    const updated = await store.update(
      "eu_videos",
      current.id,
      { ...pick(next, VIDEO_CONTENT_FIELDS), ...(options.madeByModel ? MODEL_DRAFT : reviewAfterEdit(current)), availability, updated_at: now },
      { publication_status: "draft", updated_at: current.updated_at },
    );
    if (!updated) throw conflict("content_changed");
    return { video: updated, sets: [] };
  }
  if (sameKey.some((row) => row.id !== current.id && row.publication_status === "draft")) throw conflict("draft_version_exists");
  const video = await store.insert("eu_videos", {
    ...current,
    ...pick(next, VIDEO_CONTENT_FIELDS),
    id: store.newId(),
    content_version: sameKey.reduce((max, row) => Math.max(max, row.content_version), 0) + 1,
    availability,
    review_status: options.madeByModel ? MODEL_DRAFT.review_status : "in_review",
    publication_status: "draft",
    created_by: actorId,
    reviewed_by: null,
    reviewed_at: null,
    created_at: now,
    updated_at: now,
  });

  // The clip's sets describe one exact video row: the new row gets its own copies of those on offer, as drafts.
  const sets: EuQuestionSetRow[] = [];
  for (const set of clipSetsOnOffer(await store.find("eu_question_sets", { where: { video_id: current.id } }))) {
    const copy = newSetVersion(store, actorId, { ...set, video_id: video.id }, await nextSetVersion(store, set.key), now);
    sets.push(await store.insert("eu_question_sets", copy));
  }
  return { video, sets };
}

/**
 * Publishing a video takes the place of every other published video with
 * its key, and of the published sets that described those rows. Returns the
 * ids that were disabled.
 */
export async function supersedeVideos(store: EuStore, published: Pick<EuVideoRow, "id" | "key">, now: string): Promise<{ videos: string[]; sets: string[] }> {
  const others = (await store.find("eu_videos", { where: { key: published.key, publication_status: "published" } })).filter((row) => row.id !== published.id);
  const sets: string[] = [];
  for (const video of others) {
    await store.update("eu_videos", video.id, { publication_status: "disabled", updated_at: now });
    for (const set of await store.find("eu_question_sets", { where: { video_id: video.id, publication_status: "published" } })) {
      await store.update("eu_question_sets", set.id, { publication_status: "disabled", updated_at: now });
      sets.push(set.id);
    }
  }
  return { videos: others.map((row) => row.id), sets };
}

/** The row by id, or `not_found`. */
export async function loadVideo(store: EuStore, id: string): Promise<EuVideoRow> {
  const video = await store.get("eu_videos", id);
  if (!video) throw notFound("video_not_found");
  return video;
}

export async function loadSet(store: EuStore, id: string): Promise<EuQuestionSetRow> {
  const set = await store.get("eu_question_sets", id);
  if (!set) throw notFound("question_set_not_found");
  return set;
}
