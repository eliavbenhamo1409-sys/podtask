/**
 * The built-in Part C clips (`content/part-c.ts`): the three videos, their
 * analyses, and the two sets of each. Pure checks of the rows as the code
 * ships them; the way from installation to a simulation, through the
 * dispatcher, is in content.test.ts.
 *
 * What these tests hold the built-in clips to:
 *  - a valid library: each clip with exactly its two sets, at its levels,
 *    under fixed ids in file order;
 *  - nothing ships checked or published: a clip goes out only after a
 *    person played it in the product's own player, and nothing reaches a
 *    simulation before a person approved it;
 *  - everything a clip says about the video lies inside the part of it a
 *    student is shown, and the timeline covers that part;
 *  - once a person approved a clip, Aria (learning only) is told all of its
 *    analysis: nothing is cut to fit her instructions;
 *  - a first set asks about what the clip shows and its help points to
 *    where to look or listen; a second set asks what the student thinks,
 *    tied to the clip.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { publicationBlockers, questionSetUsable, videoUsable } from "../../supabase/functions/_shared/english-unit/content-rules.ts";
import { BUILTIN_QUESTION_SETS, BUILTIN_VIDEOS } from "../../supabase/functions/_shared/english-unit/content/index.ts";
import {
  BUILTIN_CLIP_ANALYST,
  builtinClipSetId,
  builtinVideoId,
  PART_C_SET_1_INTRO,
  PART_C_SET_2_INTRO,
  PART_C_SETS,
} from "../../supabase/functions/_shared/english-unit/content/part-c.ts";
import { validateBank } from "../../supabase/functions/_shared/english-unit/content/validate-sets.ts";
import { validateClipSet, validateVideo, validateVideoLibrary, videoPlaybackWindow } from "../../supabase/functions/_shared/english-unit/content/validate-video.ts";
import type { EuQuestionSetRow, EuVideoRow } from "../../supabase/functions/_shared/english-unit/tables.ts";
import { buildVoiceInstructions, VOICE_RULES, type VoiceBrief } from "../../supabase/functions/_shared/english-unit/voice/instructions.ts";

function setsOf(video: EuVideoRow): EuQuestionSetRow[] {
  return PART_C_SETS.filter((set) => set.video_id === video.id);
}

/** A time as the player shows it, and as Aria's instructions write it. */
function mmss(seconds: number): string {
  const s = Math.floor(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

test("the built-in clips are a valid library: three clips, each with its two sets, under fixed ids in file order", () => {
  assert.deepEqual(validateVideoLibrary(BUILTIN_VIDEOS, BUILTIN_QUESTION_SETS), []);
  assert.deepEqual(validateBank(BUILTIN_QUESTION_SETS), [], "Part C sets keep every rule of a set, keywords included");
  // The three clips the product owner chose. A released clip is never reordered or removed: its id is its position.
  assert.deepEqual(
    BUILTIN_VIDEOS.map((video) => [video.key, video.provider_ref]),
    [
      ["water-changes-everything", "BCHhwxvQqxg"],
      ["zebra-stripes", "QJB0nmEjbDY"],
      ["hearing-for-the-first-time", "YcvzsSyuMRk"],
    ],
  );
  assert.deepEqual(
    BUILTIN_QUESTION_SETS.filter((set) => set.part === "C"),
    [...PART_C_SETS],
    "every Part C set in the bank is a clip's",
  );
  BUILTIN_VIDEOS.forEach((video, index) => {
    assert.equal(video.id, builtinVideoId(index + 1));
    assert.ok(video.source_url.includes(video.provider_ref), `${video.key}: the link is to the video it names`);
    assert.deepEqual(validateVideo(video), []);
    const own = setsOf(video);
    assert.deepEqual(
      own.map((set) => [set.id, set.key, set.set_no]),
      [
        [builtinClipSetId(2 * index + 1), `c.${video.key}.set-1`, 1],
        [builtinClipSetId(2 * index + 2), `c.${video.key}.set-2`, 2],
      ],
    );
    for (const set of own) {
      assert.deepEqual(set.levels, video.levels, `${set.key}: at its clip's levels`);
      assert.equal(set.topic, video.key);
      assert.deepEqual(validateClipSet(video, set), []);
    }
  });
  const ids = [...BUILTIN_VIDEOS.map((video) => video.id), ...BUILTIN_QUESTION_SETS.map((set) => set.id)];
  assert.equal(new Set(ids).size, ids.length, "no id twice across the clips and the sets");
  // Level 4 practises on the two B1 clips; level 5 on all three.
  assert.deepEqual(
    BUILTIN_VIDEOS.filter((video) => video.levels.includes(4)).map((video) => [video.key, video.cefr_level]),
    [
      ["water-changes-everything", "B1"],
      ["hearing-for-the-first-time", "B1"],
    ],
  );
  assert.ok(BUILTIN_VIDEOS.every((video) => video.levels.includes(5)));
});

test("nothing of a built-in clip ships checked or published: a person plays it first, and approves it before a simulation", () => {
  for (const video of BUILTIN_VIDEOS) {
    assert.deepEqual(
      [video.provider, video.rights_status, video.transcript, video.transcript_status, video.availability, video.bank, video.review_status, video.publication_status, video.reviewed_by],
      ["youtube", "embed_only", null, "not_stored", null, "practice", "ai_draft", "draft", null],
      `${video.key}: played only through YouTube's own player, no transcript kept, not checked, not published`,
    );
    assert.equal(video.analysis_meta?.basis, "captions_and_frames");
    assert.equal(video.analysis_meta?.model, BUILTIN_CLIP_ANALYST);
    assert.match(video.analysis_meta?.limitations[0] ?? "", /AI assistance/, `${video.key}: the analysis says how it was made`);
    assert.deepEqual(publicationBlockers({ kind: "video", row: video }), ["playback_not_verified"], `${video.key}: only the player check stands before practice`);
    assert.equal(videoUsable(video, "practice"), false);
    assert.equal(videoUsable(video, "exam"), false);
  }
  for (const set of PART_C_SETS) {
    assert.deepEqual(
      [set.origin, set.bank, set.review_status, set.publication_status, set.sensitive, set.reviewed_by],
      ["builtin", "practice", "ai_draft", "draft", false, null],
      set.key,
    );
    assert.deepEqual(publicationBlockers({ kind: "set", row: set }), [], `${set.key}: goes out with its clip`);
    // Even published, an unapproved Part C set never builds a simulation.
    assert.equal(questionSetUsable({ ...set, publication_status: "published" }, "exam"), false);
  }
  // What the installer puts out published is what an editor could have put out.
  for (const set of BUILTIN_QUESTION_SETS.filter((row) => row.publication_status === "published")) {
    assert.deepEqual(publicationBlockers({ kind: "set", row: set }), [], set.key);
  }
});

test("everything a clip says about its video lies inside the part a student is shown, and its timeline covers that part", () => {
  for (const video of BUILTIN_VIDEOS) {
    const window = videoPlaybackWindow(video);
    assert.ok(window.to !== null, `${video.key}: the clip has an end`);
    const end = window.to;
    const inside = (from: number, to: number) => from >= window.from && to <= end && from <= to;

    let reached = window.from;
    for (const event of video.events) {
      assert.equal(event.from, reached, `${video.key}: the event at ${mmss(event.from)} follows the one before it, with no gap`);
      assert.ok(inside(event.from, event.to) && event.from < event.to, `${video.key}: event ${event.from}-${event.to}`);
      assert.ok(event.visual.trim() && event.spoken.trim(), `${video.key}: what is seen and what is said at ${mmss(event.from)}`);
      reached = event.to;
    }
    assert.equal(reached, end, `${video.key}: the last event ends where the clip does`);

    for (const word of video.vocabulary) {
      assert.ok(word.at !== null && inside(word.at, word.at), `${video.key}: "${word.term}" is heard inside the clip`);
    }
    for (const set of setsOf(video)) {
      for (const question of set.answer_key?.questions ?? []) {
        for (const element of question.expected) {
          if (element.open) continue;
          assert.ok(element.video_time && inside(element.video_time.from, element.video_time.to), `${set.key} ${element.id}: established inside the clip`);
          // An element the clip establishes is backed by an event of the timeline it spans.
          const at = element.video_time;
          assert.ok(
            at && video.events.some((event) => event.from < at.to && event.to > at.from),
            `${set.key} ${element.id}: an event of the timeline covers ${at?.from}-${at?.to}`,
          );
        }
      }
    }
  }
});

test("once a person approved a clip, Aria in learning is told all of its analysis: nothing is cut to fit", () => {
  for (const video of BUILTIN_VIDEOS) {
    const [set] = setsOf(video);
    const brief: VoiceBrief = {
      mode: "learning",
      kind: "part",
      level: 5,
      part: "C",
      goal: null,
      minutes: 8,
      project: null,
      help: ["repeat_question", "explain_question", "help", "retry"],
      slots: [
        {
          response: "C1",
          state: "current",
          chosen: true,
          sets: [{ intro: set.intro, questions: [set.questions[0], set.questions[1]], sensitive: false, support: set.support, expected: null }],
          clip: {
            title: video.title,
            knowledge: {
              main_idea: video.main_idea,
              spoken_summary: video.spoken_summary,
              visual_summary: video.visual_summary,
              events: video.events,
              key_facts: video.key_facts,
              vocabulary: video.vocabulary,
            },
          },
          revealed: null,
        },
      ],
    };
    const text = buildVoiceInstructions(brief);
    assert.ok(text.length <= VOICE_RULES.maxInstructionChars);
    assert.ok(video.events.length <= VOICE_RULES.clipEvents && video.key_facts.length <= VOICE_RULES.clipFacts && video.vocabulary.length <= VOICE_RULES.clipWords, video.key);
    for (const event of video.events) {
      const line = `- ${mmss(event.from)}-${mmss(event.to)}: seen: ${event.visual}; said: ${event.spoken}`;
      assert.ok(text.includes(line), `${video.key}: the event at ${mmss(event.from)} reaches Aria whole, at the time the player shows`);
    }
    for (const fact of video.key_facts) assert.ok(text.includes(`- ${fact}`), `${video.key}: ${fact}`);
    for (const word of video.vocabulary) assert.ok(text.includes(`- ${word.term} (${mmss(word.at ?? 0)}): ${word.meaning}`), `${video.key}: ${word.term}`);
    for (const summary of [video.main_idea, video.spoken_summary, video.visual_summary]) assert.ok(text.includes(summary), `${video.key}: a summary is cut`);
  }
});

test("a first set asks about what the clip shows, and its help points to where to look or listen; a second set asks what she thinks", () => {
  for (const set of PART_C_SETS) {
    const questions = set.answer_key?.questions ?? [];
    assert.equal(questions.length, 2, set.key);
    if (set.set_no === 1) {
      assert.equal(set.intro, PART_C_SET_1_INTRO);
      assert.ok(set.skills.includes("comprehension"), set.key);
      questions.forEach((question, index) => {
        assert.ok(
          question.expected.some((element) => !element.open && element.video_time),
          `${set.key} question ${index + 1}: needs something the clip establishes`,
        );
      });
      // In practice the help is shown on an answer that is scored: it says where to look, never what the answer needs.
      for (const idea of set.support?.ideas ?? []) assert.match(idea, /^(?:Watch|Listen)\b/, `${set.key}: ${idea}`);
    } else {
      assert.equal(set.intro, PART_C_SET_2_INTRO);
      assert.ok(set.skills.includes("interpretation"), set.key);
      const elements = questions.flatMap((question) => question.expected);
      assert.ok(elements.some((element) => element.open), `${set.key}: room for her own view`);
      assert.ok(elements.some((element) => !element.open), `${set.key}: tied to the clip`);
      for (const idea of set.support?.ideas ?? []) assert.match(idea, /^Think\b/, `${set.key}: ${idea}`);
    }
    // The guidance names no amount the official documents do not give.
    for (const line of set.answer_key?.guidance ?? []) assert.doesNotMatch(line, /\d+ ?(?:%|percent\b|points?\b)/i, `${set.key}: ${line}`);
  }
});
