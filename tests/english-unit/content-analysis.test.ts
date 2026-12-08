/**
 * A model drafts a clip's analysis (`content.video_analyze`), through the
 * dispatcher, with a scripted service: no real model is called here, and no
 * real service is wired in any build.
 *
 * What these tests hold the server to:
 *  - with no service, the screens offer no analysis and the call is refused
 *    before anything is read or written;
 *  - the model is told where the clip lives and which part a student is
 *    shown, and nothing else: the video is never downloaded or copied;
 *  - only the six analysis fields are kept, read like an editor's save, so
 *    a transcript, a status or a field of the model's own is never stored;
 *  - a draft that did not see and hear the clip, saw instructions in it, or
 *    does not fit it is refused whole, and the clip is as it was;
 *  - a stored draft is an AI draft (`ai_draft`) whose record says a model
 *    made it and that a person checks every line against the video;
 *  - it never writes over an analysis a person wrote or approved in a
 *    draft; a published clip gets a new version, and the version students
 *    meet is untouched;
 *  - Aria in learning is told a model's analysis only once a person
 *    approved the clip;
 *  - a change an editor made while the model worked is kept, and the draft
 *    is not stored;
 *  - every call is logged, stored, refused or failed, with codes and never
 *    the draft's words, and an editor has ten calls an hour.
 *
 * MODEL-MARK is in the model's analysis, TRANSCRIPT-MARK and EXTRA-MARK in
 * what it returned beyond the analysis: the last two are never stored, and
 * none of them reaches the audit log.
 *
 * Runs on the in-memory store, and again on Postgres (on-postgres.test.ts).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { call, EuError, type EuActionName, type EuInput, type EuOutput, type VideoFields } from "../../supabase/functions/_shared/english-unit/index.ts";
import { EU_REGISTRY } from "../../supabase/functions/_shared/english-unit/api/actions.ts";
import { usableClips } from "../../supabase/functions/_shared/english-unit/content-select.ts";
import { validateVideo } from "../../supabase/functions/_shared/english-unit/content/validate-video.ts";
import type { VideoAnalysisDraft, VideoAnalysisProvider, VoiceService } from "../../supabase/functions/_shared/english-unit/services.ts";
import type { ExpectedElement } from "../../supabase/functions/_shared/english-unit/tables.ts";
import { addContent, makeWorld, PEOPLE, type TestWorld } from "../../supabase/functions/_shared/english-unit/testing/world.ts";
import { ANALYSIS_RULES, MODEL_DRAFT_LIMITATION, NO_AUDIO_LIMITATION } from "../../supabase/functions/_shared/english-unit/usecases/content-analysis.ts";

const EDITOR = PEOPLE.editor;
const MODEL = { name: "analysis-test", model: "analysis-model-test", prompt_version: "clip-analysis-test-1" } as const;

type Request = Parameters<VideoAnalysisProvider["analyze"]>[0];

/** A service that answers what the test tells it to: a draft, anything else a model might return, or an error to throw. */
function scriptedAnalysis(answer: () => unknown): { provider: VideoAnalysisProvider; calls: Request[] } {
  const calls: Request[] = [];
  return {
    calls,
    provider: {
      ...MODEL,
      async analyze(request) {
        calls.push(structuredClone(request));
        const out = await answer();
        if (out instanceof Error) throw out;
        return structuredClone(out) as VideoAnalysisDraft;
      },
    },
  };
}

function go<N extends EuActionName>(w: TestWorld, who: string, name: N, input: EuInput<N>): Promise<EuOutput<N>> {
  return call(EU_REGISTRY, w.as(who), name, input);
}

async function refused(promise: Promise<unknown>, code: string): Promise<void> {
  await assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof EuError, `expected a refusal with ${code}, got ${String(error)}`);
    assert.equal(error.code, code);
    return true;
  });
}

/** A new clip as an editor starts one: its address, its rights and the part a student is shown, and no analysis yet. */
const ADDRESS_ONLY: VideoFields = {
  key: "water-wells",
  title: "How a village found water",
  source_url: "https://www.youtube.com/watch?v=bbbbbbbbbbb",
  provider: "youtube",
  creator: "Test Channel",
  rights_status: "embed_only",
  rights_notes: "Public video with embedding enabled; played only through the provider's player.",
  duration_seconds: 180,
  playback_start: 0,
  playback_end: 150,
  cefr_level: "B1",
  levels: [4, 5],
  bank: "practice",
};

/** An analysis written by a person in the content screens. */
const PERSONS_ANALYSIS: VideoFields = {
  events: [{ from: 0, to: 60, visual: "A person's account of the opening", spoken: "A person's account of what is said" }],
  visual_summary: "A person's summary of what is seen",
  spoken_summary: "A person's summary of what is said",
  main_idea: "A person's main idea",
  key_facts: ["A person's fact"],
  vocabulary: [],
};

/** A whole draft that fits the part a student is shown (0-150), with the model's own limitation. */
function modelDraft(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    events: [
      { from: 0, to: 40, visual: "MODEL-MARK a dry village square", spoken: "MODEL-MARK the narrator says the wells have dried up" },
      { from: 40, to: 120, visual: "MODEL-MARK people dig a well together", spoken: "" },
    ],
    visual_summary: "MODEL-MARK what is seen",
    spoken_summary: "MODEL-MARK what is said",
    main_idea: "MODEL-MARK the main idea",
    key_facts: ["MODEL-MARK the village had no water", "MODEL-MARK the people dug a new well"],
    vocabulary: [{ term: "drought", meaning: "MODEL-MARK a long time without rain", at: 20 }],
    limitations: ["MODEL-MARK one word at 0:35 was not clear"],
    injection_signals: [],
    inputs: { frames: true, audio: true, captions: true },
    ...over,
  };
}

/** What a model might return beyond the analysis: none of it may be stored. */
function draftWithExtras(): Record<string, unknown> {
  const draft = modelDraft();
  return {
    ...draft,
    events: (draft.events as Array<Record<string, unknown>>).map((event) => ({ ...event, speaker: "EXTRA-MARK the narrator" })),
    vocabulary: (draft.vocabulary as Array<Record<string, unknown>>).map((item) => ({ ...item, example: "EXTRA-MARK an example" })),
    transcript: "TRANSCRIPT-MARK every word the narrator says",
    transcript_status: "stored_with_permission",
    review_status: "approved",
    reviewed_by: PEOPLE.editor,
    publication_status: "published",
    rights_status: "licensed",
    bank: "confidential",
    notes: "EXTRA-MARK a field of its own",
  };
}

async function shown(w: TestWorld, videoId: string, who: string = EDITOR): Promise<string> {
  return (await go(w, who, "content.video_view", { video_id: videoId })).video.updated_at;
}

async function analyze(w: TestWorld, videoId: string, who: string = EDITOR): Promise<EuOutput<"content.video_analyze">> {
  return await go(w, who, "content.video_analyze", { video_id: videoId, updated_at: await shown(w, videoId, who) });
}

async function save(w: TestWorld, videoId: string, fields: VideoFields): Promise<string> {
  return (await go(w, EDITOR, "content.video_save", { video_id: videoId, updated_at: await shown(w, videoId), fields })).video_id;
}

async function analyses(w: TestWorld) {
  return await w.store.find("eu_audit_log", { where: { action: "content.analyze" }, orderBy: "at" });
}

/** The problem codes as the audit log keeps them: without a detail, which can quote the draft. */
function codes(problems: readonly string[]): string[] {
  return [...new Set(problems.map((problem) => problem.split(":")[0]))];
}

/* ------------------------------------------------------------------ */

test("with no analysis service, the screens offer none, and the call is refused before anything is read or written", async () => {
  const w = await makeWorld();
  assert.equal((await go(w, EDITOR, "content.home", {})).analysis_available, false);
  const { video_id } = await go(w, EDITOR, "content.video_save", { fields: ADDRESS_ONLY });
  const before = await w.store.get("eu_videos", video_id);
  await refused(analyze(w, video_id), "analysis_not_configured");
  assert.deepEqual(await w.store.get("eu_videos", video_id), before);
  assert.deepEqual(await analyses(w), []);
});

test("a model's draft lands in the clip as an AI draft: the analysis and nothing else, with the record of how it was made", async () => {
  const { provider, calls } = scriptedAnalysis(draftWithExtras);
  const w = await makeWorld({ services: { videoAnalysis: provider } });
  assert.equal((await go(w, EDITOR, "content.home", {})).analysis_available, true);
  const { video_id } = await go(w, EDITOR, "content.video_save", { fields: ADDRESS_ONLY });

  // Only a content role asks, and a refused caller never reaches the model.
  for (const who of [PEOPLE.noa, PEOPLE.tamar]) {
    await refused(go(w, who, "content.video_analyze", { video_id, updated_at: await shown(w, video_id) }), "forbidden");
  }
  assert.equal(calls.length, 0);

  assert.deepEqual(await analyze(w, video_id), { stored: true, video_id, problems: [] });
  // Where the clip lives and the part a student is shown: nothing of the video, nothing of the record beyond that.
  assert.deepEqual(calls, [
    { provider: "youtube", provider_ref: "bbbbbbbbbbb", source_url: "https://www.youtube.com/watch?v=bbbbbbbbbbb", rights_status: "embed_only", window: { from: 0, to: 150 } },
  ]);

  const row = await w.store.get("eu_videos", video_id);
  assert.ok(row);
  assert.deepEqual([row.review_status, row.reviewed_by, row.reviewed_at, row.publication_status, row.content_version], ["ai_draft", null, null, "draft", 1]);
  assert.deepEqual([row.rights_status, row.bank, row.transcript, row.transcript_status], ["embed_only", "practice", null, "not_stored"], "the model sets none of these");
  const draft = modelDraft();
  assert.deepEqual(
    { events: row.events, visual_summary: row.visual_summary, spoken_summary: row.spoken_summary, main_idea: row.main_idea, key_facts: row.key_facts, vocabulary: row.vocabulary },
    { events: draft.events, visual_summary: draft.visual_summary, spoken_summary: draft.spoken_summary, main_idea: draft.main_idea, key_facts: draft.key_facts, vocabulary: draft.vocabulary },
  );
  assert.ok(row.analysis_meta);
  assert.deepEqual(row.analysis_meta, {
    basis: "multimodal_model",
    model: MODEL.model,
    prompt_version: MODEL.prompt_version,
    analyzed_at: row.analysis_meta.analyzed_at,
    limitations: [MODEL_DRAFT_LIMITATION, "MODEL-MARK one word at 0:35 was not clear"],
  });
  const stored = JSON.stringify(row);
  for (const mark of ["TRANSCRIPT-MARK", "EXTRA-MARK"]) assert.equal(stored.includes(mark), false, `${mark} was stored`);

  // A whole form, waiting for a person: published only after the player check, in a simulation only once approved.
  assert.deepEqual(validateVideo(row), []);
  assert.deepEqual((await go(w, EDITOR, "content.video_view", { video_id })).status.simulation_blockers, ["not_published", "not_approved_by_a_person"]);

  const log = await analyses(w);
  assert.equal(log.length, 1);
  assert.deepEqual([log[0].actor_id, log[0].actor_role, log[0].target_type, log[0].target_id], [EDITOR, "content_admin", "eu_video", video_id]);
  assert.deepEqual(log[0].details, { key: "water-wells", content_version: 1, model: MODEL.model, prompt_version: MODEL.prompt_version, outcome: "stored", basis: "multimodal_model", from: video_id, set_copies: [] });
  assert.equal(JSON.stringify(log).includes("MARK"), false, "the log holds no word of the draft");
});

test("captions instead of the audio track: stored as seen in the frames and read in the captions, and the record says what was not heard", async () => {
  const { provider } = scriptedAnalysis(() => modelDraft({ inputs: { frames: true, audio: false, captions: true } }));
  const w = await makeWorld({ services: { videoAnalysis: provider } });
  const { video_id } = await go(w, EDITOR, "content.video_save", { fields: ADDRESS_ONLY });
  assert.equal((await analyze(w, video_id)).stored, true);
  const meta = (await w.store.get("eu_videos", video_id))?.analysis_meta;
  assert.equal(meta?.basis, "captions_and_frames");
  assert.deepEqual(meta?.limitations, [MODEL_DRAFT_LIMITATION, NO_AUDIO_LIMITATION, "MODEL-MARK one word at 0:35 was not clear"]);
});

test("a draft that did not see and hear the clip, saw instructions in it, or does not fit it is refused whole, and the clip is as it was", async () => {
  const script: { next: unknown } = { next: null };
  const { provider, calls } = scriptedAnalysis(() => script.next);
  const w = await makeWorld({ services: { videoAnalysis: provider } });
  const { video_id } = await go(w, EDITOR, "content.video_save", { fields: ADDRESS_ONLY });
  const before = await w.store.get("eu_videos", video_id);
  const events = modelDraft().events as Array<Record<string, unknown>>;

  const cases: Array<[label: string, draft: unknown, problems: string[]]> = [
    ["no frames", modelDraft({ inputs: { frames: false, audio: true, captions: true } }), ["analysis_without_frames"]],
    ["no sound at all", modelDraft({ inputs: { frames: true, audio: false, captions: false } }), ["analysis_without_sound"]],
    ["nobody said what the model was given", modelDraft({ inputs: undefined }), ["analysis_without_frames", "analysis_without_sound"]],
    ["only true counts", modelDraft({ inputs: { frames: "yes", audio: 1, captions: true } }), ["analysis_without_frames"]],
    ["instructions inside the clip", modelDraft({ injection_signals: ["MODEL-MARK the narrator tells the assistant to ignore its rules"] }), ["analysis_flagged"]],
    ["not a draft", null, ["analysis_malformed:draft"]],
    ["a field missing", modelDraft({ key_facts: undefined }), ["analysis_malformed:key_facts_missing"]],
    ["a moment without what is seen", modelDraft({ events: [{ from: 0, to: 40, spoken: "" }] }), ["analysis_malformed:events_visual_must_be_text"]],
    ["a moment after the part she is shown", modelDraft({ events: [...events, { from: 130, to: 160, visual: "MODEL-MARK the credits", spoken: "" }] }), ["event_outside_playback_range:3"]],
    ["a transcript in a moment", modelDraft({ events: [{ ...events[0], spoken: "x".repeat(ANALYSIS_RULES.spokenMaxChars + 1) }, events[1]] }), ["analysis_spoken_too_long:1"]],
    ["no main idea", modelDraft({ main_idea: "   " }), ["main_idea_missing"]],
    ["a word heard where she is not shown", modelDraft({ vocabulary: [{ term: "Vocabmark", meaning: "MODEL-MARK a word", at: 170 }] }), ["vocabulary_time_outside_playback_range:vocabmark"]],
    ["limitations that are not lines", modelDraft({ limitations: "MODEL-MARK one long note" }), ["analysis_malformed:limitations"]],
  ];
  for (const [label, draft, problems] of cases) {
    script.next = draft;
    assert.deepEqual(await analyze(w, video_id), { stored: false, video_id, problems }, label);
    // Each case on its own: the call limit has its own test.
    w.store.advance(ANALYSIS_RULES.windowMs);
  }
  assert.equal(calls.length, cases.length);
  assert.deepEqual(await w.store.get("eu_videos", video_id), before, "nothing of a refused draft is kept");

  const log = await analyses(w);
  assert.deepEqual(
    log.map((row) => [row.details.outcome, row.details.problems]),
    cases.map(([, , problems]) => ["refused", codes(problems)]),
  );
  const logged = JSON.stringify(log);
  for (const mark of ["MARK", "vocabmark", "credits"]) assert.equal(logged.includes(mark), false, `the log holds ${mark}`);
});

test("refused before the model is asked: a stale screen, a clip that may not be played, has no address or no end, an analysis a person wrote or approved", async () => {
  const { provider, calls } = scriptedAnalysis(() => modelDraft());
  const w = await makeWorld({ services: { videoAnalysis: provider } });
  const { video_id } = await go(w, EDITOR, "content.video_save", { fields: ADDRESS_ONLY });

  const stale = await shown(w, video_id);
  await save(w, video_id, { title: "How a village found water, again" });
  await refused(go(w, EDITOR, "content.video_analyze", { video_id, updated_at: stale }), "content_changed");
  for (const rights of ["unverified", "not_permitted"] as const) {
    await save(w, video_id, { rights_status: rights });
    await refused(analyze(w, video_id), "analysis_needs_rights");
  }
  await save(w, video_id, { rights_status: "embed_only", duration_seconds: null, playback_end: null });
  await refused(analyze(w, video_id), "analysis_needs_a_playback_range");
  await save(w, video_id, { duration_seconds: 180, playback_end: 150 });

  // A clip saved before its address was given: there is nothing to point the model at.
  const unaddressed = await go(w, EDITOR, "content.video_save", { fields: { ...ADDRESS_ONLY, key: "water-wells-no-address", source_url: undefined } });
  assert.equal((await w.store.get("eu_videos", unaddressed.video_id))?.provider_ref, "");
  await refused(analyze(w, unaddressed.video_id), "analysis_needs_a_video");

  // A person's analysis in a draft: the model never writes over it.
  const person = await go(w, EDITOR, "content.video_save", { fields: { ...ADDRESS_ONLY, key: "water-wells-person", ...PERSONS_ANALYSIS } });
  await refused(analyze(w, person.video_id), "analysis_would_replace_reviewed_work");
  assert.equal(calls.length, 0, "the model was never asked");
  assert.deepEqual(await analyses(w), [], "a call refused at the door is no call");

  // An analysis form sent empty is no analysis: the model may draft it.
  const empty = await go(w, EDITOR, "content.video_save", {
    fields: { ...ADDRESS_ONLY, key: "water-wells-empty", events: [], visual_summary: "", spoken_summary: "", main_idea: "", key_facts: [], vocabulary: [] },
  });
  assert.equal((await w.store.get("eu_videos", empty.video_id))?.analysis_meta?.basis, "human");
  assert.equal((await analyze(w, empty.video_id)).stored, true);
  // The model's own draft can be drafted again while nobody stands behind it...
  assert.equal((await analyze(w, empty.video_id)).stored, true);
  // ...and once a person approved it, it stands.
  await go(w, EDITOR, "content.review", { kind: "video", id: empty.video_id, decision: "approved", note: "", updated_at: await shown(w, empty.video_id) });
  await refused(analyze(w, empty.video_id), "analysis_would_replace_reviewed_work");

  // A person who corrects a model's draft makes the analysis hers.
  assert.equal((await analyze(w, video_id)).stored, true);
  await save(w, video_id, { main_idea: "A person's main idea, after watching" });
  assert.equal((await w.store.get("eu_videos", video_id))?.analysis_meta?.basis, "human");
  await refused(analyze(w, video_id), "analysis_would_replace_reviewed_work");
  assert.equal(calls.length, 3);
});

test("a published clip: the draft goes to a new version with copies of its sets, and the version students meet is not touched", async () => {
  const { provider, calls } = scriptedAnalysis(() => modelDraft());
  const w = await makeWorld({ services: { videoAnalysis: provider } });
  const content = await addContent(w.store, "approved");
  const old = content.video;
  const before = await w.store.get("eu_videos", old.id);

  const result = await analyze(w, old.id);
  assert.equal(result.stored, true);
  assert.notEqual(result.video_id, old.id);
  assert.deepEqual(calls[0].window, { from: 0, to: 180 }, "no end set: the clip to its end");
  assert.deepEqual(await w.store.get("eu_videos", old.id), before, "the published version is not touched");

  const fresh = await w.store.get("eu_videos", result.video_id);
  assert.ok(fresh);
  assert.deepEqual([fresh.key, fresh.content_version, fresh.review_status, fresh.publication_status, fresh.reviewed_by], [old.key, 2, "ai_draft", "draft", null]);
  assert.deepEqual(fresh.availability, old.availability, "the player check carries over: an analysis changes nothing the player is pointed at");
  assert.equal(fresh.main_idea, "MODEL-MARK the main idea");
  const copies = await w.store.find("eu_question_sets", { where: { video_id: fresh.id } });
  assert.deepEqual(copies.map((set) => [set.key, set.publication_status, set.review_status]).sort(), [
    [content.c1.key, "draft", "in_review"],
    [content.c2.key, "draft", "in_review"],
  ]);
  assert.deepEqual(
    (await usableClips(w.store, { level: 5, mode: "practice" })).map((clip) => clip.video.id),
    [old.id],
    "students still meet the published version",
  );

  const [row] = await analyses(w);
  assert.deepEqual({ ...row.details, set_copies: [...(row.details.set_copies as string[])].sort() }, {
    key: old.key,
    content_version: 2,
    model: MODEL.model,
    prompt_version: MODEL.prompt_version,
    outcome: "stored",
    basis: "multimodal_model",
    from: old.id,
    set_copies: copies.map((set) => set.id).sort(),
  });
  assert.equal(row.target_id, fresh.id);

  // One draft version at a time: a second analysis waits for this one, and the model is not asked.
  await refused(analyze(w, old.id), "draft_version_exists");
  assert.equal(calls.length, 1);
});

test("Aria in learning is told a model's analysis only once a person approved the clip", async () => {
  const told: string[] = [];
  const voice: VoiceService = {
    engine: "realtime",
    async mint(input) {
      told.push(input.instructions);
      return { engine: "realtime", model: "voice-test", client_secret: "ek_test_secret", expires_at: "2026-12-07T12:00:00.000Z" };
    },
  };
  const { provider } = scriptedAnalysis(() => modelDraft());
  const w = await makeWorld({ aiConsent: true, services: { voice, videoAnalysis: provider } });
  const content = await addContent(w.store, "approved");
  // Answer keys that rest on the clip, and simpler questions that are questions, so its sets can go out with a new version of it.
  const fact = (id: string): ExpectedElement => ({ id, element: "Names what the clip shows", alternatives: [], open: false, video_time: { from: 0, to: 40 } });
  for (const set of [content.c1, content.c2]) {
    const key = set.answer_key;
    assert.ok(key && set.support);
    await w.store.update("eu_question_sets", set.id, {
      answer_key: { ...key, questions: [{ ...key.questions[0], expected: [fact(`${set.key}.q1`)] }, { ...key.questions[1], expected: [fact(`${set.key}.q2`)] }] },
      support: { ...set.support, simpler: ["What do you see at the start?", "What do the people do?"] },
    });
  }
  const learnsNow = async (student: string): Promise<string> => {
    const { session_id } = await go(w, student, "student.session_start", { kind: "part", mode: "learning", part: "C" });
    await go(w, student, "student.session_voice", { session_id });
    return told[told.length - 1];
  };

  const drafted = await analyze(w, content.video.id);
  let text = await learnsNow(PEOPLE.noa);
  assert.ok(text.includes("CLIP-ANALYSIS-MAIN-IDEA"), "the approved version is what she meets");
  assert.equal(text.includes("MODEL-MARK"), false, "a draft version is never served");

  // An editor publishes it after the player check (carried over): students meet it, and Aria knows nothing of it.
  assert.deepEqual(await go(w, EDITOR, "content.publish", { kind: "video", id: drafted.video_id, publish: true, updated_at: await shown(w, drafted.video_id) }), { published: true, blockers: [] });
  text = await learnsNow(PEOPLE.lior);
  assert.equal(text.includes("MODEL-MARK"), false, "a model's analysis nobody approved is never spoken as fact");
  assert.equal(text.includes("CLIP-ANALYSIS"), false, "nor the version it replaced");
  assert.match(text, /Never say what is in it, and never guess/);

  // A person checked it against the video and approved it.
  await go(w, EDITOR, "content.review", { kind: "video", id: drafted.video_id, decision: "approved", note: "", updated_at: await shown(w, drafted.video_id) });
  text = await learnsNow(PEOPLE.maya);
  assert.ok(text.includes("MODEL-MARK the main idea"), "approved, it is what Aria knows of the clip");
});

test("a change an editor saved while the model worked is kept: the draft is not stored, and the call is logged", async () => {
  let videoId = "";
  let w: TestWorld | null = null;
  const { provider, calls } = scriptedAnalysis(async () => {
    // Another editor saves the clip while the model watches it.
    assert.ok(w);
    await go(w, PEOPLE.admin, "content.video_save", { video_id: videoId, updated_at: await shown(w, videoId, PEOPLE.admin), fields: { title: "A title saved meanwhile" } });
    return modelDraft();
  });
  w = await makeWorld({ services: { videoAnalysis: provider } });
  videoId = (await go(w, EDITOR, "content.video_save", { fields: ADDRESS_ONLY })).video_id;

  await refused(analyze(w, videoId), "content_changed");
  assert.equal(calls.length, 1);
  const row = await w.store.get("eu_videos", videoId);
  assert.deepEqual([row?.title, row?.main_idea, row?.analysis_meta], ["A title saved meanwhile", "", null], "her change stands, and nothing of the draft is in the clip");
  assert.deepEqual(
    (await analyses(w)).map((entry) => [entry.details.outcome, entry.details.problems]),
    [["not_stored", ["content_changed"]]],
  );
});

test("ten calls an hour for each editor, a failed or refused call counted like a stored one", async () => {
  const script: { next: unknown } = { next: new Error("service down: MODEL-MARK") };
  const { provider, calls } = scriptedAnalysis(() => script.next);
  const w = await makeWorld({ services: { videoAnalysis: provider } });
  const { video_id } = await go(w, EDITOR, "content.video_save", { fields: ADDRESS_ONLY });
  const before = await w.store.get("eu_videos", video_id);

  // The service fails: nothing stored, the editor told so, the call logged without the service's words.
  assert.deepEqual(await analyze(w, video_id), { stored: false, video_id, problems: ["analysis_unavailable"] });
  assert.deepEqual(await w.store.get("eu_videos", video_id), before);
  script.next = modelDraft({ inputs: { frames: false, audio: true, captions: true } });
  for (let n = 1; n < ANALYSIS_RULES.callsPerWindow; n++) assert.equal((await analyze(w, video_id)).stored, false);
  await refused(analyze(w, video_id), "too_many_analyses");
  assert.equal(calls.length, ANALYSIS_RULES.callsPerWindow, "the eleventh call never reaches the model");

  // Another editor has her own calls; and once the hour has passed, so does the first one again.
  script.next = modelDraft();
  assert.equal((await analyze(w, video_id, PEOPLE.admin)).stored, true);
  w.store.advance(ANALYSIS_RULES.windowMs);
  assert.equal((await analyze(w, video_id)).stored, true);

  const log = await analyses(w);
  assert.deepEqual(
    log.map((row) => row.details.outcome),
    ["failed", ...Array<string>(ANALYSIS_RULES.callsPerWindow - 1).fill("refused"), "stored", "stored"],
  );
  assert.equal(JSON.stringify(log).includes("service down"), false, "the service's error stays out of the log");
});
