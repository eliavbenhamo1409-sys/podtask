/**
 * What publishing a piece of content checks, and how it is done.
 *
 * What stands between a row and being published (its "blockers") is the
 * rules of `content-rules.ts` (review, rights, playback, bank) together with
 * the form checks of `validate-sets.ts` and `validate-video.ts`: content a
 * session is built from must have the shape the session, the evaluator and
 * the screens rely on.
 *
 * A clip goes out together with its two sets. A Part C set describes one
 * exact video row, and a clip reaches a student only with both of its sets
 * (`content-select.ts`), so publishing a clip publishes the sets it offers
 * (`clipSetsOnOffer`) that are not published yet, after checking all of
 * them. A Part C set on its own is published only while its clip is: that
 * is how a corrected set of a clip in use goes out.
 *
 * There is no transaction around the steps, so their order is chosen to keep
 * students served: the new rows are published first and the rows they
 * replace are taken out last. A step that fails because someone changed a
 * row in the meantime stops with `content_changed`; what was already done
 * stays done, and publishing again finishes the rest.
 */
import { publicationBlockers } from "../content-rules.ts";
import { conflict, type EuStore } from "../store.ts";
import type { EuQuestionSetRow, EuVideoRow } from "../tables.ts";
import { validateQuestionSet } from "./validate-sets.ts";
import { validateClipSet, validateVideo, validateVideoSets } from "./validate-video.ts";
import { clipSetsOnOffer, supersedeSets, supersedeVideos } from "./versions.ts";

function unique(codes: readonly string[]): string[] {
  return [...new Set(codes)];
}

/** A clip and every set that describes it (all versions, any status). */
export interface ClipRows {
  video: EuVideoRow;
  sets: readonly EuQuestionSetRow[];
}

/**
 * What stands between a set and being published. `clip` is the clip of a
 * Part C set with its sets, or null when the clip does not exist; it is not
 * read for Parts A and B.
 */
export function setBlockers(set: EuQuestionSetRow, clip: ClipRows | null): string[] {
  const out = [...publicationBlockers({ kind: "set", row: set }), ...validateQuestionSet(set)];
  if (set.part === "C") {
    if (!clip) {
      out.push("clip_not_found");
    } else {
      out.push(...validateClipSet(clip.video, set));
      // A set of a clip that is not out yet goes out with its clip.
      if (clip.video.publication_status !== "published") out.push("clip_not_published");
      if (clipSetsOnOffer(clip.sets).some((other) => other.key !== set.key && other.set_no === set.set_no)) out.push(`clip_has_another_set_${set.set_no}`);
    }
  }
  return unique(out);
}

export interface ClipPlan {
  /** What stands between the clip, with its sets, and being published. A set's own problem has its key in front. */
  blockers: string[];
  /** The sets the clip offers that are not published yet: they go out with it. */
  pending: EuQuestionSetRow[];
}

/** What publishing a clip would check, and the sets it would publish with it. */
export function clipPlan(clip: ClipRows): ClipPlan {
  const { video } = clip;
  const offer = clipSetsOnOffer(clip.sets.filter((set) => set.video_id === video.id));
  const out = [...publicationBlockers({ kind: "video", row: video }), ...validateVideo(video), ...validateVideoSets(video, offer)];
  const pending = offer.filter((set) => set.publication_status !== "published");
  for (const set of pending) {
    for (const code of [...publicationBlockers({ kind: "set", row: set }), ...validateQuestionSet(set)]) out.push(`${set.key}: ${code}`);
  }
  return { blockers: unique(out), pending };
}

export interface PublishOutcome {
  /** Rows that became published in this call. */
  published: { videos: string[]; sets: string[] };
  /** Rows that were taken out because a version published here took their place. */
  disabled: { videos: string[]; sets: string[] };
}

export function publishChangedAnything(outcome: PublishOutcome): boolean {
  return outcome.published.videos.length + outcome.published.sets.length + outcome.disabled.videos.length + outcome.disabled.sets.length > 0;
}

type ContentKind = "video" | "set";

/** Sets the publication status of a row, only if nobody changed the row since it was read. */
async function setPublication(store: EuStore, kind: ContentKind, row: { id: string; updated_at: string }, status: "published" | "disabled", now: string): Promise<void> {
  const patch = { publication_status: status, updated_at: now };
  const expect = { updated_at: row.updated_at };
  const updated = kind === "video" ? await store.update("eu_videos", row.id, patch, expect) : await store.update("eu_question_sets", row.id, patch, expect);
  if (!updated) throw conflict("content_changed");
}

/**
 * Publishes a clip and its pending sets, then takes out the versions they
 * replace. The caller checked `plan.blockers` (empty). Nothing to do (the
 * clip and its sets already out, nothing to replace) writes nothing.
 */
export async function publishClip(store: EuStore, video: EuVideoRow, plan: ClipPlan): Promise<PublishOutcome> {
  const now = store.now();
  const outcome: PublishOutcome = { published: { videos: [], sets: [] }, disabled: { videos: [], sets: [] } };
  if (video.publication_status !== "published") {
    await setPublication(store, "video", video, "published", now);
    outcome.published.videos.push(video.id);
  }
  for (const set of plan.pending) {
    await setPublication(store, "set", set, "published", now);
    outcome.published.sets.push(set.id);
  }
  // Last: the clip being replaced keeps serving until the new one is complete.
  const replaced = await supersedeVideos(store, video, now);
  outcome.disabled.videos.push(...replaced.videos);
  outcome.disabled.sets.push(...replaced.sets);
  for (const set of plan.pending) outcome.disabled.sets.push(...(await supersedeSets(store, set, now)));
  return outcome;
}

/** Publishes one set (the caller checked `setBlockers`, empty), then takes out the version it replaces. */
export async function publishSet(store: EuStore, set: EuQuestionSetRow): Promise<PublishOutcome> {
  const now = store.now();
  const outcome: PublishOutcome = { published: { videos: [], sets: [] }, disabled: { videos: [], sets: [] } };
  if (set.publication_status !== "published") {
    await setPublication(store, "set", set, "published", now);
    outcome.published.sets.push(set.id);
  }
  outcome.disabled.sets.push(...(await supersedeSets(store, set, now)));
  return outcome;
}

/**
 * Takes a row out of use. A clip's sets are left as they are: without their
 * clip they reach no student, and publishing the clip again brings it back
 * whole. Returns false when the row was already out.
 */
export async function disableContent(store: EuStore, kind: ContentKind, row: { id: string; updated_at: string; publication_status: string }): Promise<boolean> {
  if (row.publication_status === "disabled") return false;
  await setPublication(store, kind, row, "disabled", store.now());
  return true;
}
