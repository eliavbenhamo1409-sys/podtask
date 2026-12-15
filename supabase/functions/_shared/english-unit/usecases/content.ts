/**
 * The content area: the library of clips and question sets, for content
 * editors (`content_admin`) and the unit's administrators (`eu_admin`, who
 * alone installs the built-in content).
 *
 * Three separate acts stand behind a piece of content:
 *   saving      follows the version rule (`content/versions.ts`): a draft is
 *               edited in place, anything a student may have met gets a new
 *               version, and an unchanged save changes nothing;
 *   review      a person stands behind the row (`content.review`). Approval
 *               needs a row with no form problems, and it is withdrawn only
 *               by a rejection, which says why;
 *   publishing  puts it in front of students (`content.publish`), after the
 *               checks of `content/publish.ts`. A clip goes out with its sets.
 *
 * When an analysis service is configured, a model can draft a clip's
 * analysis (`content.video_analyze`): what it returns is checked
 * (`content-analysis.ts`) and saved by the same version rule, as an AI draft
 * a person checks against the video. It never writes over an analysis a
 * person wrote or approved in a draft.
 *
 * A screen sends back the `updated_at` of the row it showed, so a save, a
 * review, a publication or an analysis never applies to text the person did
 * not see.
 *
 * The library is shared: a content role is all an action asks, and an id
 * that does not exist is `video_not_found` / `question_set_not_found`.
 *
 * The simulation's recorded voice (`voice/recorded.ts`) is kept here too:
 * anyone with a content role sees how much of what a simulation reads is
 * recorded (`content.voice_view`), and an administrator records what is
 * missing, a few lines a call (`content.voice_record`). That call is the
 * only place a set's wording is sent to the reading provider outside a
 * student's own learning or practice session.
 *
 * The audit log gets a row for every save, review, publication, removal,
 * playback check and installation, and for every analysis a model was asked
 * for, stored, refused or failed: ids, keys, versions, decisions, problem
 * codes and the reviewer's note, never the questions or the analysis
 * themselves. A recording of lines leaves a row with how many were
 * recorded, never which.
 */
import { audit } from "../api/audit.ts";
import { defineAction, type ActionContext, type RegisteredAction } from "../api/registry.ts";
import { actorOf } from "../api/scope.ts";
import type {
  ContentHomeView,
  ContentReviewEntry,
  ContentSetView,
  ContentStatusView,
  ContentVersionRef,
  ContentVideoView,
  RecordedVoiceResult,
  RecordedVoiceView,
  SetFields,
  VideoAnalyzeResult,
  VideoFields,
} from "../api/types.ts";
import * as v from "../api/validate.ts";
import { rightsAllowPlayback, simulationUseBlockers } from "../content-rules.ts";
import { fullSimulationBlockers, simulationBlockers } from "../content-select.ts";
import { builtinStatus, installBuiltinContent } from "../content/install.ts";
import { clipPlan, disableContent, publishChangedAnything, publishClip, publishSet, setBlockers, type ClipRows, type PublishOutcome } from "../content/publish.ts";
import { validateQuestionSet } from "../content/validate-sets.ts";
import { readYouTubeAddress, validateClipSet, validateVideo, videoPlaybackWindow } from "../content/validate-video.ts";
import {
  clipSetsOnOffer,
  editedInPlace,
  loadSet,
  loadVideo,
  sameContent,
  saveSetChange,
  saveVideoChange,
  SET_CONTENT_FIELDS,
  VIDEO_ANALYSIS_FIELDS,
  VIDEO_CONTENT_FIELDS,
  type SavedVideo,
} from "../content/versions.ts";
import { brokenUniqueRule, conflict, EuError, invalid, type EuStore } from "../store.ts";
import type { EuQuestionSetRow, EuVideoRow, VideoAnalysisMeta } from "../tables.ts";
import { RECORDED_VOICE, recordedVoiceStatus, recordingBlocker, recordMissing, type RecordedVoiceStatus } from "../voice/recorded.ts";
import { UNIT_LEVELS } from "../types.ts";
import { clipView } from "../sessions/view.ts";
import { acceptAnalysis, analysesExhausted, holdsAnalysis } from "./content-analysis.ts";
import { readSetFields, readVideoFields } from "./content-input.ts";

type Ctx = ActionContext;
type ContentTarget = { kind: "video"; row: EuVideoRow } | { kind: "set"; row: EuQuestionSetRow };

const AUDIT_TARGET = { video: "eu_video", set: "eu_question_set" } as const;

/* ------------------------------ input ------------------------------ */

function videoIdInput(raw: unknown): { video_id: string } {
  return { video_id: v.uuid(v.object(raw).video_id, "video_id") };
}

function setIdInput(raw: unknown): { set_id: string } {
  return { set_id: v.uuid(v.object(raw).set_id, "set_id") };
}

function refInput(o: v.Raw): { kind: "video" | "set"; id: string; updated_at: string } {
  return { kind: v.oneOf(o.kind, "kind", ["video", "set"] as const), id: v.uuid(o.id, "id"), updated_at: v.time(o.updated_at, "updated_at") };
}

/* ------------------------------ shared steps ------------------------------ */

/** The library is shared: holding a content role is the whole check. */
async function contentLibrary(): Promise<null> {
  return null;
}

function contentRole(ctx: Ctx): "content_admin" | "eu_admin" {
  return actorOf(ctx).roles.includes("content_admin") ? "content_admin" : "eu_admin";
}

/** The recorded voice as a content screen shows it: counts, whether more can be recorded now, and whether this person may. */
function recordedVoiceView(ctx: Ctx, status: RecordedVoiceStatus): RecordedVoiceView {
  return {
    voice: RECORDED_VOICE.id,
    script: status.script,
    sets: status.sets,
    blocker: recordingBlocker(ctx.services.reading),
    may_record: actorOf(ctx).roles.includes("eu_admin"),
  };
}

/** The row is still as the person's screen showed it. */
function asShown(row: { updated_at: string }, seen: string | undefined): void {
  if (seen === undefined || Date.parse(seen) !== Date.parse(row.updated_at)) throw conflict("content_changed");
}

async function loadContent(store: EuStore, ref: { kind: "video" | "set"; id: string }): Promise<ContentTarget> {
  return ref.kind === "video" ? { kind: "video", row: await loadVideo(store, ref.id) } : { kind: "set", row: await loadSet(store, ref.id) };
}

async function clipRows(store: EuStore, video: EuVideoRow): Promise<ClipRows> {
  return { video, sets: await store.find("eu_question_sets", { where: { video_id: video.id } }) };
}

/** The clip of a Part C set, with its sets. Null for Parts A and B, and when the clip does not exist. */
async function clipOfSet(store: EuStore, set: Pick<EuQuestionSetRow, "part" | "video_id">): Promise<ClipRows | null> {
  if (set.part !== "C" || set.video_id === null) return null;
  const video = await store.get("eu_videos", set.video_id);
  return video ? await clipRows(store, video) : null;
}

function videoStatus(clip: ClipRows): ContentStatusView {
  return {
    review_status: clip.video.review_status,
    publication_status: clip.video.publication_status,
    publish_blockers: clipPlan(clip).blockers,
    simulation_blockers: simulationUseBlockers(clip.video),
  };
}

function setStatus(set: EuQuestionSetRow, clip: ClipRows | null): ContentStatusView {
  return { review_status: set.review_status, publication_status: set.publication_status, publish_blockers: setBlockers(set, clip), simulation_blockers: simulationUseBlockers(set) };
}

/** The review decisions on a row, oldest first, from the audit log (the note is kept nowhere else). */
async function reviewHistory(store: EuStore, kind: "video" | "set", id: string): Promise<ContentReviewEntry[]> {
  const rows = await store.find("eu_audit_log", { where: { action: "content.review", target_type: AUDIT_TARGET[kind], target_id: id }, orderBy: "at" });
  const names = await store.displayNames([...new Set(rows.map((row) => row.actor_id).filter((id): id is string => id !== null))]);
  return rows.map((row) => {
    const decision = row.details.decision;
    return {
      at: row.at,
      decision: decision === "approved" || decision === "rejected" ? decision : "in_review",
      note: typeof row.details.note === "string" ? row.details.note : "",
      reviewer_name: row.actor_id === null ? null : (names[row.actor_id] ?? null),
    };
  });
}

/** Every version of a piece of content (the rows that share its key), newest first: a screen edits only the newest. */
async function versionsOf(store: EuStore, table: "eu_videos" | "eu_question_sets", key: string): Promise<ContentVersionRef[]> {
  const rows: ReadonlyArray<Pick<EuVideoRow, "id" | "content_version" | "review_status" | "publication_status">> = await store.find(table, { where: { key } });
  return [...rows]
    .sort((a, b) => b.content_version - a.content_version)
    .map((row) => ({ id: row.id, content_version: row.content_version, review_status: row.review_status, publication_status: row.publication_status }));
}

/** A second row with the same key and version: two saves at once. The one that came second is told to read again. */
async function versionWrite<T>(code: string, write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (error) {
    if (brokenUniqueRule(error)?.endsWith("_key_version")) throw conflict(code);
    throw error;
  }
}

const byKeyThenNewest = (a: { key: string; content_version: number }, b: { key: string; content_version: number }): number =>
  a.key < b.key ? -1 : a.key > b.key ? 1 : b.content_version - a.content_version;

/* ------------------------------ saving ------------------------------ */

/** The analysis as a person wrote it. What the analysis it replaces could not establish is kept: an edit may not have covered it. */
function personsAnalysis(now: string, previous: VideoAnalysisMeta | null): VideoAnalysisMeta {
  return { basis: "human", model: null, prompt_version: null, analyzed_at: now, limitations: previous ? [...previous.limitations] : [] };
}

/**
 * A transcript is a copy of what the clip says. It is stored only under a
 * licence that allows it, never for a clip that is merely embeddable: a
 * draft is a stored copy too, so this is refused at the door.
 */
function assertNoUnlicensedCopy(row: Pick<EuVideoRow, "transcript" | "transcript_status" | "rights_status">): void {
  if (row.transcript !== null && (row.rights_status !== "licensed" || row.transcript_status === "not_stored")) throw invalid("transcript_needs_a_licence");
}

/**
 * The video a YouTube clip plays, read from its watch address: the id the
 * player needs is never typed, and an address that names no YouTube video
 * (a Shorts page, an embed address, another site) is refused before
 * anything is stored. A new clip starts where its address says (`t=`),
 * unless the editor gave a start.
 */
function withAddress(fields: VideoFields, current: EuVideoRow | null): VideoFields {
  if (fields.source_url === undefined || (fields.provider ?? current?.provider ?? "youtube") !== "youtube") return fields;
  const address = readYouTubeAddress(fields.source_url);
  if (!address) throw invalid("source_url_not_a_youtube_watch_address");
  if (fields.provider_ref !== undefined && fields.provider_ref !== address.ref) throw invalid("source_url_names_another_video");
  const out: VideoFields = { ...fields, provider_ref: address.ref };
  if (current === null && out.playback_start === undefined && address.start !== null) out.playback_start = address.start;
  return out;
}

/** A new clip before the editor's fields: nothing claimed, rights not established. */
function blankVideo(): Omit<Required<VideoFields>, "key"> {
  return {
    title: "",
    source_url: "",
    provider: "youtube",
    provider_ref: "",
    creator: "",
    rights_status: "unverified",
    rights_notes: "",
    official_reference: null,
    duration_seconds: null,
    playback_start: 0,
    playback_end: null,
    cefr_level: null,
    levels: [],
    transcript: null,
    transcript_status: "not_stored",
    events: [],
    visual_summary: "",
    spoken_summary: "",
    main_idea: "",
    key_facts: [],
    vocabulary: [],
    bank: "practice",
  };
}

function blankSet(part: EuQuestionSetRow["part"]): Omit<Required<SetFields>, "key"> {
  return {
    part,
    set_no: null,
    video_id: null,
    levels: [],
    topic: "",
    skills: [],
    intro: "",
    questions: ["", ""],
    keywords: null,
    answer_key: null,
    support: null,
    sensitive: false,
    bank: "practice",
  };
}

async function keyIsFree(store: EuStore, table: "eu_videos" | "eu_question_sets", key: string): Promise<void> {
  if ((await store.find(table, { where: { key }, limit: 1 })).length > 0) throw conflict("key_taken");
}

async function createVideo(ctx: Ctx, fields: VideoFields): Promise<EuVideoRow> {
  const { store } = ctx;
  if (fields.key === undefined) throw invalid("key_required");
  await keyIsFree(store, "eu_videos", fields.key);
  const now = store.now();
  const row: EuVideoRow = {
    ...blankVideo(),
    ...fields,
    key: fields.key,
    id: store.newId(),
    analysis_meta: VIDEO_ANALYSIS_FIELDS.some((field) => fields[field] !== undefined) ? personsAnalysis(now, null) : null,
    availability: null,
    review_status: "in_review",
    publication_status: "draft",
    content_version: 1,
    created_by: actorOf(ctx).userId,
    reviewed_by: null,
    reviewed_at: null,
    created_at: now,
    updated_at: now,
  };
  assertNoUnlicensedCopy(row);
  return await versionWrite("key_taken", () => store.insert("eu_videos", row));
}

async function createSet(ctx: Ctx, fields: SetFields): Promise<EuQuestionSetRow> {
  const { store } = ctx;
  if (fields.key === undefined) throw invalid("key_required");
  if (fields.part === undefined) throw invalid("part_required");
  await keyIsFree(store, "eu_question_sets", fields.key);
  const now = store.now();
  const row: EuQuestionSetRow = {
    ...blankSet(fields.part),
    ...fields,
    key: fields.key,
    id: store.newId(),
    origin: "authored",
    review_status: "in_review",
    publication_status: "draft",
    content_version: 1,
    created_by: actorOf(ctx).userId,
    reviewed_by: null,
    reviewed_at: null,
    created_at: now,
    updated_at: now,
  };
  return await versionWrite("key_taken", () => store.insert("eu_question_sets", row));
}

/* ------------------------------ review ------------------------------ */

/** The form problems the row would have once approved (with its clip, for a Part C set). Approval needs none. */
async function approvalProblems(store: EuStore, target: ContentTarget, reviewer: { reviewed_by: string; reviewed_at: string }): Promise<string[]> {
  if (target.kind === "video") return validateVideo({ ...target.row, review_status: "approved", ...reviewer });
  const set: EuQuestionSetRow = { ...target.row, review_status: "approved", ...reviewer };
  const problems = validateQuestionSet(set);
  if (set.part === "C") {
    const clip = await clipOfSet(store, set);
    problems.push(...(clip ? validateClipSet(clip.video, set) : ["clip_not_found"]));
  }
  return problems;
}

/* ------------------------------ the actions ------------------------------ */

export const CONTENT_ACTIONS: RegisteredAction[] = [
  defineAction("content.home", {
    input: v.nothing,
    scope: contentLibrary,
    handler: async (ctx): Promise<ContentHomeView> => {
      const { store } = ctx;
      const videos = await store.find("eu_videos");
      const sets = await store.find("eu_question_sets");
      const setsOf = new Map<string, EuQuestionSetRow[]>();
      for (const set of sets) {
        if (set.video_id === null) continue;
        const list = setsOf.get(set.video_id);
        if (list) list.push(set);
        else setsOf.set(set.video_id, [set]);
      }
      const clips = new Map(videos.map((video): [string, ClipRows] => [video.id, { video, sets: setsOf.get(video.id) ?? [] }]));

      const simulation: ContentHomeView["simulation"] = [];
      for (const level of UNIT_LEVELS) {
        const blockers = await simulationBlockers(store, level);
        simulation.push({ level, ready: blockers.length === 0, blockers, full_blockers: await fullSimulationBlockers(store, level) });
      }
      return {
        videos: [...videos].sort(byKeyThenNewest).map((video) => {
          const clip = clips.get(video.id) as ClipRows;
          const window = videoPlaybackWindow(video);
          return {
            id: video.id,
            key: video.key,
            title: video.title,
            creator: video.creator,
            seconds: window.to === null ? null : Math.round(window.to - window.from),
            levels: video.levels,
            bank: video.bank,
            sets: clipSetsOnOffer(clip.sets).length,
            content_version: video.content_version,
            ...videoStatus(clip),
          };
        }),
        sets: [...sets]
          .sort((a, b) => (a.part < b.part ? -1 : a.part > b.part ? 1 : byKeyThenNewest(a, b)))
          .map((set) => ({
            id: set.id,
            key: set.key,
            part: set.part,
            set_no: set.set_no,
            video_id: set.video_id,
            levels: set.levels,
            topic: set.topic,
            bank: set.bank,
            origin: set.origin,
            content_version: set.content_version,
            ...setStatus(set, set.part === "C" && set.video_id !== null ? (clips.get(set.video_id) ?? null) : null),
          })),
        builtin: await builtinStatus(store),
        simulation,
        // No analysis service is wired in any build yet: a person writes and verifies every analysis in these screens.
        analysis_available: ctx.services.videoAnalysis !== null,
      };
    },
  }),

  defineAction("content.install_builtin", {
    input: v.nothing,
    scope: contentLibrary,
    handler: async (ctx) => {
      const result = await installBuiltinContent(ctx.store);
      if (result.installed + result.updated > 0) {
        await audit(ctx, { action: "content.install", role: "eu_admin", target: "eu_content", id: null, details: { installed: result.installed, updated: result.updated } });
      }
      return result;
    },
  }),

  defineAction("content.voice_view", {
    input: v.nothing,
    scope: contentLibrary,
    handler: async (ctx): Promise<RecordedVoiceView> => recordedVoiceView(ctx, await recordedVoiceStatus(ctx.store, ctx.services)),
  }),

  defineAction("content.voice_record", {
    input: v.nothing,
    scope: contentLibrary,
    handler: async (ctx): Promise<RecordedVoiceResult> => {
      const { store, services } = ctx;
      const before = await recordedVoiceStatus(store, services);
      const reading = services.reading;
      if (!reading || recordingBlocker(reading) !== null || before.missing.length === 0) return { ...recordedVoiceView(ctx, before), recorded_now: 0, failed: false };
      const done = await recordMissing(store, services, reading, before.missing);
      // That lines were recorded, and how many: never their words.
      if (done.recorded > 0 || done.failed) {
        await audit(ctx, { action: "voice.record", role: "eu_admin", target: "eu_readings", id: null, details: { voice: RECORDED_VOICE.id, source: reading.name, recorded: done.recorded, failed: done.failed } });
      }
      return { ...recordedVoiceView(ctx, await recordedVoiceStatus(store, services)), recorded_now: done.recorded, failed: done.failed };
    },
  }),

  defineAction("content.video_view", {
    input: videoIdInput,
    scope: (ctx, input) => loadVideo(ctx.store, input.video_id),
    handler: async (ctx, _input, video): Promise<ContentVideoView> => {
      const clip = await clipRows(ctx.store, video);
      const sets = [...clip.sets].sort((a, b) => (a.set_no ?? 0) - (b.set_no ?? 0) || byKeyThenNewest(a, b));
      return {
        video,
        clip: clipView(video),
        sets,
        offered: clipSetsOnOffer(clip.sets).map((set) => set.id),
        status: videoStatus(clip),
        reviews: await reviewHistory(ctx.store, "video", video.id),
        versions: await versionsOf(ctx.store, "eu_videos", video.key),
      };
    },
  }),

  defineAction("content.set_view", {
    input: setIdInput,
    scope: (ctx, input) => loadSet(ctx.store, input.set_id),
    handler: async (ctx, _input, set): Promise<ContentSetView> => {
      const clip = await clipOfSet(ctx.store, set);
      const video = clip
        ? { id: clip.video.id, title: clip.video.title, provider: clip.video.provider, provider_ref: clip.video.provider_ref, playback_start: clip.video.playback_start, playback_end: clip.video.playback_end }
        : null;
      return {
        set,
        video,
        clip: clip ? clipView(clip.video) : null,
        status: setStatus(set, clip),
        reviews: await reviewHistory(ctx.store, "set", set.id),
        versions: await versionsOf(ctx.store, "eu_question_sets", set.key),
      };
    },
  }),

  defineAction("content.video_save", {
    input: (raw) => {
      const o = v.object(raw);
      const video_id = v.optional(o.video_id, (x) => v.uuid(x, "video_id"));
      return { video_id, updated_at: video_id === undefined ? undefined : v.time(o.updated_at, "updated_at"), fields: readVideoFields(o.fields) };
    },
    scope: async (ctx, input) => (input.video_id === undefined ? null : await loadVideo(ctx.store, input.video_id)),
    handler: async (ctx, input, current) => {
      const { store } = ctx;
      const fields = withAddress(input.fields, current);
      if (current === null) {
        const created = await createVideo(ctx, fields);
        await audit(ctx, { action: "content.save", role: contentRole(ctx), target: "eu_video", id: created.id, details: { key: created.key, content_version: 1, from: null } });
        return { video_id: created.id };
      }
      asShown(current, input.updated_at);
      const next: EuVideoRow = { ...current, ...fields };
      if (!sameContent(current, next, VIDEO_ANALYSIS_FIELDS)) next.analysis_meta = personsAnalysis(store.now(), current.analysis_meta);
      // Nothing changed: no new version, and a draft keeps its review.
      if (sameContent(current, next, VIDEO_CONTENT_FIELDS)) return { video_id: current.id };
      assertNoUnlicensedCopy(next);
      const saved = await versionWrite("content_changed", () => saveVideoChange(store, actorOf(ctx).userId, current, next));
      await audit(ctx, {
        action: "content.save",
        role: contentRole(ctx),
        target: "eu_video",
        id: saved.video.id,
        details: { key: saved.video.key, content_version: saved.video.content_version, from: current.id, set_copies: saved.sets.map((set) => set.id) },
      });
      return { video_id: saved.video.id };
    },
  }),

  defineAction("content.video_playback", {
    input: (raw) => {
      const o = v.object(raw);
      return {
        video_id: v.uuid(o.video_id, "video_id"),
        provider_ref: v.text(o.provider_ref, "provider_ref", { max: 300 }),
        embeddable: v.boolean(o.embeddable, "embeddable"),
        detail: v.text(o.detail, "detail", { max: 300 }),
      };
    },
    scope: (ctx, input) => loadVideo(ctx.store, input.video_id),
    handler: async (ctx, input, video) => {
      const { store } = ctx;
      // The check was made for the video the screen pointed the player at; that is the one it speaks for.
      if (video.provider_ref !== input.provider_ref) throw conflict("content_changed");
      const now = store.now();
      const updated = await store.update(
        "eu_videos",
        video.id,
        { availability: { checked_at: now, embeddable: input.embeddable, detail: input.detail }, updated_at: now },
        { provider: video.provider, provider_ref: video.provider_ref },
      );
      if (!updated) throw conflict("content_changed");
      await audit(ctx, { action: "content.playback", role: contentRole(ctx), target: "eu_video", id: video.id, details: { key: video.key, content_version: video.content_version, embeddable: input.embeddable } });
      return { ok: true as const };
    },
  }),

  defineAction("content.video_analyze", {
    input: (raw) => {
      const o = v.object(raw);
      return { video_id: v.uuid(o.video_id, "video_id"), updated_at: v.time(o.updated_at, "updated_at") };
    },
    scope: (ctx, input) => loadVideo(ctx.store, input.video_id),
    handler: async (ctx, input, current): Promise<VideoAnalyzeResult> => {
      const { store } = ctx;
      asShown(current, input.updated_at);
      const provider = ctx.services.videoAnalysis;
      if (provider === null) throw conflict("analysis_not_configured");
      // Only a clip whose rights allow playing it is shown to a model, where it lives: it is never copied for this.
      if (!rightsAllowPlayback(current)) throw conflict("analysis_needs_rights");
      if (current.provider_ref.trim() === "") throw conflict("analysis_needs_a_video");
      // The model is told which part a student is shown, and every time it gives is checked against that part.
      const window = videoPlaybackWindow(current);
      if (window.to === null) throw conflict("analysis_needs_a_playback_range");
      // A draft is changed in place, so a person's analysis there, or an approved one, would be lost. A published clip gets a new version and keeps its own.
      if (editedInPlace(current) && holdsAnalysis(current) && (current.analysis_meta?.basis === "human" || current.review_status === "approved")) {
        throw conflict("analysis_would_replace_reviewed_work");
      }
      // One draft version at a time: the editor works on the draft that exists, and the model is not asked for nothing.
      if (!editedInPlace(current) && (await store.find("eu_videos", { where: { key: current.key, publication_status: "draft" }, limit: 1 })).length > 0) {
        throw conflict("draft_version_exists");
      }
      const actorId = actorOf(ctx).userId;
      if (await analysesExhausted(store, actorId, store.now())) throw conflict("too_many_analyses");

      const role = contentRole(ctx);
      const asked = { key: current.key, content_version: current.content_version, model: provider.model, prompt_version: provider.prompt_version };
      // Every call is logged, whatever came of it: each is a model call over a whole clip, and the call limit counts these rows.
      const logged = (id: string, details: Record<string, unknown>) => audit(ctx, { action: "content.analyze", role, target: "eu_video", id, details: { ...asked, ...details } });

      let draft: unknown;
      try {
        draft = await provider.analyze({
          provider: current.provider,
          provider_ref: current.provider_ref,
          source_url: current.source_url,
          rights_status: current.rights_status,
          window: { from: window.from, to: window.to },
        });
      } catch {
        await logged(current.id, { outcome: "failed" });
        return { stored: false, video_id: current.id, problems: ["analysis_unavailable"] };
      }

      const accepted = acceptAnalysis(draft, current, provider, store.now());
      if (!accepted.ok) {
        // The codes without their details: a detail can quote the draft (a word of its vocabulary).
        await logged(current.id, { outcome: "refused", problems: [...new Set(accepted.problems.map((code) => code.split(":")[0]))] });
        return { stored: false, video_id: current.id, problems: accepted.problems };
      }

      const next: EuVideoRow = { ...current, ...accepted.fields, analysis_meta: accepted.meta };
      let saved: SavedVideo;
      try {
        saved = await versionWrite("content_changed", () => saveVideoChange(store, actorId, current, next, { madeByModel: true }));
      } catch (error) {
        // Changed while the model worked (or a draft version appeared): the editor reads the clip again, and nothing of hers is lost.
        await logged(current.id, { outcome: "not_stored", problems: [error instanceof EuError ? error.code : "error"] });
        throw error;
      }
      await logged(saved.video.id, {
        content_version: saved.video.content_version,
        outcome: "stored",
        basis: accepted.meta.basis,
        from: current.id,
        set_copies: saved.sets.map((set) => set.id),
      });
      return { stored: true, video_id: saved.video.id, problems: [] };
    },
  }),

  defineAction("content.set_save", {
    input: (raw) => {
      const o = v.object(raw);
      const set_id = v.optional(o.set_id, (x) => v.uuid(x, "set_id"));
      return { set_id, updated_at: set_id === undefined ? undefined : v.time(o.updated_at, "updated_at"), fields: readSetFields(o.fields) };
    },
    scope: async (ctx, input) => {
      // A Part C set points at a clip that exists (a foreign key in Postgres, checked here for both stores).
      if (input.fields.video_id) await loadVideo(ctx.store, input.fields.video_id);
      return input.set_id === undefined ? null : await loadSet(ctx.store, input.set_id);
    },
    handler: async (ctx, input, current) => {
      const { store } = ctx;
      if (current === null) {
        const created = await createSet(ctx, input.fields);
        await audit(ctx, { action: "content.save", role: contentRole(ctx), target: "eu_question_set", id: created.id, details: { key: created.key, content_version: 1, from: null } });
        return { set_id: created.id };
      }
      asShown(current, input.updated_at);
      const next: EuQuestionSetRow = { ...current, ...input.fields };
      // Nothing changed: no new version, and a draft keeps its review.
      if (sameContent(current, next, SET_CONTENT_FIELDS)) return { set_id: current.id };
      const saved = await versionWrite("content_changed", () => saveSetChange(store, actorOf(ctx).userId, current, next));
      await audit(ctx, { action: "content.save", role: contentRole(ctx), target: "eu_question_set", id: saved.id, details: { key: saved.key, content_version: saved.content_version, from: current.id } });
      return { set_id: saved.id };
    },
  }),

  defineAction("content.review", {
    input: (raw) => {
      const o = v.object(raw);
      const decision = v.oneOf(o.decision, "decision", ["in_review", "approved", "rejected"] as const);
      const note = v.text(o.note ?? "", "note", { max: 1000 });
      // A rejection says why: the editor reads it on the content screen.
      if (decision === "rejected" && note.length < 3) throw invalid("note_too_short");
      return { ...refInput(o), decision, note };
    },
    scope: (ctx, input) => loadContent(ctx.store, input),
    handler: async (ctx, input, target) => {
      const { store } = ctx;
      const row = target.row;
      asShown(row, input.updated_at);
      if (row.review_status === input.decision) return { ok: true as const };
      // Results rest on an approval (a full simulation needs approved content). It is withdrawn only by a rejection, which says why.
      if (row.review_status === "approved" && input.decision !== "rejected") throw conflict("approval_is_withdrawn_by_rejection");
      const now = store.now();
      const reviewer = input.decision === "in_review" ? { reviewed_by: null, reviewed_at: null } : { reviewed_by: actorOf(ctx).userId, reviewed_at: now };
      if (input.decision === "approved" && (await approvalProblems(store, target, { reviewed_by: actorOf(ctx).userId, reviewed_at: now })).length > 0) {
        throw conflict("content_has_problems");
      }
      const patch = { review_status: input.decision, ...reviewer, updated_at: now };
      const expect = { updated_at: row.updated_at };
      const updated = target.kind === "video" ? await store.update("eu_videos", row.id, patch, expect) : await store.update("eu_question_sets", row.id, patch, expect);
      if (!updated) throw conflict("content_changed");
      await audit(ctx, {
        action: "content.review",
        role: contentRole(ctx),
        target: AUDIT_TARGET[target.kind],
        id: row.id,
        details: { key: row.key, content_version: row.content_version, decision: input.decision, was: row.review_status, note: input.note },
      });
      return { ok: true as const };
    },
  }),

  defineAction("content.publish", {
    input: (raw) => {
      const o = v.object(raw);
      return { ...refInput(o), publish: v.boolean(o.publish, "publish") };
    },
    scope: (ctx, input) => loadContent(ctx.store, input),
    handler: async (ctx, input, target) => {
      const { store } = ctx;
      const row = target.row;
      asShown(row, input.updated_at);
      const details = (outcome: PublishOutcome) => ({ key: row.key, content_version: row.content_version, published: outcome.published, disabled: outcome.disabled });

      if (!input.publish) {
        if (await disableContent(store, target.kind, row)) {
          await audit(ctx, { action: "content.disable", role: contentRole(ctx), target: AUDIT_TARGET[target.kind], id: row.id, details: { key: row.key, content_version: row.content_version, was: row.publication_status } });
        }
        return { published: false, blockers: [] };
      }

      let outcome: PublishOutcome;
      if (target.kind === "video") {
        const plan = clipPlan(await clipRows(store, target.row));
        if (plan.blockers.length > 0) return { published: row.publication_status === "published", blockers: plan.blockers };
        outcome = await publishClip(store, target.row, plan);
      } else {
        const blockers = setBlockers(target.row, await clipOfSet(store, target.row));
        if (blockers.length > 0) return { published: row.publication_status === "published", blockers };
        outcome = await publishSet(store, target.row);
      }
      if (publishChangedAnything(outcome)) await audit(ctx, { action: "content.publish", role: contentRole(ctx), target: AUDIT_TARGET[target.kind], id: row.id, details: details(outcome) });
      return { published: true, blockers: [] };
    },
  }),
];
