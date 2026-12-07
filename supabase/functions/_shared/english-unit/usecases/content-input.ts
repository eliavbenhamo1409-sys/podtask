/**
 * Reading what a content editor sends: the fields of a video and of a
 * question set, each with the type its column holds.
 *
 * Shape only. The door refuses what the database would refuse or what the
 * code relies on (a list where a list belongs, two questions, a level that
 * exists). Whether the content is complete and sound is for the validators
 * (`content/validate-*.ts`), whose problems the content screens show and
 * publishing refuses, so a draft can be saved half-written.
 *
 * A field that is absent is left as it is; null empties a field that may be
 * empty. Nested objects are rebuilt from their known keys, so nothing else
 * a client sends is ever stored. Status fields (review, publication, origin,
 * version, ids) are not read here at all: they change only through review
 * and publishing.
 */
import type { SetFields, VideoFields } from "../api/types.ts";
import * as v from "../api/validate.ts";
import { invalid } from "../store.ts";
import { QUESTION_SKILLS, type AnswerKey, type ExpectedElement, type QuestionSupport, type VideoEvent, type VideoVocabularyItem } from "../tables.ts";
import { UNIT_LEVELS } from "../types.ts";

/** A day, in seconds: longer than any clip, small enough to stay a sane number. */
const MAX_SECONDS = 86_400;

type Readers<F> = { [K in keyof F]-?: (value: unknown) => Exclude<F[K], undefined> };

function readFields<F extends object>(raw: unknown, readers: Readers<F>): F {
  const o = v.object(raw, "fields");
  const out: Partial<F> = {};
  for (const name of Object.keys(o)) {
    // Only the editable fields, by their own names: never a status, an id or an inherited key.
    if (!Object.prototype.hasOwnProperty.call(readers, name)) throw invalid("fields_unknown_field");
    if (o[name] === undefined) continue;
    const key = name as keyof F;
    out[key] = readers[key](o[name]);
  }
  return out as F;
}

const text = (field: string, max: number, min = 0) => (value: unknown) => v.text(value, field, { min, max });

/** Null for null, and for text that is empty once trimmed (a blank value says nothing). */
const textOrNull = (field: string, max: number) => (value: unknown) => {
  const out = v.nullable(value, text(field, max));
  return out === "" ? null : out;
};

const seconds = (field: string) => (value: unknown) => v.number(value, field, { min: 0, max: MAX_SECONDS });
const secondsOrNull = (field: string) => (value: unknown) => v.nullable(value, seconds(field));
const levels = (value: unknown) => v.list(value, "levels", (item) => v.oneOf(item, "levels", UNIT_LEVELS), { max: 4 });
const bank = (value: unknown) => v.oneOf(value, "bank", ["practice", "confidential"] as const);

/* ------------------------------ videos ------------------------------ */

function event(value: unknown): VideoEvent {
  const o = v.object(value, "events");
  return {
    from: seconds("events_from")(o.from),
    to: seconds("events_to")(o.to),
    visual: v.text(o.visual, "events_visual", { max: 1000 }),
    // A silent moment is an empty string.
    spoken: v.text(o.spoken ?? "", "events_spoken", { max: 1000 }),
  };
}

function vocabularyItem(value: unknown): VideoVocabularyItem {
  const o = v.object(value, "vocabulary");
  return { term: v.text(o.term, "vocabulary_term", { min: 1, max: 80 }), meaning: v.text(o.meaning, "vocabulary_meaning", { max: 300 }), at: secondsOrNull("vocabulary_at")(o.at) };
}

const VIDEO_READERS: Readers<VideoFields> = {
  key: text("key", 80, 1),
  title: text("title", 200),
  source_url: text("source_url", 500),
  provider: (value) => v.oneOf(value, "provider", ["youtube", "private"] as const),
  provider_ref: text("provider_ref", 300),
  creator: text("creator", 200),
  rights_status: (value) => v.oneOf(value, "rights_status", ["embed_only", "licensed", "unverified", "not_permitted"] as const),
  rights_notes: text("rights_notes", 2000),
  official_reference: textOrNull("official_reference", 500),
  duration_seconds: secondsOrNull("duration_seconds"),
  playback_start: seconds("playback_start"),
  playback_end: secondsOrNull("playback_end"),
  cefr_level: (value) => v.nullable(value, (x) => v.oneOf(x, "cefr_level", ["A2", "B1", "B2"] as const)),
  levels,
  transcript: textOrNull("transcript", 200_000),
  transcript_status: (value) => v.oneOf(value, "transcript_status", ["not_stored", "stored_with_permission", "own_recording"] as const),
  events: (value) => v.list(value, "events", event, { max: 300 }),
  visual_summary: text("visual_summary", 4000),
  spoken_summary: text("spoken_summary", 4000),
  main_idea: text("main_idea", 1000),
  key_facts: (value) => v.list(value, "key_facts", text("key_facts", 500), { max: 40 }),
  vocabulary: (value) => v.list(value, "vocabulary", vocabularyItem, { max: 100 }),
  bank,
};

export function readVideoFields(raw: unknown): VideoFields {
  return readFields(raw, VIDEO_READERS);
}

/* ------------------------------ question sets ------------------------------ */

function expectedElement(value: unknown): ExpectedElement {
  const o = v.object(value, "expected");
  const out: ExpectedElement = {
    id: v.text(o.id, "expected_id", { min: 1, max: 60 }),
    element: v.text(o.element, "expected_element", { max: 400 }),
    alternatives: v.list(o.alternatives ?? [], "expected_alternatives", text("expected_alternatives", 400), { max: 10 }),
    open: v.boolean(o.open, "expected_open"),
  };
  if (o.video_time !== undefined) {
    out.video_time = v.nullable(o.video_time, (x) => {
      const time = v.object(x, "video_time");
      return { from: seconds("video_time_from")(time.from), to: seconds("video_time_to")(time.to) };
    });
  }
  return out;
}

function answerKey(value: unknown): AnswerKey {
  const o = v.object(value, "answer_key");
  return {
    questions: v.list(
      o.questions,
      "answer_key_questions",
      (item) => {
        const entry = v.object(item, "answer_key_questions");
        return { expected: v.list(entry.expected, "expected", expectedElement, { max: 20 }), notes: v.text(entry.notes ?? "", "notes", { max: 2000 }) };
      },
      { max: 2 },
    ),
    guidance: v.list(o.guidance ?? [], "guidance", text("guidance", 500), { max: 20 }),
  };
}

function pair(value: unknown, field: string, max: number): [string, string] {
  const list = v.list(value, field, text(field, max), { min: 2, max: 2 });
  return [list[0], list[1]];
}

function support(value: unknown): QuestionSupport {
  const o = v.object(value, "support");
  return {
    simpler: pair(o.simpler, "support_simpler", 600),
    ideas: v.list(o.ideas, "support_ideas", text("support_ideas", 300), { max: 20 }),
    language: v.list(o.language, "support_language", text("support_language", 200), { max: 30 }),
  };
}

function keywords(value: unknown): [string[], string[]] {
  const lists = v.list(value, "keywords", (item) => v.list(item, "keywords", text("keywords", 80, 1), { max: 12 }), { min: 2, max: 2 });
  return [lists[0], lists[1]];
}

const SET_READERS: Readers<SetFields> = {
  key: text("key", 120, 1),
  part: (value) => v.oneOf(value, "part", ["A", "B", "C"] as const),
  set_no: (value) => v.nullable(value, (x) => v.oneOf(x, "set_no", [1, 2] as const)),
  video_id: (value) => v.nullable(value, (x) => v.uuid(x, "video_id")),
  levels,
  topic: text("topic", 80),
  skills: (value) => v.list(value, "skills", (item) => v.oneOf(item, "skills", QUESTION_SKILLS), { max: 10 }),
  intro: text("intro", 400),
  questions: (value) => pair(value, "questions", 600),
  keywords: (value) => v.nullable(value, keywords),
  answer_key: (value) => v.nullable(value, answerKey),
  support: (value) => v.nullable(value, support),
  sensitive: (value) => v.boolean(value, "sensitive"),
  bank,
};

export function readSetFields(raw: unknown): SetFields {
  return readFields(raw, SET_READERS);
}
