/**
 * Checks on the video library: one clip (`validateVideo`), what its analysis
 * holds (`validateAnalysis`, the part of `validateVideo` a model's draft is
 * checked with before it is stored), the two question sets that describe it
 * (`validateVideoSets`) and a library as a whole (`validateVideoLibrary`).
 *
 * All of them return a list of problem codes; an empty list means valid. A
 * code may carry a detail after a colon (`unknown_level:6`). A problem of a
 * set has the set's key in front, and `validateVideoLibrary` puts the clip's
 * key in front of everything that belongs to one clip
 * (`zebra-stripes: c.zebra-stripes.set-1: bad_video_time:q1.social`).
 *
 * What is checked here is form, never truth: that a record has what the
 * player, the evaluator and the content rules rely on. Whether an event
 * really happens in the video, whether a question is a good question and
 * whether the rights allow the use are for a person to decide in review
 * (VIDEO-LIBRARY.md has the checklist).
 *
 * The rules that go beyond "the field is there":
 * - Events, vocabulary times and answer-key times lie inside the playback
 *   range. The evaluator is given the events of a clip, so an event the
 *   student was never shown would let an answer be judged against it.
 * - A transcript is stored only with a status that allows it, and only when
 *   the rights are `licensed`. A clip that is merely embeddable is played,
 *   never copied.
 * - A clip has exactly one first set and one second set on offer, and each
 *   level the clip is offered at is covered by both (`content-select.ts`
 *   offers a clip only with both of its sets).
 * - An answer-key element is either open (personal: any reasoned position
 *   meets it) or it says where in the clip its content is established. The
 *   first set asks for basic understanding, so each of its questions has at
 *   least one element the clip establishes; the second set has at least one.
 */
import { QUESTION_SKILLS, type EuQuestionSetRow, type EuVideoRow, type ExpectedElement } from "../tables.ts";
import { UNIT_LEVELS } from "../types.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** A YouTube video id: eleven characters of the URL-safe alphabet. */
const YOUTUBE_REF = /^[A-Za-z0-9_-]{11}$/;
/** A YouTube watch address, long or short. The first group is the video id. */
const YOUTUBE_URL = /^https:\/\/(?:(?:www\.|m\.)?youtube\.com\/watch\?(?:[^#]*&)?v=|youtu\.be\/)([A-Za-z0-9_-]{11})(?:[?&#].*)?$/;
/** The moment an address starts at: `t=` or `start=`, in seconds (`8`, `8s`, `1m30s`, `1h2m3s`). */
const START_PARAM = /[?&#](?:t|start)=([0-9hms]+)(?:[&#]|$)/;
const START_PARTS = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/;

/**
 * The video a YouTube watch address names (the id the player needs), and
 * the moment it starts at when it says one. Null when the address is not a
 * YouTube watch address (a Shorts page, an embed address, another site): the
 * same rule the validator applies, so a saved address always passes it.
 */
export function readYouTubeAddress(url: string): { ref: string; start: number | null } | null {
  const address = YOUTUBE_URL.exec(url);
  if (!address) return null;
  const param = START_PARAM.exec(url)?.[1] ?? null;
  let start: number | null = null;
  if (param !== null && /^\d+$/.test(param)) start = Number(param);
  else if (param !== null) {
    const parts = START_PARTS.exec(param);
    if (parts && (parts[1] ?? parts[2] ?? parts[3]) !== undefined) start = Number(parts[1] ?? 0) * 3600 + Number(parts[2] ?? 0) * 60 + Number(parts[3] ?? 0);
  }
  return { ref: address[1], start };
}

const PROVIDERS: readonly string[] = ["youtube", "private"];
const RIGHTS_STATUSES: readonly string[] = ["embed_only", "licensed", "unverified", "not_permitted"];
const TRANSCRIPT_STATUSES: readonly string[] = ["not_stored", "stored_with_permission", "own_recording"];
const ANALYSIS_BASES: readonly string[] = ["multimodal_model", "captions_and_frames", "human"];
const CEFR_LEVELS: readonly string[] = ["A2", "B1", "B2"];
const BANKS: readonly string[] = ["practice", "confidential"];
const REVIEW_STATUSES: readonly string[] = ["ai_draft", "in_review", "approved", "rejected"];
const PUBLICATION_STATUSES: readonly string[] = ["draft", "published", "disabled"];

function isText(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

/** A time in a video: a finite number of seconds, never negative. */
function isSeconds(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

/** The part of a video a student is shown. `to` is null only when neither an end nor a duration is known. */
export interface PlaybackWindow {
  from: number;
  to: number | null;
}

/** The playback range of a clip in seconds: from its start to its end, or to the end of the video. */
export function videoPlaybackWindow(video: Pick<EuVideoRow, "playback_start" | "playback_end" | "duration_seconds">): PlaybackWindow {
  const from = isSeconds(video.playback_start) ? video.playback_start : 0;
  if (isSeconds(video.playback_end) && video.playback_end > from) return { from, to: video.playback_end };
  const duration = video.duration_seconds;
  return { from, to: isSeconds(duration) && duration > 0 ? duration : null };
}

function outside(window: PlaybackWindow, from: number, to: number): boolean {
  return from < window.from || (window.to !== null && to > window.to);
}

/* ------------------------------------------------------------------ */
/* One clip                                                            */
/* ------------------------------------------------------------------ */

/** The problems of one video record. Empty means the record has a valid form. */
export function validateVideo(row: EuVideoRow): string[] {
  const problems: string[] = [];
  const add = (code: string): void => {
    if (!problems.includes(code)) problems.push(code);
  };

  /* identity */
  if (typeof row.id !== "string" || !UUID.test(row.id)) add("id_not_a_uuid");
  if (typeof row.key !== "string" || !SLUG.test(row.key)) add("key_malformed");
  if (!isText(row.title)) add("title_missing");
  if (!isText(row.creator)) add("creator_missing");

  /* where it plays from */
  const provider: string = row.provider;
  if (!PROVIDERS.includes(provider)) add("unknown_provider");
  if (!isText(row.provider_ref)) add("provider_ref_missing");
  if (provider === "youtube") {
    if (isText(row.provider_ref) && !YOUTUBE_REF.test(row.provider_ref)) add("youtube_ref_not_11_characters");
    if (!isText(row.source_url)) add("source_url_missing");
    else if (!row.source_url.startsWith("https://")) add("source_url_not_https");
    else {
      const address = YOUTUBE_URL.exec(row.source_url);
      if (!address) add("source_url_not_a_youtube_watch_address");
      else if (address[1] !== row.provider_ref) add("source_url_names_another_video");
    }
  }

  /* rights */
  const rights: string = row.rights_status;
  if (!RIGHTS_STATUSES.includes(rights)) add("unknown_rights_status");
  // The status is a claim; the notes say what it rests on.
  if (!isText(row.rights_notes)) add("rights_notes_missing");
  // "embed_only" means the provider's own player. A private file has no such player.
  if (rights === "embed_only" && provider === "private") add("embed_only_needs_a_provider_player");
  if (row.official_reference !== null && !isText(row.official_reference)) add("official_reference_blank");

  /* duration and the playback range */
  const length = clipLength(row);
  if (length === null) add("duration_missing");
  const start = row.playback_start;
  const end = row.playback_end;
  if (!isSeconds(start)) add("bad_playback_start");
  else if (length !== null && start >= length) add("playback_start_beyond_duration");
  if (end !== null) {
    if (!isSeconds(end) || (isSeconds(start) && end <= start)) add("bad_playback_end");
    else if (length !== null && end > length) add("playback_end_beyond_duration");
  }

  /* the timeline, the analysis and how it was made */
  analysisSections(row, add);

  /* the transcript: stored only when that is allowed */
  const transcriptStatus: string = row.transcript_status;
  if (!TRANSCRIPT_STATUSES.includes(transcriptStatus)) add("unknown_transcript_status");
  if (row.transcript !== null && row.transcript !== undefined) {
    if (transcriptStatus === "not_stored") add("transcript_stored_without_permission");
    if (rights !== "licensed") add("stored_transcript_needs_licensed_rights");
    if (!isText(row.transcript)) add("transcript_blank");
  } else if (transcriptStatus === "stored_with_permission") {
    add("transcript_status_without_transcript");
  }

  /* levels */
  if (!Array.isArray(row.levels) || row.levels.length === 0) add("levels_empty");
  else {
    const seen = new Set<number>();
    for (const level of row.levels) {
      if (!(UNIT_LEVELS as readonly number[]).includes(level)) add(`unknown_level:${level}`);
      if (seen.has(level)) add(`duplicate_level:${level}`);
      seen.add(level);
    }
  }
  if (row.cefr_level !== null && !CEFR_LEVELS.includes(row.cefr_level)) add("unknown_cefr_level");

  /* status */
  if (!BANKS.includes(row.bank)) add("unknown_bank");
  if (!REVIEW_STATUSES.includes(row.review_status)) add("unknown_review_status");
  if (!PUBLICATION_STATUSES.includes(row.publication_status)) add("unknown_publication_status");
  if (!Number.isInteger(row.content_version) || row.content_version < 1) add("bad_content_version");
  // Approval is an act of a person: it always names who and when.
  if (row.review_status === "approved" && (!isText(row.reviewed_by) || !isText(row.reviewed_at))) add("approved_without_reviewer");
  if (row.availability !== null && row.availability !== undefined) {
    if (!isText(row.availability.checked_at) || typeof row.availability.embeddable !== "boolean") add("availability_malformed");
  }

  return problems;
}

/* ------------------------------------------------------------------ */
/* What a clip's analysis holds                                        */
/* ------------------------------------------------------------------ */

/** The fields of a clip its analysis is made of, with the three that say which part of the video it describes. */
export type VideoAnalysisFields = Pick<
  EuVideoRow,
  "duration_seconds" | "playback_start" | "playback_end" | "events" | "visual_summary" | "spoken_summary" | "main_idea" | "key_facts" | "vocabulary" | "analysis_meta"
>;

/** The length of a video in seconds, or null when it is not known. */
function clipLength(row: Pick<EuVideoRow, "duration_seconds">): number | null {
  return isSeconds(row.duration_seconds) && row.duration_seconds > 0 ? row.duration_seconds : null;
}

/**
 * The problems of a clip's analysis alone: its timeline of what is seen and
 * said, the summaries, the facts and words, and the note of how it was made,
 * measured against the clip's playback range. The same codes, in the same
 * order, that `validateVideo` gives for these fields: it is the check a
 * model's draft passes before it is stored (`usecases/content-analysis.ts`).
 */
export function validateAnalysis(row: VideoAnalysisFields): string[] {
  const problems: string[] = [];
  analysisSections(row, (code) => {
    if (!problems.includes(code)) problems.push(code);
  });
  return problems;
}

function analysisSections(row: VideoAnalysisFields, add: (code: string) => void): void {
  const length = clipLength(row);
  const window = videoPlaybackWindow(row);

  /* the timeline: what is seen and what is said */
  if (!Array.isArray(row.events) || row.events.length === 0) add("events_missing");
  else {
    let earlier: { from: number; to: number } | null = null;
    for (let index = 0; index < row.events.length; index++) {
      const event = row.events[index];
      const n = index + 1;
      if (!event || !isSeconds(event.from) || !isSeconds(event.to) || event.to <= event.from) {
        add(`bad_event_range:${n}`);
        continue;
      }
      if (length !== null && event.to > length) add(`event_beyond_duration:${n}`);
      else if (outside(window, event.from, event.to)) add(`event_outside_playback_range:${n}`);
      if (earlier !== null) {
        if (event.from < earlier.from) add(`events_out_of_order:${n}`);
        else if (event.from < earlier.to) add(`events_overlap:${n}`);
      }
      earlier = { from: event.from, to: event.to };
      // A transcript alone is never enough: every event says what is seen.
      if (!isText(event.visual)) add(`event_visual_missing:${n}`);
      // A silent moment has an empty string here, never a missing value.
      if (typeof event.spoken !== "string") add(`event_spoken_missing:${n}`);
    }
  }

  /* the analysis */
  if (!isText(row.visual_summary)) add("visual_summary_missing");
  if (!isText(row.spoken_summary)) add("spoken_summary_missing");
  if (!isText(row.main_idea)) add("main_idea_missing");
  if (!Array.isArray(row.key_facts) || row.key_facts.length === 0) add("key_facts_missing");
  else if (row.key_facts.some((fact) => !isText(fact))) add("key_fact_blank");

  if (!Array.isArray(row.vocabulary)) add("vocabulary_malformed");
  else {
    const terms = new Set<string>();
    for (const item of row.vocabulary) {
      if (!item || !isText(item.term) || !isText(item.meaning)) {
        add("vocabulary_item_malformed");
        continue;
      }
      const term = item.term.trim().toLowerCase();
      if (terms.has(term)) add(`duplicate_vocabulary_term:${term}`);
      terms.add(term);
      if (item.at === null) continue;
      if (!isSeconds(item.at)) add(`bad_vocabulary_time:${term}`);
      else if (outside(window, item.at, item.at)) add(`vocabulary_time_outside_playback_range:${term}`);
    }
  }

  /* how the analysis was made */
  const meta = row.analysis_meta;
  if (!meta) add("analysis_meta_missing");
  else {
    const basis: string = meta.basis;
    if (!ANALYSIS_BASES.includes(basis)) add("unknown_analysis_basis");
    if (basis === "multimodal_model" && !isText(meta.model)) add("model_analysis_needs_a_model");
    if (!isText(meta.analyzed_at)) add("analysis_time_missing");
    if (!Array.isArray(meta.limitations) || meta.limitations.some((line) => !isText(line))) add("limitations_malformed");
  }
}

/* ------------------------------------------------------------------ */
/* The two sets of a clip                                              */
/* ------------------------------------------------------------------ */

function checkElement(element: ExpectedElement, window: PlaybackWindow, seen: Set<string>, add: (code: string) => void): void {
  const id = element && isText(element.id) ? element.id : "";
  if (!id) add("element_id_missing");
  else if (seen.has(id)) add(`duplicate_element_id:${id}`);
  else seen.add(id);
  const label = id || "?";
  if (!element) return;
  if (!isText(element.element)) add(`element_text_missing:${label}`);
  if (!Array.isArray(element.alternatives) || element.alternatives.some((alternative) => !isText(alternative))) {
    add(`element_alternatives_malformed:${label}`);
  }
  if (typeof element.open !== "boolean") add(`element_open_missing:${label}`);
  const time = element.video_time;
  if (time === undefined || time === null) {
    // What the clip establishes has a place in the clip. Only a personal element goes without one.
    if (element.open === false) add(`clip_element_needs_video_time:${label}`);
    return;
  }
  if (!isSeconds(time.from) || !isSeconds(time.to) || time.to <= time.from) add(`bad_video_time:${label}`);
  else if (outside(window, time.from, time.to)) add(`video_time_outside_playback_range:${label}`);
}

function setProblems(video: EuVideoRow, set: EuQuestionSetRow, window: PlaybackWindow): string[] {
  const problems: string[] = [];
  const add = (code: string): void => {
    if (!problems.includes(code)) problems.push(code);
  };
  const part: string = set.part;

  if (typeof set.id !== "string" || !UUID.test(set.id)) add("id_not_a_uuid");
  if (part !== "C") add("not_a_part_c_set");
  if (set.set_no !== 1 && set.set_no !== 2) add("part_c_needs_set_no");

  /* the lead-in and the two questions */
  if (!isText(set.intro)) add("intro_missing");
  const questions: unknown = set.questions;
  if (!Array.isArray(questions) || questions.length !== 2) add("a_set_has_exactly_two_questions");
  if (Array.isArray(questions)) {
    questions.forEach((question, index) => {
      if (!isText(question)) add(`question_${index + 1}_empty`);
    });
  }

  /* levels and skills */
  if (!Array.isArray(set.levels) || set.levels.length === 0) add("levels_empty");
  else {
    for (const level of set.levels) {
      if (!Array.isArray(video.levels) || !video.levels.includes(level)) add(`level_not_offered_by_clip:${level}`);
    }
  }
  if (!Array.isArray(set.skills) || set.skills.length === 0) add("skills_empty");
  else {
    for (const skill of set.skills) {
      if (!(QUESTION_SKILLS as readonly string[]).includes(skill)) add(`unknown_skill:${skill}`);
    }
  }

  /* status */
  // A practice set would tell students which clip the confidential bank holds.
  if (video.bank === "confidential" && set.bank === "practice") add("practice_set_for_confidential_clip");
  if (set.review_status === "approved" && (!isText(set.reviewed_by) || !isText(set.reviewed_at))) add("approved_without_reviewer");

  /* the answer key */
  const key = set.answer_key;
  if (!key) add("answer_key_missing");
  else {
    const entries: unknown = key.questions;
    if (!Array.isArray(entries) || entries.length !== 2) add("answer_key_needs_one_entry_per_question");
    if (Array.isArray(entries)) {
      const seen = new Set<string>();
      let tiedToClip = false;
      key.questions.forEach((entry, index) => {
        const n = index + 1;
        if (!entry || !Array.isArray(entry.expected) || entry.expected.length === 0) {
          add(`answer_key_question_${n}_empty`);
          return;
        }
        for (const element of entry.expected) checkElement(element, window, seen, add);
        if (typeof entry.notes !== "string") add(`answer_key_question_${n}_notes_missing`);
        const fromClip = entry.expected.some((element) => element && element.open === false);
        if (fromClip) tiedToClip = true;
        // The first set is basic understanding: each question asks for something the clip establishes.
        else if (set.set_no === 1) add(`question_${n}_has_no_clip_element`);
      });
      // In Part C an answer has to be based on the clip, in the second set too.
      if (!tiedToClip) add("set_is_not_tied_to_the_clip");
    }
    if (!Array.isArray(key.guidance) || key.guidance.length === 0 || key.guidance.some((line) => !isText(line))) add("guidance_missing");
  }

  /* the support */
  if (set.support !== null && set.support !== undefined) {
    const { simpler, ideas, language } = set.support;
    if (!Array.isArray(simpler) || simpler.length !== 2 || simpler.some((text) => !isText(text))) add("support_simpler_needs_two");
    if (!Array.isArray(ideas) || ideas.length === 0 || ideas.some((text) => !isText(text))) add("support_ideas_empty");
    if (!Array.isArray(language) || language.length === 0 || language.some((text) => !isText(text))) add("support_language_empty");
  }

  return problems;
}

/** The problems of one Part C set measured against its clip (its playback range, its levels, its bank), without the set's key in front. */
export function validateClipSet(video: EuVideoRow, set: EuQuestionSetRow): string[] {
  return setProblems(video, set, videoPlaybackWindow(video));
}

/**
 * The problems of the question sets that describe one clip: the sets in
 * `sets` whose `video_id` is this clip's id. Other sets are ignored, so a
 * whole bank can be passed in.
 */
export function validateVideoSets(video: EuVideoRow, sets: readonly EuQuestionSetRow[]): string[] {
  const problems: string[] = [];
  const own = sets.filter((set) => set.video_id === video.id);
  // A set that was replaced stays in the table, disabled. Only sets on offer are counted.
  const offered = own.filter((set) => set.publication_status !== "disabled");
  const window = videoPlaybackWindow(video);

  for (const no of [1, 2] as const) {
    const numbered = offered.filter((set) => set.set_no === no);
    if (numbered.length === 0) problems.push(`set_${no}_missing`);
    if (numbered.length > 1) problems.push(`more_than_one_set_${no}`);
    if (numbered.length === 0 || !Array.isArray(video.levels)) continue;
    for (const level of video.levels) {
      if (!numbered.some((set) => Array.isArray(set.levels) && set.levels.includes(level))) problems.push(`level_${level}_has_no_set_${no}`);
    }
  }

  for (const set of own) {
    for (const problem of setProblems(video, set, window)) problems.push(`${set.key}: ${problem}`);
  }
  return problems;
}

/* ------------------------------------------------------------------ */
/* A library                                                           */
/* ------------------------------------------------------------------ */

/**
 * The problems of a library as a whole: every clip's own problems and those
 * of its sets, ids and keys that repeat, and Part C sets that describe a
 * clip the library does not hold. Sets of Parts A and B are ignored.
 */
export function validateVideoLibrary(videos: readonly EuVideoRow[], sets: readonly EuQuestionSetRow[]): string[] {
  const problems: string[] = [];

  const videoIds = new Set<string>();
  const videoKeys = new Set<string>();
  for (const video of videos) {
    for (const problem of validateVideo(video)) problems.push(`${video.key}: ${problem}`);
    for (const problem of validateVideoSets(video, sets)) problems.push(`${video.key}: ${problem}`);
    if (videoIds.has(video.id)) problems.push(`duplicate_video_id:${video.id}`);
    videoIds.add(video.id);
    const versioned = `${video.key}@${video.content_version}`;
    if (videoKeys.has(versioned)) problems.push(`duplicate_video_key:${versioned}`);
    videoKeys.add(versioned);
  }

  const setIds = new Set<string>();
  const setKeys = new Set<string>();
  for (const set of sets) {
    if (set.part !== "C") continue;
    if (setIds.has(set.id)) problems.push(`duplicate_set_id:${set.id}`);
    setIds.add(set.id);
    const versioned = `${set.key}@${set.content_version}`;
    if (setKeys.has(versioned)) problems.push(`duplicate_set_key:${versioned}`);
    setKeys.add(versioned);
    if (!isText(set.video_id) || !videoIds.has(set.video_id)) problems.push(`${set.key}: clip_not_in_library`);
  }

  return problems;
}
