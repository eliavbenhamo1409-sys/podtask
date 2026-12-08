/**
 * The content area, through the dispatcher: writing a clip and its sets,
 * the player check, review, publishing, versions and the built-in content.
 *
 * What these tests hold the server to:
 *  - an unchanged save makes nothing; a change to anything a student may
 *    have met makes a new version, and the old one serves until the new
 *    one is out;
 *  - a clip goes out with both of its sets, after all three are checked,
 *    and a new version of a clip takes the old one's place only once it is
 *    complete;
 *  - a transcript is never stored without a licence, and nothing the
 *    database would refuse gets past the door;
 *  - a person approves only a row with no form problems and only the text
 *    she saw, and an approval is withdrawn only by a rejection that says
 *    why;
 *  - a simulation can be built only once a person stood behind a clip and
 *    both of its sets; a confidential set goes out only approved;
 *  - the audit log holds ids, keys and decisions, never the content.
 *
 * The marks QUESTION-MARK and ANALYSIS-MARK are in the content and must
 * never be in the audit log.
 *
 * Runs on the in-memory store, and again on Postgres (on-postgres.test.ts).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { call, dispatch, EuError, type EuActionName, type EuInput, type EuOutput, type SetFields, type VideoFields } from "../../supabase/functions/_shared/english-unit/index.ts";
import { EU_REGISTRY } from "../../supabase/functions/_shared/english-unit/api/actions.ts";
import { questionSetUsable } from "../../supabase/functions/_shared/english-unit/content-rules.ts";
import { usableClips } from "../../supabase/functions/_shared/english-unit/content-select.ts";
import { BUILTIN_QUESTION_SETS, BUILTIN_VIDEOS } from "../../supabase/functions/_shared/english-unit/content/index.ts";
import { PART_C_SETS } from "../../supabase/functions/_shared/english-unit/content/part-c.ts";
import type { VoiceService } from "../../supabase/functions/_shared/english-unit/services.ts";
import type { AuditAction, EuQuestionSetRow } from "../../supabase/functions/_shared/english-unit/tables.ts";
import { makeWorld, PEOPLE, type TestWorld } from "../../supabase/functions/_shared/english-unit/testing/world.ts";
import type { SessionMode } from "../../supabase/functions/_shared/english-unit/types.ts";

const EDITOR = PEOPLE.editor;

async function go<N extends EuActionName>(w: TestWorld, who: string, name: N, input: EuInput<N>): Promise<EuOutput<N>> {
  return await call(EU_REGISTRY, w.as(who), name, input);
}

async function refused(promise: Promise<unknown>, code: string): Promise<void> {
  try {
    await promise;
  } catch (error) {
    assert.ok(error instanceof EuError, `expected a refusal, got ${String(error)}`);
    assert.equal(error.code, code);
    return;
  }
  assert.fail(`expected ${code}, and the call went through`);
}

/** A clip with a complete analysis, as an editor writes it. */
const CLIP: VideoFields = {
  key: "water-wells",
  title: "How a village found water",
  source_url: "https://www.youtube.com/watch?v=bbbbbbbbbbb",
  provider: "youtube",
  provider_ref: "bbbbbbbbbbb",
  creator: "Test Channel",
  rights_status: "embed_only",
  rights_notes: "Public video with embedding enabled; played only through the provider's player.",
  duration_seconds: 180,
  playback_start: 0,
  playback_end: 150,
  cefr_level: "B1",
  levels: [4, 5],
  events: [
    { from: 0, to: 40, visual: "ANALYSIS-MARK a dry village square", spoken: "ANALYSIS-MARK the narrator names the problem" },
    { from: 40, to: 120, visual: "ANALYSIS-MARK people dig a well together", spoken: "" },
  ],
  visual_summary: "ANALYSIS-MARK what is seen",
  spoken_summary: "ANALYSIS-MARK what is said",
  main_idea: "ANALYSIS-MARK the main idea",
  key_facts: ["ANALYSIS-MARK fact one", "ANALYSIS-MARK fact two"],
  vocabulary: [{ term: "well", meaning: "ANALYSIS-MARK a deep hole for water", at: 12 }],
  bank: "practice",
};

/** One of the clip's two sets, with a valid form. */
function clipSet(no: 1 | 2, videoId: string): SetFields {
  return {
    key: `c.water-wells.set-${no}`,
    part: "C",
    set_no: no,
    video_id: videoId,
    levels: [4, 5],
    topic: "water-wells",
    skills: no === 1 ? ["comprehension", "description"] : ["interpretation", "opinion"],
    intro: `QUESTION-MARK Here is set ${no} of questions about the clip.`,
    questions:
      no === 1
        ? ["QUESTION-MARK What problem does the village have at the start of the clip?", "QUESTION-MARK What do the people do together to solve it?"]
        : ["QUESTION-MARK Why do you think the people work together in the clip?", "QUESTION-MARK What would you do in a village like this one? Explain."],
    keywords: null,
    answer_key: {
      questions: [
        { expected: [{ id: `s${no}.q1`, element: "Names what the clip shows", alternatives: [], open: false, video_time: { from: 0, to: 40 } }], notes: "" },
        no === 1
          ? { expected: [{ id: "s1.q2", element: "Names what the people do", alternatives: ["Describes it in other words"], open: false, video_time: { from: 40, to: 120 } }], notes: "" }
          : { expected: [{ id: "s2.q2", element: "A reasoned position", alternatives: [], open: true, video_time: null }], notes: "" },
      ],
      guidance: ["Answers must rest on the clip."],
    },
    support: null,
    sensitive: false,
    bank: "practice",
  };
}

/** The editable fields of a set, to write a new set from an existing one. */
function fieldsOf(set: EuQuestionSetRow): SetFields {
  const { key, part, set_no, video_id, levels, topic, skills, intro, questions, keywords, answer_key, support, sensitive, bank } = set;
  return { key, part, set_no, video_id, levels, topic, skills, intro, questions, keywords, answer_key, support, sensitive, bank };
}

const videoView = (w: TestWorld, id: string) => go(w, EDITOR, "content.video_view", { video_id: id });
const setView = (w: TestWorld, id: string) => go(w, EDITOR, "content.set_view", { set_id: id });

/** The row's `updated_at`, as a screen that just read it would send it back. */
async function shown(w: TestWorld, kind: "video" | "set", id: string): Promise<string> {
  return kind === "video" ? (await videoView(w, id)).video.updated_at : (await setView(w, id)).set.updated_at;
}

async function publish(w: TestWorld, kind: "video" | "set", id: string, on = true): Promise<{ published: boolean; blockers: string[] }> {
  return await go(w, EDITOR, "content.publish", { kind, id, publish: on, updated_at: await shown(w, kind, id) });
}

async function review(w: TestWorld, kind: "video" | "set", id: string, decision: "in_review" | "approved" | "rejected", note = ""): Promise<void> {
  await go(w, EDITOR, "content.review", { kind, id, decision, note, updated_at: await shown(w, kind, id) });
}

async function checkPlayer(w: TestWorld, videoId: string): Promise<void> {
  const view = await videoView(w, videoId);
  await go(w, EDITOR, "content.video_playback", { video_id: videoId, provider_ref: view.video.provider_ref, embeddable: true, detail: "played in the editor's browser" });
}

interface Clip {
  videoId: string;
  set1: string;
  set2: string;
}

async function writeClip(w: TestWorld): Promise<Clip> {
  const { video_id } = await go(w, EDITOR, "content.video_save", { fields: CLIP });
  const { set_id: set1 } = await go(w, EDITOR, "content.set_save", { fields: clipSet(1, video_id) });
  const { set_id: set2 } = await go(w, EDITOR, "content.set_save", { fields: clipSet(2, video_id) });
  return { videoId: video_id, set1, set2 };
}

async function publishedClip(w: TestWorld): Promise<Clip> {
  const clip = await writeClip(w);
  await checkPlayer(w, clip.videoId);
  assert.deepEqual(await publish(w, "video", clip.videoId), { published: true, blockers: [] });
  return clip;
}

async function logged(w: TestWorld, action: AuditAction) {
  return await w.store.find("eu_audit_log", { where: { action }, orderBy: "at" });
}

/** The clips a session at level 5 may be built from, in a mode. */
async function served(w: TestWorld, mode: SessionMode = "practice"): Promise<Clip[]> {
  return (await usableClips(w.store, { level: 5, mode })).map((clip) => ({ videoId: clip.video.id, set1: clip.c1.id, set2: clip.c2.id }));
}

/* ------------------------------------------------------------------ */

test("a clip is written as a draft and goes out once its player was checked, together with both of its sets", async () => {
  const w = await makeWorld();
  const clip = await writeClip(w);
  const draft = await videoView(w, clip.videoId);
  assert.deepEqual([draft.video.publication_status, draft.video.review_status, draft.video.created_by, draft.video.content_version], ["draft", "in_review", EDITOR, 1]);
  assert.equal(draft.video.analysis_meta?.basis, "human", "an analysis written in the content screens is a person's");
  assert.equal(draft.video.availability, null);
  assert.deepEqual(
    draft.sets.map((set) => set.id),
    [clip.set1, clip.set2],
  );
  assert.deepEqual(draft.status.publish_blockers, ["playback_not_verified"]);
  assert.deepEqual(draft.status.simulation_blockers, ["not_published", "not_approved_by_a_person"]);
  assert.deepEqual(draft.reviews, []);
  assert.deepEqual(draft.offered, [clip.set1, clip.set2], "the clip offers both of its sets");
  // The content screen plays what a student's player gets, field by field, and nothing of the analysis.
  const v = draft.video;
  const player = { video_id: v.id, provider: v.provider, provider_ref: v.provider_ref, title: v.title, creator: v.creator, source_url: v.source_url, start: v.playback_start, end: v.playback_end };
  assert.deepEqual(draft.clip, player);
  assert.deepEqual((await setView(w, clip.set2)).clip, player, "a Part C set carries its clip's player");

  // A set of a clip that is not out yet goes out with its clip, never on its own.
  assert.deepEqual((await setView(w, clip.set1)).status.publish_blockers, ["clip_not_published"]);
  assert.deepEqual(await publish(w, "set", clip.set1), { published: false, blockers: ["clip_not_published"] });

  const before = await w.store.count("eu_audit_log");
  assert.deepEqual(await publish(w, "video", clip.videoId), { published: false, blockers: ["playback_not_verified"] });
  assert.equal(await w.store.count("eu_audit_log"), before, "a refused publication writes nothing");
  assert.deepEqual(await served(w), []);

  // The check speaks for the video the player was pointed at, and for nothing else.
  await refused(go(w, EDITOR, "content.video_playback", { video_id: clip.videoId, provider_ref: "ccccccccccc", embeddable: true, detail: "played" }), "content_changed");
  await checkPlayer(w, clip.videoId);
  assert.equal((await videoView(w, clip.videoId)).video.availability?.embeddable, true);

  // A screen that still shows the row from before the check is told to read it again.
  await refused(go(w, EDITOR, "content.publish", { kind: "video", id: clip.videoId, publish: true, updated_at: draft.video.updated_at }), "content_changed");
  assert.deepEqual(await publish(w, "video", clip.videoId), { published: true, blockers: [] });
  for (const id of [clip.set1, clip.set2]) assert.equal((await setView(w, id)).set.publication_status, "published");
  assert.deepEqual(await served(w), [clip]);
  assert.deepEqual(await served(w, "exam"), [], "a simulation never uses a clip that no person approved");

  // Publishing again changes nothing and logs nothing.
  const publications = (await logged(w, "content.publish")).length;
  assert.deepEqual(await publish(w, "video", clip.videoId), { published: true, blockers: [] });
  assert.equal((await logged(w, "content.publish")).length, publications);

  const home = await go(w, EDITOR, "content.home", {});
  const listed = home.videos.find((video) => video.id === clip.videoId);
  assert.ok(listed);
  assert.deepEqual([listed.seconds, listed.sets, listed.publication_status, listed.publish_blockers], [150, 2, "published", []]);
  assert.equal(home.analysis_available, false, "no automatic analysis is wired, and the screens must not offer one");
});

test("a new version of a clip takes the old one's place only once it is complete", async () => {
  const w = await makeWorld();
  const old = await publishedClip(w);
  const first = await videoView(w, old.videoId);

  // A published clip is never edited: the change makes version 2, a draft with its own copies of the sets.
  const { video_id: v2 } = await go(w, EDITOR, "content.video_save", { video_id: old.videoId, updated_at: first.video.updated_at, fields: { title: "How a village found water, again" } });
  assert.notEqual(v2, old.videoId);
  const next = await videoView(w, v2);
  assert.deepEqual([next.video.content_version, next.video.publication_status, next.video.review_status], [2, "draft", "in_review"]);
  assert.deepEqual(next.video.availability, first.video.availability, "the player check stands while the player points at the same video");
  assert.deepEqual(
    next.sets.map((set) => [set.key, set.content_version, set.publication_status, set.video_id]),
    [
      ["c.water-wells.set-1", 2, "draft", v2],
      ["c.water-wells.set-2", 2, "draft", v2],
    ],
  );
  assert.equal((await videoView(w, old.videoId)).video.title, CLIP.title, "the old row is not touched");
  assert.deepEqual(await served(w), [old], "the old clip serves until the new one is out");
  // Both pages know every version of the clip, newest first: a screen edits only the newest.
  const versions = [
    [v2, 2, "draft"],
    [old.videoId, 1, "published"],
  ];
  assert.deepEqual(
    next.versions.map((row) => [row.id, row.content_version, row.publication_status]),
    versions,
  );
  assert.deepEqual(
    (await videoView(w, old.videoId)).versions.map((row) => [row.id, row.content_version, row.publication_status]),
    versions,
  );

  // A copied set cannot go out before its clip, so it never takes a set away from the clip in use.
  const [copy1, copy2] = next.sets;
  assert.deepEqual(await publish(w, "set", copy1.id), { published: false, blockers: ["clip_not_published"] });

  // A problem in one of the sets holds the whole clip back: a broken form, or a topic the product keeps out.
  await go(w, EDITOR, "content.set_save", { set_id: copy2.id, updated_at: copy2.updated_at, fields: { questions: [copy2.questions[0], ""] } });
  const held = await publish(w, "video", v2);
  assert.equal(held.published, false);
  assert.ok(held.blockers.includes("c.water-wells.set-2: question_2_empty"), JSON.stringify(held.blockers));
  await go(w, EDITOR, "content.set_save", { set_id: copy2.id, updated_at: await shown(w, "set", copy2.id), fields: { questions: [copy2.questions[0], "What would the army do in a village like this one? Explain."] } });
  const kept = await publish(w, "video", v2);
  assert.deepEqual(kept, { published: false, blockers: ["c.water-wells.set-2: excluded_topic:military_and_security"] });
  assert.deepEqual(await served(w), [old]);

  // Mended, the clip goes out with both sets, and the old version and its sets are taken out.
  await go(w, EDITOR, "content.set_save", { set_id: copy2.id, updated_at: await shown(w, "set", copy2.id), fields: { questions: copy2.questions } });
  assert.deepEqual(await publish(w, "video", v2), { published: true, blockers: [] });
  assert.deepEqual(await served(w), [{ videoId: v2, set1: copy1.id, set2: copy2.id }]);
  assert.equal((await videoView(w, old.videoId)).video.publication_status, "disabled");
  for (const id of [old.set1, old.set2]) assert.equal((await setView(w, id)).set.publication_status, "disabled");

  const entry = (await logged(w, "content.publish")).at(-1);
  assert.ok(entry);
  assert.equal(entry.target_id, v2);
  assert.deepEqual(entry.details.published, { videos: [v2], sets: [copy1.id, copy2.id] });
  const disabled = entry.details.disabled as { videos: string[]; sets: string[] };
  assert.deepEqual([disabled.videos, [...disabled.sets].sort()], [[old.videoId], [old.set1, old.set2].sort()]);
});

test("a publication cut short leaves the clip in use serving, and publishing again finishes it", async () => {
  const w = await makeWorld();
  const old = await publishedClip(w);
  const { video_id: v2 } = await go(w, EDITOR, "content.video_save", { video_id: old.videoId, updated_at: await shown(w, "video", old.videoId), fields: { title: "How a village found water, again" } });
  const [copy1, copy2] = (await videoView(w, v2)).sets;

  // Someone changes the second set while the clip is being published: its step finds the row changed.
  const store = new Proxy(w.store, {
    get(target, prop) {
      if (prop === "update") {
        return async (table: string, id: string, patch: Record<string, unknown>, expect?: Record<string, unknown>) =>
          table === "eu_question_sets" && id === copy2.id && patch.publication_status === "published" ? null : await target.update(table as never, id, patch as never, expect as never);
      }
      const value = Reflect.get(target, prop);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  const cut = { ...w.as(EDITOR), store };
  await refused(call(EU_REGISTRY, cut, "content.publish", { kind: "video", id: v2, publish: true, updated_at: await shown(w, "video", v2) }), "content_changed");
  assert.equal((await videoView(w, v2)).video.publication_status, "published");
  assert.equal((await setView(w, copy1.id)).set.publication_status, "published");
  assert.equal((await setView(w, copy2.id)).set.publication_status, "draft");
  // Nothing was taken out yet: the clip in use still serves, whole.
  assert.deepEqual(await served(w), [old]);
  assert.equal((await videoView(w, old.videoId)).video.publication_status, "published");

  assert.deepEqual(await publish(w, "video", v2), { published: true, blockers: [] });
  assert.deepEqual(await served(w), [{ videoId: v2, set1: copy1.id, set2: copy2.id }]);
  assert.equal((await videoView(w, old.videoId)).video.publication_status, "disabled");
});

test("a corrected set of a clip in use goes out on its own, in place of the set it corrects", async () => {
  const w = await makeWorld();
  const clip = await publishedClip(w);
  const seen = await setView(w, clip.set1);
  const { set_id: fixed } = await go(w, EDITOR, "content.set_save", { set_id: clip.set1, updated_at: seen.set.updated_at, fields: { intro: "QUESTION-MARK Here is the first set, in other words." } });
  assert.notEqual(fixed, clip.set1);
  const row = (await setView(w, fixed)).set;
  assert.deepEqual([row.content_version, row.video_id, row.publication_status, row.review_status, row.origin], [2, clip.videoId, "draft", "in_review", "authored"]);

  // One draft per piece of content: a second change goes to that draft, which the old version's page names.
  await refused(go(w, EDITOR, "content.set_save", { set_id: clip.set1, updated_at: seen.set.updated_at, fields: { intro: "QUESTION-MARK Yet another wording." } }), "draft_version_exists");
  assert.deepEqual(
    (await setView(w, clip.set1)).versions.map((version) => [version.id, version.content_version, version.publication_status]),
    [
      [fixed, 2, "draft"],
      [clip.set1, 1, "published"],
    ],
  );
  assert.deepEqual(await served(w), [clip], "students keep the set in use while its correction is a draft");
  assert.deepEqual((await videoView(w, clip.videoId)).offered, [fixed, clip.set2], "the clip offers the corrected set, which goes out in place of the one in use");

  assert.deepEqual(await publish(w, "set", fixed), { published: true, blockers: [] });
  assert.equal((await setView(w, clip.set1)).set.publication_status, "disabled");
  assert.deepEqual(await served(w), [{ videoId: clip.videoId, set1: fixed, set2: clip.set2 }]);
});

test("a clip is named by its YouTube watch address: the player's id is read from it, a new clip starts where it says, and anything else is refused", async () => {
  const w = await makeWorld();
  const raw = (input: unknown) => dispatch(EU_REGISTRY, w.as(EDITOR), "content.video_save", input);
  const row = async (id: string) => (await videoView(w, id)).video;

  // The id is never typed: it is read from the address, short or long. `t=` is where a new clip starts.
  const short = await go(w, EDITOR, "content.video_save", { fields: { key: "short-address", title: "A clip", source_url: "https://youtu.be/YcvzsSyuMRk?si=abc&t=8" } });
  assert.deepEqual([(await row(short.video_id)).provider_ref, (await row(short.video_id)).playback_start], ["YcvzsSyuMRk", 8]);
  const long = await go(w, EDITOR, "content.video_save", { fields: { key: "long-address", title: "A clip", source_url: "https://www.youtube.com/watch?v=BCHhwxvQqxg&t=1m5s" } });
  assert.deepEqual([(await row(long.video_id)).provider_ref, (await row(long.video_id)).playback_start], ["BCHhwxvQqxg", 65]);
  const own = await go(w, EDITOR, "content.video_save", { fields: { key: "own-start", title: "A clip", source_url: "https://www.youtube.com/watch?v=QJB0nmEjbDY&t=8s", playback_start: 3 } });
  assert.equal((await row(own.video_id)).playback_start, 3, "a start the editor gave is kept");
  const plain = await go(w, EDITOR, "content.video_save", { fields: { key: "no-start", title: "A clip", source_url: "https://m.youtube.com/watch?feature=share&v=QJB0nmEjbDY" } });
  assert.deepEqual([(await row(plain.video_id)).provider_ref, (await row(plain.video_id)).playback_start], ["QJB0nmEjbDY", 0]);

  // Anything that is not a YouTube watch address is refused before anything is stored.
  for (const address of ["https://www.youtube.com/shorts/YcvzsSyuMRk", "https://www.youtube.com/embed/YcvzsSyuMRk", "http://youtu.be/YcvzsSyuMRk", "https://vimeo.com/76979871", "YcvzsSyuMRk", ""]) {
    await refused(raw({ fields: { key: "refused", title: "A clip", source_url: address } }), "source_url_not_a_youtube_watch_address");
  }
  await refused(raw({ fields: { key: "refused", title: "A clip", source_url: "https://youtu.be/YcvzsSyuMRk", provider_ref: "BCHhwxvQqxg" } }), "source_url_names_another_video");
  assert.equal(await w.store.count("eu_videos"), 4);

  // A new address on a draft moves the player; its start is the editor's, not the address's.
  const before = await row(short.video_id);
  await go(w, EDITOR, "content.video_save", { video_id: short.video_id, updated_at: before.updated_at, fields: { source_url: "https://youtu.be/BCHhwxvQqxg?t=30" } });
  const after = await row(short.video_id);
  assert.deepEqual([after.id, after.provider_ref, after.playback_start], [short.video_id, "BCHhwxvQqxg", 8]);
  await refused(raw({ video_id: short.video_id, updated_at: after.updated_at, fields: { source_url: "https://example.com/video" } }), "source_url_not_a_youtube_watch_address");
  assert.ok(after.source_url.includes(after.provider_ref), "a saved address always names the video the player plays");
});

test("an unchanged save makes nothing, and a draft keeps its review until its text changes", async () => {
  const w = await makeWorld();
  const clip = await publishedClip(w);
  const s2 = (await setView(w, clip.set2)).set;
  const sets = await w.store.count("eu_question_sets");
  const saves = (await logged(w, "content.save")).length;
  const same = await go(w, EDITOR, "content.set_save", { set_id: clip.set2, updated_at: s2.updated_at, fields: { intro: s2.intro, questions: s2.questions, levels: [4, 5] } });
  assert.equal(same.set_id, clip.set2);
  assert.equal(await w.store.count("eu_question_sets"), sets, "no new version of a published set");
  const v = (await videoView(w, clip.videoId)).video;
  assert.equal((await go(w, EDITOR, "content.video_save", { video_id: clip.videoId, updated_at: v.updated_at, fields: { title: v.title, events: v.events } })).video_id, clip.videoId);
  assert.equal(await w.store.count("eu_videos"), 1, "nor of a published clip (the analysis did not change either)");
  assert.equal((await logged(w, "content.save")).length, saves, "and nothing is logged");

  const w2 = await makeWorld();
  const drafts = await writeClip(w2);
  await review(w2, "set", drafts.set1, "approved");
  let row = (await setView(w2, drafts.set1)).set;
  assert.deepEqual([row.review_status, row.reviewed_by], ["approved", EDITOR]);
  await go(w2, EDITOR, "content.set_save", { set_id: drafts.set1, updated_at: row.updated_at, fields: { topic: row.topic } });
  row = (await setView(w2, drafts.set1)).set;
  assert.equal(row.review_status, "approved", "an unchanged save is not an edit");
  await go(w2, EDITOR, "content.set_save", { set_id: drafts.set1, updated_at: row.updated_at, fields: { intro: "QUESTION-MARK A new lead-in for the first set." } });
  row = (await setView(w2, drafts.set1)).set;
  assert.deepEqual([row.id, row.review_status, row.reviewed_by, row.reviewed_at], [drafts.set1, "in_review", null, null], "the approval covered the old text, not the new one");

  // An analysis changed by a person is a person's, and keeps what the analysis before it could not establish.
  const before = (await videoView(w2, drafts.videoId)).video;
  await go(w2, EDITOR, "content.video_save", { video_id: drafts.videoId, updated_at: before.updated_at, fields: { main_idea: "ANALYSIS-MARK a better main idea" } });
  const after = (await videoView(w2, drafts.videoId)).video;
  assert.equal(after.analysis_meta?.basis, "human");
  assert.notEqual(after.analysis_meta?.analyzed_at, before.analysis_meta?.analyzed_at);
});

test("the door: no transcript without a licence, nothing the database would refuse, no status from the client", async () => {
  const w = await makeWorld();
  const raw = (name: EuActionName, input: unknown) => dispatch(EU_REGISTRY, w.as(EDITOR), name, input);
  const words = "Every word the narrator says.";

  // A transcript is a copy of the clip: never for a clip that is only embeddable, and only with a status that allows it.
  await refused(raw("content.video_save", { fields: { ...CLIP, transcript: words } }), "transcript_needs_a_licence");
  await refused(raw("content.video_save", { fields: { ...CLIP, rights_status: "licensed", transcript: words } }), "transcript_needs_a_licence");
  const licensed = await go(w, EDITOR, "content.video_save", { fields: { ...CLIP, key: "licensed-clip", rights_status: "licensed", transcript_status: "stored_with_permission", transcript: words } });
  // When the licence goes, the copy goes with it.
  await refused(raw("content.video_save", { video_id: licensed.video_id, updated_at: await shown(w, "video", licensed.video_id), fields: { rights_status: "embed_only" } }), "transcript_needs_a_licence");
  await go(w, EDITOR, "content.video_save", { video_id: licensed.video_id, updated_at: await shown(w, "video", licensed.video_id), fields: { rights_status: "embed_only", transcript: null, transcript_status: "not_stored" } });
  assert.equal((await videoView(w, licensed.video_id)).video.transcript, null);

  // A set points at a clip that exists, in both stores.
  await refused(raw("content.set_save", { fields: clipSet(1, "dddddddd-0000-4000-a000-000000000099") }), "video_not_found");
  // Statuses change only through review and publishing; an inherited key is not a field.
  await refused(raw("content.set_save", { fields: { key: "a.school.x", part: "A", review_status: "approved" } }), "fields_unknown_field");
  await refused(raw("content.set_save", JSON.parse('{"fields": {"key": "a.school.x", "part": "A", "__proto__": {"review_status": "approved"}}}')), "fields_unknown_field");
  // What Postgres would refuse is refused at the door, the same way on both stores.
  await refused(raw("content.set_save", { fields: { key: "a.school.x", part: "A", questions: ["One?", "Two?", "Three?"] } }), "questions_too_long");
  await refused(raw("content.set_save", { fields: { key: "a.school.x", part: "A", set_no: 3 } }), "set_no_not_allowed");
  await refused(raw("content.video_save", { fields: { ...CLIP, key: "nul-clip", title: "A\u0000B" } }), "title_malformed");
  await refused(raw("content.video_save", { fields: { ...CLIP, key: "half-pair", title: "A\ud800B" } }), "title_malformed");
  await refused(raw("content.video_save", { fields: { ...CLIP, key: "minus", playback_start: -1 } }), "playback_start_out_of_range");
  await refused(raw("content.video_save", { fields: { ...CLIP, key: "bad-event", events: [{ from: 0, to: "40", visual: "x", spoken: "" }] } }), "events_to_out_of_range");
  // A new row needs its key (and a set its part); a key names one piece of content.
  await refused(raw("content.video_save", { fields: { title: "No key" } }), "key_required");
  await refused(raw("content.set_save", { fields: { key: "a.school.x" } }), "part_required");
  await refused(raw("content.video_save", { fields: { ...CLIP, key: "licensed-clip" } }), "key_taken");
  // An edit names the row as the screen showed it.
  await refused(raw("content.video_save", { video_id: licensed.video_id, fields: { title: "x" } }), "updated_at_must_be_a_time");
  await refused(raw("content.video_save", { video_id: licensed.video_id, updated_at: "2020-01-01T00:00:00.000Z", fields: { title: "x" } }), "content_changed");

  assert.equal(await w.store.count("eu_videos"), 1);
  assert.equal(await w.store.count("eu_question_sets"), 0);
  assert.equal((await logged(w, "content.save")).length, 2);
});

test("a person approves only a row without form problems, and an approval is withdrawn only by a rejection that says why", async () => {
  const w = await makeWorld();
  const { video_id: bare } = await go(w, EDITOR, "content.video_save", { fields: { key: "bare-clip", title: "A clip with no analysis yet" } });
  const bareView = await videoView(w, bare);
  assert.equal(bareView.video.analysis_meta, null);
  assert.ok(bareView.status.publish_blockers.includes("analysis_meta_missing") && bareView.status.publish_blockers.includes("rights_not_established"));
  await refused(review(w, "video", bare, "approved"), "content_has_problems");
  assert.equal((await videoView(w, bare)).video.review_status, "in_review");

  const clip = await writeClip(w);
  const seen = await videoView(w, clip.videoId);
  await review(w, "video", clip.videoId, "approved", "Watched the whole clip; the events match.");
  const approved = await videoView(w, clip.videoId);
  assert.deepEqual([approved.video.review_status, approved.video.reviewed_by], ["approved", EDITOR]);
  assert.ok(approved.video.reviewed_at);
  assert.deepEqual(
    approved.reviews.map((entry) => [entry.decision, entry.note, entry.reviewer_name]),
    [["approved", "Watched the whole clip; the events match.", "Content Editor"]],
  );

  // A decision on a row that changed since the reviewer's screen read it: refused.
  await refused(go(w, EDITOR, "content.review", { kind: "video", id: clip.videoId, decision: "rejected", note: "Wrong times.", updated_at: seen.video.updated_at }), "content_changed");
  await refused(review(w, "video", clip.videoId, "in_review"), "approval_is_withdrawn_by_rejection");
  await refused(review(w, "video", clip.videoId, "rejected"), "note_too_short");
  await review(w, "video", clip.videoId, "rejected", "The second event starts at 50, not 40.");
  const rejected = await videoView(w, clip.videoId);
  assert.deepEqual([rejected.video.review_status, rejected.video.reviewed_by], ["rejected", EDITOR]);
  assert.deepEqual(
    rejected.reviews.map((entry) => entry.decision),
    ["approved", "rejected"],
  );
  assert.ok(rejected.status.publish_blockers.includes("rejected_in_review"));

  // Back to review: nobody stands behind the row now.
  await review(w, "video", clip.videoId, "in_review");
  const back = (await videoView(w, clip.videoId)).video;
  assert.deepEqual([back.review_status, back.reviewed_by, back.reviewed_at], ["in_review", null, null]);
  // The same decision twice is one decision.
  const decisions = (await logged(w, "content.review")).length;
  await review(w, "video", clip.videoId, "in_review");
  assert.equal((await logged(w, "content.review")).length, decisions);
});

test("a simulation can be built only once a person stood behind a clip and both of its sets; a rejection takes the clip out at once", async () => {
  const w = await makeWorld();
  await go(w, PEOPLE.admin, "content.install_builtin", {});
  const clip = await publishedClip(w);
  const level5 = async () => (await go(w, EDITOR, "content.home", {})).simulation.find((entry) => entry.level === 5);
  // The built-in Part A and Part B sets are published, not approved: a simulation may use them, and would not count as a full one.
  const unapproved = ["part_a_not_approved", "part_b_not_approved"];
  assert.deepEqual(await level5(), { level: 5, ready: false, blockers: ["no_approved_clip"], full_blockers: unapproved });
  await review(w, "video", clip.videoId, "approved");
  await review(w, "set", clip.set1, "approved");
  assert.deepEqual((await level5())?.blockers, ["no_approved_clip"], "one approved set is not enough");
  await review(w, "set", clip.set2, "approved");
  assert.deepEqual(await level5(), { level: 5, ready: true, blockers: [], full_blockers: unapproved });
  assert.deepEqual(await served(w, "exam"), [clip]);

  await review(w, "set", clip.set2, "rejected", "Question 2 gives the answer away.");
  assert.deepEqual(await served(w), []);
  assert.deepEqual(await served(w, "exam"), []);
  assert.deepEqual((await level5())?.blockers, ["no_approved_clip"]);
  // A rejected set is no longer one the clip offers, and the clip's own status says what it lacks.
  assert.deepEqual((await videoView(w, clip.videoId)).status.publish_blockers, ["set_2_missing"]);
  assert.equal((await go(w, EDITOR, "content.home", {})).videos.find((video) => video.id === clip.videoId)?.sets, 1);
});

test("a simulation takes the sets a person approved first, and counts as a full one as soon as each part has enough of them", async () => {
  const w = await makeWorld({ aiConsent: true });
  await go(w, PEOPLE.admin, "content.install_builtin", {});
  const clip = await publishedClip(w);
  await review(w, "video", clip.videoId, "approved");
  await review(w, "set", clip.set1, "approved");
  await review(w, "set", clip.set2, "approved");
  const level5 = async () => (await go(w, EDITOR, "content.home", {})).simulation.find((entry) => entry.level === 5);
  assert.deepEqual((await level5())?.full_blockers, ["part_a_not_approved", "part_b_not_approved"]);

  // The last sets in key order: what a student has not had comes first, then key order, so novelty alone would never reach them.
  const at5 = (part: "A" | "B") => BUILTIN_QUESTION_SETS.filter((set) => set.part === part && set.levels.includes(5)).sort((a, b) => (a.key < b.key ? -1 : 1));
  const partA = at5("A");
  const partB = at5("B");
  const lastA = partA[partA.length - 1];
  const otherA = [...partA].reverse().find((set) => set.topic !== lastA.topic);
  const lastB = partB[partB.length - 1];
  assert.ok(otherA && lastA.key !== partA[0].key && lastB.key !== partB[0].key);
  await review(w, "set", lastA.id, "approved");
  assert.deepEqual((await level5())?.full_blockers, ["part_a_not_approved", "part_b_not_approved"], "one approved Part A set is not enough: the exam offers two, on different topics");
  await review(w, "set", otherA.id, "approved");
  assert.deepEqual((await level5())?.full_blockers, ["part_b_not_approved"]);
  const toHer = async () => {
    const view = await go(w, PEOPLE.noa, "student.simulation_view", {});
    return [view.available, view.full];
  };
  assert.deepEqual(await toHer(), [true, false], "she is told before she starts that the result would have no total");
  await review(w, "set", lastB.id, "approved");
  assert.deepEqual(await level5(), { level: 5, ready: true, blockers: [], full_blockers: [] });
  assert.deepEqual(await toHer(), [true, true]);

  const exam = await go(w, PEOPLE.noa, "student.session_start", { kind: "simulation", mode: "exam" });
  const form = (await w.store.get("eu_sessions", exam.session_id))?.form ?? [];
  const slot = (response: string) => form.find((entry) => entry.response === response);
  assert.deepEqual(slot("A")?.offered.map((ref) => ref.question_set_id).sort(), [lastA.id, otherA.id].sort());
  assert.equal(slot("B")?.chosen?.question_set_id, lastB.id);

  // Practice goes by novelty alone: a set nobody approved comes first if she has not had it.
  const practice = await go(w, PEOPLE.lior, "student.session_start", { kind: "part", mode: "practice", part: "B" });
  const practised = (await w.store.get("eu_sessions", practice.session_id))?.form ?? [];
  assert.equal(practised.find((entry) => entry.response === "B")?.chosen?.question_set_id, partB[0].id);
});

test("a confidential set goes out only once a person approved it, and never reaches practice", async () => {
  const w = await makeWorld();
  await go(w, PEOPLE.admin, "content.install_builtin", {});
  const source = BUILTIN_QUESTION_SETS.find((set) => set.part === "A");
  assert.ok(source);
  const { set_id } = await go(w, EDITOR, "content.set_save", { fields: { ...fieldsOf(source), key: `a.${source.topic}.exam-only`, bank: "confidential" } });
  assert.deepEqual(await publish(w, "set", set_id), { published: false, blockers: ["not_approved_by_a_person"] });
  await review(w, "set", set_id, "approved");
  assert.deepEqual(await publish(w, "set", set_id), { published: true, blockers: [] });
  const view = await setView(w, set_id);
  assert.equal(view.clip, null, "a Part A set has no clip");
  const row = view.set;
  assert.deepEqual([questionSetUsable(row, "learning"), questionSetUsable(row, "practice"), questionSetUsable(row, "exam")], [false, false, true]);
});

test("taking content out and bringing it back", async () => {
  const w = await makeWorld();
  const clip = await publishedClip(w);
  assert.deepEqual(await publish(w, "video", clip.videoId, false), { published: false, blockers: [] });
  assert.deepEqual(await served(w), []);
  for (const id of [clip.set1, clip.set2]) assert.equal((await setView(w, id)).set.publication_status, "published", "a clip's sets wait for their clip");
  const removals = (await logged(w, "content.disable")).length;
  assert.deepEqual(await publish(w, "video", clip.videoId, false), { published: false, blockers: [] });
  assert.equal((await logged(w, "content.disable")).length, removals, "taking out what is out logs nothing");
  assert.deepEqual(await publish(w, "video", clip.videoId), { published: true, blockers: [] });
  assert.deepEqual(await served(w), [clip]);

  // One set out takes the clip out; publishing the set again brings the clip back.
  await publish(w, "set", clip.set2, false);
  assert.deepEqual(await served(w), []);
  assert.deepEqual((await videoView(w, clip.videoId)).status.publish_blockers, ["set_2_missing"]);
  assert.deepEqual(await publish(w, "set", clip.set2), { published: true, blockers: [] });
  assert.deepEqual(await served(w), [clip]);
});

test("the built-in content: installed by an administrator, once, and never over a person's edit", async () => {
  const w = await makeWorld();
  await refused(go(w, EDITOR, "content.install_builtin", {}), "forbidden");
  const builtin = BUILTIN_VIDEOS.length + BUILTIN_QUESTION_SETS.length;
  assert.deepEqual(await go(w, PEOPLE.admin, "content.install_builtin", {}), { installed: builtin, updated: 0 });
  assert.deepEqual(await go(w, PEOPLE.admin, "content.install_builtin", {}), { installed: 0, updated: 0 });
  assert.equal((await logged(w, "content.install")).length, 1, "an installation that adds nothing is not logged");

  let home = await go(w, EDITOR, "content.home", {});
  assert.deepEqual(home.builtin, { available: builtin, installed: builtin, outdated: 0 });
  const listed = home.sets.find((set) => set.id === BUILTIN_QUESTION_SETS[0].id);
  assert.ok(listed);
  assert.deepEqual(
    [listed.origin, listed.review_status, listed.publication_status, listed.publish_blockers, listed.simulation_blockers],
    ["builtin", "ai_draft", "published", [], ["not_approved_by_a_person"]],
  );

  // An editor's change is a new version of her own; the built-in row stays as the code has it.
  const source = BUILTIN_QUESTION_SETS[0];
  const { set_id } = await go(w, EDITOR, "content.set_save", { set_id: source.id, updated_at: await shown(w, "set", source.id), fields: { intro: "QUESTION-MARK A new lead-in." } });
  const mine = (await setView(w, set_id)).set;
  assert.deepEqual([mine.origin, mine.content_version, mine.publication_status, mine.created_by], ["authored", 2, "draft", EDITOR]);
  assert.deepEqual(await go(w, PEOPLE.admin, "content.install_builtin", {}), { installed: 0, updated: 0 });
  assert.equal((await setView(w, set_id)).set.intro, "QUESTION-MARK A new lead-in.");
  home = await go(w, EDITOR, "content.home", {});
  assert.equal(home.sets.length, BUILTIN_QUESTION_SETS.length + 1);
  assert.equal(home.builtin.outdated, 0);
});

test("the built-in clips, from installation to a simulation: played by a person, published, practised, approved", async () => {
  const told: string[] = [];
  const voice: VoiceService = {
    engine: "realtime",
    async mint(input) {
      told.push(input.instructions);
      return { engine: "realtime", model: "voice-test", client_secret: "ek_test_clips", expires_at: "2026-12-08T12:00:00.000Z" };
    },
  };
  const w = await makeWorld({ aiConsent: true, services: { voice } });
  const [water, zebras, hearing] = BUILTIN_VIDEOS;
  const setsOf = (videoId: string) => PART_C_SETS.filter((set) => set.video_id === videoId);
  await go(w, PEOPLE.admin, "content.install_builtin", {});

  // Installed, nothing of Part C is open: no clip has been played in the product's own player yet.
  const partsOpen = async (who: string) => (await go(w, who, "student.home", {})).parts.map((part) => part.available);
  const simulation = async (who: string) => (await go(w, who, "student.simulation_view", {})).blockers;
  assert.deepEqual(await partsOpen(PEOPLE.noa), [true, true, false]);
  assert.deepEqual(await simulation(PEOPLE.noa), ["no_approved_clip"]);
  await refused(go(w, PEOPLE.noa, "student.session_start", { kind: "part", mode: "practice", part: "C" }), "no_published_clip");
  for (const video of BUILTIN_VIDEOS) {
    assert.deepEqual((await videoView(w, video.id)).status.publish_blockers, ["playback_not_verified"], video.key);
    assert.deepEqual(await publish(w, "video", video.id), { published: false, blockers: ["playback_not_verified"] });
  }

  // An editor plays each clip and publishes it; its two sets go out with it, and the installer leaves what she did alone.
  for (const video of BUILTIN_VIDEOS) {
    await go(w, EDITOR, "content.video_playback", { video_id: video.id, provider_ref: video.provider_ref, embeddable: true, detail: "played in the editor's browser" });
    assert.deepEqual(await publish(w, "video", video.id), { published: true, blockers: [] });
  }
  for (const set of PART_C_SETS) assert.equal((await setView(w, set.id)).set.publication_status, "published", set.key);
  assert.deepEqual(await go(w, PEOPLE.admin, "content.install_builtin", {}), { installed: 0, updated: 0 });
  assert.equal((await videoView(w, water.id)).video.publication_status, "published");

  // Practice opens at once, at each student's level: level 5 gets all three clips, level 4 the two B1 clips.
  assert.deepEqual(await partsOpen(PEOPLE.noa), [true, true, true]);
  const listed = async (who: string) => (await go(w, who, "student.practice_view", { part: "C" })).clips.map((clip) => [clip.video_id, clip.reviewed]);
  assert.deepEqual(await listed(PEOPLE.noa), [
    [hearing.id, false],
    [water.id, false],
    [zebras.id, false],
  ]);
  assert.deepEqual(await listed(PEOPLE.dana), [
    [hearing.id, false],
    [water.id, false],
  ]);

  // A practice answer on a clip: the player gets the video and its range; the analysis and the answer key stay on the server.
  const practice = await go(w, PEOPLE.noa, "student.session_start", { kind: "part", mode: "practice", part: "C", video_id: zebras.id });
  const begun = await go(w, PEOPLE.noa, "student.session_begin", { session_id: practice.session_id });
  assert.equal(begun.step.kind, "answer");
  const step = begun.step.kind === "answer" ? begun.step : null;
  assert.deepEqual(step?.clip, {
    video_id: zebras.id,
    provider: "youtube",
    provider_ref: zebras.provider_ref,
    source_url: zebras.source_url,
    title: zebras.title,
    creator: zebras.creator,
    start: 95,
    end: 273,
  });
  const [first, second] = setsOf(zebras.id);
  assert.deepEqual([step?.response, step?.set.set_id, step?.set.questions], ["C1", first.id, first.questions]);
  const shownToHer = JSON.stringify(begun);
  const secrets = [
    zebras.main_idea,
    zebras.spoken_summary,
    zebras.key_facts[0],
    zebras.events[0].visual,
    zebras.events[0].spoken,
    first.answer_key?.questions[0].expected[0].element ?? "",
    first.answer_key?.questions[0].notes ?? "",
    second.questions[0],
  ];
  for (const secret of secrets) assert.equal(shownToHer.includes(secret), false, `her screen gets: ${secret}`);

  // Aria in learning knows what happens in a clip only once a person approved it.
  const learning = await go(w, PEOPLE.lior, "student.session_start", { kind: "part", mode: "learning", part: "C", video_id: zebras.id });
  await go(w, PEOPLE.lior, "student.session_voice", { session_id: learning.session_id });
  assert.match(told[told.length - 1], /Never say what is in it, and never guess/);
  assert.equal(told[told.length - 1].includes(zebras.main_idea), false);

  // No simulation before a person stands behind a clip and both of its sets.
  for (const set of [first, second]) await review(w, "set", set.id, "approved", "Checked against the clip.");
  assert.deepEqual(await simulation(PEOPLE.noa), ["no_approved_clip"], "the sets alone are not enough");
  await review(w, "video", zebras.id, "approved", "Every event checked against the video.");
  assert.deepEqual(await simulation(PEOPLE.noa), []);
  assert.deepEqual(await simulation(PEOPLE.dana), ["no_approved_clip"], "a clip for level 5 builds no simulation at level 4");
  assert.deepEqual(await listed(PEOPLE.noa), [
    [hearing.id, false],
    [water.id, false],
    [zebras.id, true],
  ]);

  // Approved, the analysis reaches Aria in learning, with times as the player shows them.
  await go(w, PEOPLE.lior, "student.session_voice", { session_id: learning.session_id });
  const brief = told[told.length - 1];
  assert.ok(brief.includes(zebras.main_idea));
  assert.ok(brief.includes(`- 1:35-1:48: seen: ${zebras.events[0].visual}; said: ${zebras.events[0].spoken}`));

  // The simulation's Part C is that clip, even though she practised on it: with one approved clip there is no other.
  const exam = await go(w, PEOPLE.noa, "student.session_start", { kind: "simulation", mode: "exam" });
  const form = (await w.store.get("eu_sessions", exam.session_id))?.form ?? [];
  assert.deepEqual(
    form.filter((slot) => slot.response === "C1" || slot.response === "C2").map((slot) => [slot.response, slot.video?.video_id, slot.chosen?.question_set_id]),
    [
      ["C1", zebras.id, first.id],
      ["C2", zebras.id, second.id],
    ],
  );
});

test("the content area's audit log holds ids, keys and decisions, never the content", async () => {
  const w = await makeWorld();
  const clip = await publishedClip(w);
  await review(w, "set", clip.set1, "approved", "Checked against the clip.");
  const seen = await setView(w, clip.set2);
  await go(w, EDITOR, "content.set_save", { set_id: clip.set2, updated_at: seen.set.updated_at, fields: { intro: "QUESTION-MARK A second lead-in." } });
  await publish(w, "video", clip.videoId, false);

  const rows = await w.store.find("eu_audit_log", { orderBy: "at" });
  assert.deepEqual(
    rows.map((row) => row.action),
    ["content.save", "content.save", "content.save", "content.playback", "content.publish", "content.review", "content.save", "content.disable"],
  );
  for (const row of rows) {
    assert.equal(row.actor_id, EDITOR);
    assert.equal(row.actor_role, "content_admin");
    assert.ok(row.target_id, row.action);
    assert.equal(typeof row.details.key, "string", row.action);
  }
  const text = JSON.stringify(rows);
  assert.ok(!text.includes("QUESTION-MARK") && !text.includes("ANALYSIS-MARK"), "no question and no analysis in the log");
});
