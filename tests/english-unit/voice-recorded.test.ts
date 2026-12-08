/**
 * The recorded voice of a simulation (`voice/recorded.ts`).
 *
 * What is recorded (the script's spoken lines and every approved set a
 * simulation may use), by whom (an administrator, a few lines a call), what
 * it leaves behind (sound and counts, never words), and what a simulation
 * then does: it plays the recordings to every student, whatever her
 * consent, and calls no provider, from the equipment check to the last
 * set. One voice per simulation: a session with any line not recorded when
 * it was created is read by the device, to its end.
 *
 * The walk through a whole simulation is also the guard against drift:
 * every line a step reads aloud has to be among the lines that are
 * recorded, so a script line that is added or changed without being listed
 * fails here, not silently in front of a student.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { call, EuError, type EuActionName, type EuInput, type EuOutput, type SessionView } from "../../supabase/functions/_shared/english-unit/index.ts";
import { EU_REGISTRY } from "../../supabase/functions/_shared/english-unit/api/actions.ts";
import { synthRecording } from "../../supabase/functions/_shared/english-unit/evaluation/mock-provider.ts";
import type { ReadingService } from "../../supabase/functions/_shared/english-unit/services.ts";
import { EXAM_LINES, examReadyLines, examSpokenScript, examVoiceCheckLine, setLines } from "../../supabase/functions/_shared/english-unit/sessions/exam-script.ts";
import type { EuQuestionSetRow } from "../../supabase/functions/_shared/english-unit/tables.ts";
import { addContent, fixtureSet, makeWorld, PEOPLE, type FixtureContent, type TestWorld } from "../../supabase/functions/_shared/english-unit/testing/world.ts";
import { readingKey, RECORDED_VOICE, simulationLines } from "../../supabase/functions/_shared/english-unit/voice/recorded.ts";

function go<N extends EuActionName>(w: TestWorld, user: string | null, name: N, input: EuInput<N>): Promise<EuOutput<N>> {
  return call(EU_REGISTRY, w.as(user), name, input);
}

async function refused(promise: Promise<unknown>, code: string): Promise<void> {
  await assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof EuError, `expected a refusal with ${code}, got ${String(error)}`);
    assert.equal(error.code, code);
    return true;
  });
}

/**
 * The provider's speech synthesis, scripted: it remembers every line it was
 * sent, and gives each call its own sound (the number of the call), so a
 * recording can be told from every other and holds no word of its line.
 */
function scriptedReading(options: { name?: string; failAt?: number } = {}): { reading: ReadingService; read: string[]; soundOf: Map<string, string> } {
  const read: string[] = [];
  const soundOf = new Map<string, string>();
  return {
    read,
    soundOf,
    reading: {
      name: options.name ?? RECORDED_VOICE.source,
      async read(text) {
        read.push(text);
        if (options.failAt !== undefined && read.length === options.failAt) throw new Error("reading_status_503");
        const audio = new Uint8Array([0xff, 0xfb, read.length & 0xff, (read.length >> 8) & 0xff]);
        soundOf.set(text, Buffer.from(audio).toString("base64"));
        return { audio, mime: "audio/mpeg" };
      },
    },
  };
}

function sayOf(view: SessionView): string[] {
  return view.step.kind === "finished" ? [] : view.step.say;
}

/** Records one file for an answer the way a browser does, and submits the answer. */
async function answer(w: TestWorld, user: string, responseId: string, seconds: number): Promise<SessionView> {
  const started = await go(w, user, "student.recording_start", { response_id: responseId });
  const bytes = synthRecording({ seconds, speech: [[1, seconds - 1]] });
  assert.equal(w.services.recordings.fulfil(started.upload.url.split("/").pop() ?? "", bytes), true);
  await go(w, user, "student.recording_commit", {
    response_id: responseId,
    path: started.upload.path,
    bytes: bytes.byteLength,
    duration_ms: seconds * 1000,
    signal: { peak_dbfs: -10, rms_dbfs: -22, clipping_ratio: 0 },
  });
  return await go(w, user, "student.answer_submit", { response_id: responseId, reason: "done" });
}

/** An administrator records until nothing is missing. Returns the number of calls it took. */
async function recordAll(w: TestWorld): Promise<number> {
  for (let calls = 1; calls <= 50; calls++) {
    const out = await go(w, PEOPLE.admin, "content.voice_record", {});
    assert.equal(out.failed, false);
    assert.ok(out.recorded_now <= RECORDED_VOICE.batch, "a call records a few lines, never all of them");
    if (out.script.recorded === out.script.total && out.sets.recorded === out.sets.total) return calls;
    assert.ok(out.recorded_now > 0, "a call that is not the last records something");
  }
  throw new Error("the recording never finished");
}

function allSets(content: FixtureContent): EuQuestionSetRow[] {
  return [...content.partA, ...content.partB, content.c1, content.c2];
}

const distinct = (lines: string[]) => [...new Set(lines)];

/** Every line of a step that the room reads aloud, each asked of `read_aloud` by its place: its clips, in order. */
async function hear(w: TestWorld, user: string, sessionId: string, view: SessionView): Promise<Array<{ text: string; audio: string }>> {
  const heard: Array<{ text: string; audio: string }> = [];
  for (const [index, line] of sayOf(view).entries()) {
    const out = await go(w, user, "student.read_aloud", { session_id: sessionId, index });
    assert.equal(out.reason, null, `"${line}" is recorded`);
    assert.ok(out.clip);
    assert.equal(out.clip.text, line, "the clip is the line her screen shows");
    assert.equal(out.clip.mime, "audio/mpeg");
    heard.push({ text: line, audio: out.clip.audio });
  }
  return heard;
}

/* ------------------------------ what is recorded ------------------------------ */

test("what a simulation speaks is listed for recording: the script's spoken lines and each approved set a simulation may use, never the instructions she only reads", async () => {
  const script = examSpokenScript();
  assert.equal(script[0], examVoiceCheckLine());
  assert.equal(examReadyLines(1800)[0], examVoiceCheckLine(), "the equipment check plays the first line of the instructions");
  for (const line of [...EXAM_LINES.partA, "Set one.", "Set two.", EXAM_LINES.choose, ...EXAM_LINES.chosen, ...EXAM_LINES.partB, ...EXAM_LINES.partC, ...EXAM_LINES.partCSecond]) {
    assert.ok(script.includes(line), `the script speaks "${line}"`);
  }
  // The instructions before the clock starts are shown in writing: only their first line is ever spoken, so no student's own clock has to be recorded.
  for (const line of examReadyLines(1800).slice(1)) assert.equal(script.includes(line), false, `"${line}" is read by her, not to her`);

  const { reading } = scriptedReading();
  const w = await makeWorld({ services: { reading } });
  const content = await addContent(w.store, "approved");
  const view = await go(w, PEOPLE.editor, "content.voice_view", {});
  assert.deepEqual(view, {
    voice: RECORDED_VOICE.id,
    script: { total: distinct(script).length, recorded: 0 },
    sets: { total: distinct(allSets(content).flatMap(setLines)).length, recorded: 0 },
    blocker: null,
    may_record: false,
  });

  // A draft, a set that is not published and a rejected one are not a simulation's: nothing of them is recorded. A confidential set a person approved is.
  await w.store.insert("eu_question_sets", fixtureSet(w.store, "A", { topic: "draft-topic", review_status: "ai_draft" }));
  await w.store.insert("eu_question_sets", fixtureSet(w.store, "B", { topic: "unpublished", review_status: "approved", reviewed_by: PEOPLE.editor, reviewed_at: "2026-12-07T00:00:00.000Z", publication_status: "draft" }));
  await w.store.insert("eu_question_sets", fixtureSet(w.store, "A", { topic: "rejected-topic", review_status: "rejected" }));
  assert.equal((await go(w, PEOPLE.editor, "content.voice_view", {})).sets.total, view.sets.total);
  const secret = await w.store.insert(
    "eu_question_sets",
    fixtureSet(w.store, "A", { topic: "secret-topic", bank: "confidential", review_status: "approved", reviewed_by: PEOPLE.editor, reviewed_at: "2026-12-07T00:00:00.000Z" }),
  );
  const withSecret = await go(w, PEOPLE.editor, "content.voice_view", {});
  assert.equal(withSecret.sets.total, view.sets.total + distinct(setLines(secret).filter((line) => !allSets(content).flatMap(setLines).includes(line))).length);
  // Counts only: no line's wording reaches a content screen.
  const shown = JSON.stringify(withSecret);
  for (const line of [...script, ...allSets(content).flatMap(setLines), ...setLines(secret)]) assert.equal(shown.includes(line), false);

  // A line is one line however its words are spaced.
  assert.equal(await readingKey(w.services, "Part A.  About you. "), await readingKey(w.services, "Part A. About you."));
  assert.notEqual(await readingKey(w.services, "Part A. About you."), await readingKey(w.services, "Part B. Your project."));
});

/* ------------------------------ recording ------------------------------ */

test("recording is an administrator's act, a few lines a call, each line once, and it leaves sound and counts behind, never words", async () => {
  const { reading, read, soundOf } = scriptedReading();
  const w = await makeWorld({ services: { reading } });
  const content = await addContent(w.store, "approved");
  const lines = distinct([...examSpokenScript(), ...allSets(content).flatMap(setLines)]);

  await refused(go(w, PEOPLE.editor, "content.voice_record", {}), "forbidden");
  await refused(go(w, PEOPLE.noa, "content.voice_record", {}), "forbidden");
  await refused(go(w, PEOPLE.noa, "content.voice_view", {}), "forbidden");
  await refused(go(w, null, "content.voice_record", {}), "not_signed_in");
  assert.equal(read.length, 0);
  assert.equal((await go(w, PEOPLE.admin, "content.voice_view", {})).may_record, true);

  const calls = await recordAll(w);
  assert.equal(calls, Math.ceil(lines.length / RECORDED_VOICE.batch));
  assert.deepEqual([...read].sort(), [...lines].sort(), "the provider was sent every line once, and nothing but lines");
  assert.deepEqual(read.slice(0, examSpokenScript().length), examSpokenScript(), "the script first: every simulation needs it");

  // What is stored: a row per line under a hash and the voice, its sound apart, no words.
  const rows = await w.store.find("eu_readings", {});
  assert.equal(rows.length, lines.length);
  for (const line of lines) {
    const key = await readingKey(w.services, line);
    assert.equal(rows.filter((row) => row.line_hash === key).length, 1, `"${line}" has its one row`);
  }
  for (const row of rows) {
    assert.equal(row.voice, RECORDED_VOICE.id);
    assert.equal(row.source, RECORDED_VOICE.source);
    assert.match(row.line_hash, /^[0-9a-f]{64}$/);
    assert.equal(row.mime, "audio/mpeg");
    assert.equal(row.bytes, 4);
    const sound = await w.store.get("eu_reading_audio", row.id);
    assert.ok(sound && [...soundOf.values()].includes(sound.audio), "its sound has the same id");
  }
  assert.equal(new Set(rows.map((row) => row.line_hash)).size, lines.length);
  const kept = JSON.stringify([rows, await w.store.find("eu_audit_log", {})]);
  for (const line of lines) assert.equal(kept.includes(line), false, `"${line}" is stored nowhere but in its own set or script`);

  // The audit log: that lines were recorded, how many, with what.
  const audited = await w.store.find("eu_audit_log", { where: { action: "voice.record" } });
  assert.equal(audited.length, calls);
  assert.equal(audited.reduce((sum, row) => sum + Number(row.details.recorded), 0), lines.length);
  for (const row of audited) {
    assert.equal(row.actor_id, PEOPLE.admin);
    assert.deepEqual(Object.keys(row.details).sort(), ["failed", "recorded", "source", "voice"]);
  }

  // Nothing is missing: another call asks the provider for nothing and writes nothing.
  const again = await go(w, PEOPLE.admin, "content.voice_record", {});
  assert.equal(again.recorded_now, 0);
  assert.equal(again.failed, false);
  assert.equal(read.length, lines.length);
  assert.equal((await w.store.find("eu_audit_log", { where: { action: "voice.record" } })).length, calls);

  // A set a person approves later is missing until it is recorded; only its lines are sent.
  const later = await w.store.insert("eu_question_sets", fixtureSet(w.store, "B", { topic: "later", review_status: "approved", reviewed_by: PEOPLE.editor, reviewed_at: "2026-12-08T00:00:00.000Z" }));
  const fresh = distinct(setLines(later)).filter((line) => !lines.includes(line));
  assert.ok(fresh.length > 0);
  const status = await go(w, PEOPLE.editor, "content.voice_view", {});
  assert.equal(status.sets.total - status.sets.recorded, fresh.length);
  assert.equal((await go(w, PEOPLE.admin, "content.voice_record", {})).recorded_now, fresh.length);
  assert.deepEqual(read.slice(lines.length).sort(), [...fresh].sort());
});

test("nothing is recorded without the voice it is recorded with: no provider, another provider, a provider that fails", async () => {
  // No reading provider: the screen says so and a call does nothing.
  const w = await makeWorld();
  await addContent(w.store, "approved");
  assert.equal((await go(w, PEOPLE.admin, "content.voice_view", {})).blocker, "not_configured");
  const none = await go(w, PEOPLE.admin, "content.voice_record", {});
  assert.deepEqual([none.recorded_now, none.failed, none.blocker], [0, false, "not_configured"]);
  assert.equal((await w.store.find("eu_readings", {})).length, 0);

  // Another model or voice under the same id would be two voices in one simulation.
  const other = scriptedReading({ name: "openai:another-model:marin" });
  const w2 = await makeWorld({ services: { reading: other.reading } });
  await addContent(w2.store, "approved");
  const changed = await go(w2, PEOPLE.admin, "content.voice_record", {});
  assert.deepEqual([changed.recorded_now, changed.blocker], [0, "voice_changed"]);
  assert.equal(other.read.length, 0, "it is not asked for a single line");
  assert.equal((await w2.store.find("eu_audit_log", { where: { action: "voice.record" } })).length, 0);

  // The provider fails on the third line: two are kept, it is not asked again in that call, and the next call goes on from there.
  const failing = scriptedReading({ failAt: 3 });
  const w3 = await makeWorld({ services: { reading: failing.reading } });
  await addContent(w3.store, "approved");
  const broke = await go(w3, PEOPLE.admin, "content.voice_record", {});
  assert.deepEqual([broke.recorded_now, broke.failed, broke.script.recorded], [2, true, 2]);
  assert.equal(failing.read.length, 3);
  assert.equal((await w3.store.find("eu_readings", {})).length, 2);
  assert.equal((await w3.store.find("eu_reading_audio", {})).length, 2);
  const [row] = await w3.store.find("eu_audit_log", { where: { action: "voice.record" } });
  assert.deepEqual([row.details.recorded, row.details.failed], [2, true]);
  const next = await go(w3, PEOPLE.admin, "content.voice_record", {});
  assert.deepEqual([next.recorded_now, next.failed], [RECORDED_VOICE.batch, false]);
  assert.equal(failing.read[3], failing.read[2], "the line that failed is the first one asked for again");
});

/* ------------------------------ a simulation ------------------------------ */

test("a simulation plays its recordings to every student and calls no provider: each line her step reads, word for word, from the equipment check to the last set", async () => {
  const { reading, read, soundOf } = scriptedReading();
  // Noa has no AI consent on record: nothing of hers is sent anywhere, so the recorded voice asks for none.
  const w = await makeWorld({ services: { reading } });
  const content = await addContent(w.store, "approved");
  await recordAll(w);
  const paid = read.length;

  const { session_id } = await go(w, PEOPLE.noa, "student.session_start", { kind: "simulation", mode: "exam" });
  const ready = await go(w, PEOPLE.noa, "student.session_view", { session_id });
  assert.equal(ready.step.kind, "ready");
  assert.equal(ready.recorded_reading, true);
  assert.deepEqual(ready.voice, { available: false, reason: "exam_mode", engine: null }, "no live voice, as before");
  assert.deepEqual(await go(w, PEOPLE.noa, "student.session_voice", { session_id }), { grant: null, reason: "exam_mode" });

  // The equipment check: the first line of the instructions, in the recorded voice. The rest of them she reads; her own clock is never spoken.
  const check = await go(w, PEOPLE.noa, "student.read_aloud", { session_id, index: 0 });
  assert.deepEqual(check, { clip: { text: examVoiceCheckLine(), audio: soundOf.get(examVoiceCheckLine()), mime: "audio/mpeg" }, reason: null });
  for (let index = 1; index < sayOf(ready).length; index++) {
    assert.deepEqual(await go(w, PEOPLE.noa, "student.read_aloud", { session_id, index }), { clip: null, reason: "not_recorded" });
  }
  assert.deepEqual(await go(w, PEOPLE.noa, "student.read_aloud", { session_id, index: sayOf(ready).length }), { clip: null, reason: "no_line" });
  await refused(go(w, PEOPLE.lior, "student.read_aloud", { session_id, index: 0 }), "session_not_found");

  // Every step that reads aloud, to the end.
  const spoken: string[] = [];
  const begun = await go(w, PEOPLE.noa, "student.session_begin", { session_id });
  assert.equal(begun.step.kind, "choose");
  if (begun.step.kind !== "choose") return;
  assert.equal(begun.recorded_reading, true);
  for (const clip of await hear(w, PEOPLE.noa, session_id, begun)) {
    assert.equal(clip.audio, soundOf.get(clip.text), "the sound recorded for exactly this line");
    spoken.push(clip.text);
  }
  let view = await go(w, PEOPLE.noa, "student.set_choose", { session_id, set_id: begun.step.options[1].set_id });
  const parts: string[] = [];
  while (view.step.kind === "answer") {
    const step = view.step;
    parts.push(step.response);
    assert.equal(view.recorded_reading, true, "the voice is the same from the first line to the last");
    for (const clip of await hear(w, PEOPLE.noa, session_id, view)) {
      assert.equal(clip.audio, soundOf.get(clip.text));
      spoken.push(clip.text);
    }
    view = await answer(w, PEOPLE.noa, step.response_id, step.response === "A" ? 40 : 70);
  }
  assert.deepEqual(parts, ["A", "B", "C1", "C2"]);
  assert.equal(view.step.kind, "finished");
  assert.equal(view.recorded_reading, false, "a finished session reads nothing");
  await refused(go(w, PEOPLE.noa, "student.read_aloud", { session_id, index: 0 }), "session_ended");
  assert.equal(read.length, paid, "the whole simulation, every line of it asked for, called the provider not once");

  // The guard against drift: what the steps read is what the session is checked for, and every fixed line among it is in the script that is recorded.
  const session = await w.store.get("eu_sessions", session_id);
  assert.ok(session);
  const sets = new Map(allSets(content).map((set) => [set.id, set]));
  const checked = simulationLines(session.form, sets);
  assert.ok(checked);
  const ofSets = new Set(allSets(content).flatMap(setLines));
  for (const line of [examVoiceCheckLine(), ...spoken]) {
    assert.ok(checked.includes(line), `"${line}" is read aloud, so the session is checked for it`);
    if (!ofSets.has(line)) assert.ok(examSpokenScript().includes(line), `"${line}" is a fixed line, so the script lists it for recording`);
  }

  // The recordings need no provider at all: with none configured, the next student's simulation is read the same way.
  w.services.reading = null;
  const second = await go(w, PEOPLE.lior, "student.session_start", { kind: "simulation", mode: "exam" });
  const liorReady = await go(w, PEOPLE.lior, "student.session_view", { session_id: second.session_id });
  assert.equal(liorReady.recorded_reading, true);
  assert.equal((await go(w, PEOPLE.lior, "student.read_aloud", { session_id: second.session_id, index: 0 })).clip?.audio, soundOf.get(examVoiceCheckLine()), "the same sound for every student");
});

test("extra time changes nothing she hears: a student with an accommodation gets the same recorded voice", async () => {
  const { reading, read } = scriptedReading();
  const w = await makeWorld({ services: { reading } });
  await addContent(w.store, "approved");
  await recordAll(w);
  const paid = read.length;
  await go(w, PEOPLE.tamar, "teacher.accommodation_set", { student_id: PEOPLE.noa, extra_time_percent: 25, question_text: true });

  const { session_id } = await go(w, PEOPLE.noa, "student.session_start", { kind: "simulation", mode: "exam" });
  const ready = await go(w, PEOPLE.noa, "student.session_view", { session_id });
  assert.ok(sayOf(ready).some((line) => line.includes("37 minutes and 30 seconds")), "her own clock is in the written instructions");
  assert.equal(ready.recorded_reading, true);
  const begun = await go(w, PEOPLE.noa, "student.session_begin", { session_id });
  assert.equal(begun.recorded_reading, true);
  assert.equal((await hear(w, PEOPLE.noa, session_id, begun)).length, sayOf(begun).length);
  assert.equal(read.length, paid);
});

test("one voice per simulation: a session with any line not recorded when it was created is read by the device, to its end", async () => {
  const { reading, read } = scriptedReading();
  const w = await makeWorld({ services: { reading } });
  const content = await addContent(w.store, "approved");

  // One call of several: the script's first lines are recorded, the sets are not.
  const first = await go(w, PEOPLE.admin, "content.voice_record", {});
  assert.equal(first.recorded_now, RECORDED_VOICE.batch);
  const early = await go(w, PEOPLE.noa, "student.session_start", { kind: "simulation", mode: "exam" });
  const earlyReady = await go(w, PEOPLE.noa, "student.session_view", { session_id: early.session_id });
  assert.equal(earlyReady.recorded_reading, false);
  assert.deepEqual(
    await go(w, PEOPLE.noa, "student.read_aloud", { session_id: early.session_id, index: 0 }),
    { clip: null, reason: "not_recorded" },
    "a line that is recorded is still not played: the device reads all of this session",
  );

  // The recording is finished while she is in it. Her session stays as it began; one created after it is read by the recorded voice.
  await recordAll(w);
  const paid = read.length;
  const earlyBegun = await go(w, PEOPLE.noa, "student.session_begin", { session_id: early.session_id });
  assert.equal(earlyBegun.recorded_reading, false);
  assert.deepEqual(await go(w, PEOPLE.noa, "student.read_aloud", { session_id: early.session_id, index: 0 }), { clip: null, reason: "not_recorded" });
  const later = await go(w, PEOPLE.lior, "student.session_start", { kind: "simulation", mode: "exam" });
  assert.equal((await go(w, PEOPLE.lior, "student.session_view", { session_id: later.session_id })).recorded_reading, true);

  // A line of the clip's first set is gone (as when its wording changes): every simulation uses that clip, so the next one is the device's.
  const key = await readingKey(w.services, content.c1.questions[0]);
  const [gone] = await w.store.find("eu_readings", { where: { voice: RECORDED_VOICE.id, line_hash: key } });
  assert.ok(gone);
  await w.store.remove("eu_readings", gone.id);
  const after = await go(w, PEOPLE.maya, "student.session_start", { kind: "simulation", mode: "exam" });
  assert.equal((await go(w, PEOPLE.maya, "student.session_view", { session_id: after.session_id })).recorded_reading, false);
  assert.equal(read.length, paid, "and no session of a student ever asks the provider for the missing line");
});

test("learning and practice are as they were: no recorded voice, and the reading voice keeps its gate", async () => {
  const { reading, read } = scriptedReading();
  const w = await makeWorld({ services: { reading } });
  await addContent(w.store, "approved");
  await recordAll(w);
  const paid = read.length;

  // No AI consent: the device reads her practice, although every line of the set is recorded.
  const { session_id } = await go(w, PEOPLE.noa, "student.session_start", { kind: "part", mode: "practice", part: "B" });
  const begun = await go(w, PEOPLE.noa, "student.session_begin", { session_id });
  assert.equal(begun.recorded_reading, false);
  assert.ok(sayOf(begun).length > 0);
  assert.deepEqual(await go(w, PEOPLE.noa, "student.read_aloud", { session_id, index: 0 }), { clip: null, reason: "no_ai_consent" });
  assert.equal(read.length, paid);
});
