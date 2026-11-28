// The GPT-Live engine's pure core: speech edges from audio levels, turns from
// transcript fragments, the director's notes and tool calls, measurements.
// Run from the repo root:
//   node --experimental-transform-types --import ./tests/integrity/register.mjs --test "tests/realtime/*.test.ts"
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  LiveCore,
  parseDirectorNote,
  wordOverlap,
  type DirectorNote,
  type LiveCoreCallbacks,
  type LiveToolCall,
} from "../../lib/realtime/live-core.ts";

interface Recorded {
  log: string[];
  hostTurns: { text: string; startedAt: number }[];
  userTurns: { text: string; startedAt: number; overlappedHost: boolean }[];
  notes: DirectorNote[];
  tools: LiveToolCall[];
  busy: boolean[];
  stalls: number;
  unavailable: string[];
}

function make(): { core: LiveCore; rec: Recorded; clock: { now: number } } {
  const rec: Recorded = { log: [], hostTurns: [], userTurns: [], notes: [], tools: [], busy: [], stalls: 0, unavailable: [] };
  let n = 0;
  const cb: LiveCoreCallbacks = {
    onSessionStarted: () => rec.log.push("started"),
    onUserSpeechStart: () => rec.log.push("user_on"),
    onUserSpeechStop: () => rec.log.push("user_off"),
    onHostSpeechStart: () => rec.log.push("host_on"),
    onHostSpeechStop: (_id, reason) => rec.log.push(`host_off:${reason}`),
    onHostDelta: (text) => rec.log.push(`host_delta:${text}`),
    onHostTurnDone: (text, _id, info) => rec.hostTurns.push({ text, startedAt: info.startedAt }),
    onUserTurnDone: (text, info) =>
      rec.userTurns.push({ text, startedAt: info.startedAt, overlappedHost: info.overlappedHost }),
    onDirectorNote: (note) => rec.notes.push(note),
    onToolCall: (call) => rec.tools.push(call),
    onDirectorBusy: (b) => rec.busy.push(b),
    onDirectorStalled: () => {
      rec.stalls += 1;
    },
    onDirectorUnavailable: (m) => rec.unavailable.push(m),
  };
  const core = new LiveCore(cb, { makeId: () => `t${++n}` });
  return { core, rec, clock: { now: 1_000_000 } };
}

/** Advance the clock in 33 ms steps with constant audio levels. */
function run(core: LiveCore, clock: { now: number }, ms: number, levels: { host?: number; user?: number } = {}): void {
  const end = clock.now + ms;
  while (clock.now < end) {
    clock.now += 33;
    core.noteLevels(levels.host ?? 0, levels.user ?? 0, clock.now);
    core.tick(clock.now);
  }
}

const hostDelta = (delta: string, start_ms = 0, end_ms = 0) => ({ type: "session.output_transcript.delta", delta, start_ms, end_ms });
const userDelta = (delta: string, start_ms = 0, end_ms = 0) => ({ type: "session.input_transcript.delta", delta, start_ms, end_ms });
const backend = (delegation_id: string, event: Record<string, unknown>) => ({ type: "response.event", delegation_id, event });

test("parseDirectorNote reads the status tag and strips it", () => {
  assert.deepEqual(parseDirectorNote("[[q:3 move:next]]\nאיך בחרת את המדגם?"), {
    question: 3,
    move: "next",
    text: "איך בחרת את המדגם?",
  });
  assert.deepEqual(parseDirectorNote("  [[ Q:5  move:WRAP ]] תודה רבה"), { question: 5, move: "wrap", text: "תודה רבה" });
  assert.deepEqual(parseDirectorNote("[[q:2, move:stay]] ומה הדוגמה?"), { question: 2, move: "stay", text: "ומה הדוגמה?" });
  // No tag, or an unknown move: the room falls back to its own detection.
  assert.deepEqual(parseDirectorNote("שאלה בלי תג"), { question: null, move: null, text: "שאלה בלי תג" });
  assert.equal(parseDirectorNote("[[q:2 move:jump]] x").move, null);
});

test("a host turn: speech edges from audio, one finished turn from the fragments", () => {
  const { core, rec, clock } = make();
  core.handleEvent({ type: "session.started", session: { id: "live_1" } }, clock.now);
  assert.equal(core.isStarted, true);
  run(core, clock, 300); // silence
  const t0 = clock.now;
  run(core, clock, 200, { host: 0.2 });
  core.handleEvent(hostDelta("שלום, "), clock.now);
  run(core, clock, 900, { host: 0.2 });
  core.handleEvent(hostDelta("מה הטענה המרכזית?", 100, 900), clock.now);
  run(core, clock, 400, { host: 0.2 });
  assert.equal(rec.hostTurns.length, 0, "still speaking");
  run(core, clock, 2500); // she stops
  assert.deepEqual(rec.log.filter((l) => !l.startsWith("host_delta")), ["started", "host_on", "host_off:stopped"]);
  assert.equal(rec.hostTurns.length, 1);
  assert.equal(rec.hostTurns[0].text, "שלום, מה הטענה המרכזית?");
  // The turn began when the audio rose, not when the text arrived.
  assert.ok(Math.abs(rec.hostTurns[0].startedAt - t0) < 80, `startedAt ${rec.hostTurns[0].startedAt - t0}`);
});

test("a student turn keeps the moment the speech began, even when the transcript is late", () => {
  const { core, rec, clock } = make();
  run(core, clock, 300);
  const t0 = clock.now;
  run(core, clock, 4000, { user: 0.3 });
  run(core, clock, 800); // stopped; transcript not here yet
  core.handleEvent(userDelta("לדעתי הטענה היא "), clock.now);
  run(core, clock, 300);
  core.handleEvent(userDelta("שהחקלאות הסתגלה"), clock.now);
  assert.equal(rec.userTurns.length, 0);
  run(core, clock, 3000);
  assert.equal(rec.userTurns.length, 1);
  assert.equal(rec.userTurns[0].text, "לדעתי הטענה היא שהחקלאות הסתגלה");
  assert.ok(rec.userTurns[0].startedAt - t0 < 200, "bound to the start of the speech");
  assert.equal(rec.userTurns[0].overlappedHost, false);
});

test("a pause to think does not end the student's turn while the audio continues", () => {
  const { core, rec, clock } = make();
  run(core, clock, 2000, { user: 0.3 });
  core.handleEvent(userDelta("אני חושבת ש"), clock.now);
  run(core, clock, 900); // a short pause, under the release time
  run(core, clock, 2000, { user: 0.3 });
  core.handleEvent(userDelta(" זה מורכב"), clock.now);
  assert.equal(rec.userTurns.length, 0);
  assert.deepEqual(rec.log, ["user_on"], "one stretch of speech");
  run(core, clock, 3500);
  assert.equal(rec.userTurns.length, 1);
  assert.equal(rec.userTurns[0].text, "אני חושבת ש זה מורכב");
});

test("a listening sound over the student's speech is not a host turn", () => {
  const { core, rec, clock } = make();
  run(core, clock, 1500, { user: 0.3 });
  run(core, clock, 400, { user: 0.3, host: 0.2 });
  core.handleEvent(hostDelta("מממ"), clock.now);
  run(core, clock, 3000, { user: 0.3 });
  run(core, clock, 3000);
  assert.equal(rec.hostTurns.length, 0);
  assert.ok(!rec.log.includes("host_on"), "the room never hears about it");
  assert.equal(core.metrics().backchannels, 1);
});

test("the host answering over the student is a real turn once it is more than a sound", () => {
  const { core, rec, clock } = make();
  run(core, clock, 1500, { user: 0.3 });
  run(core, clock, 300, { user: 0.3, host: 0.2 });
  core.handleEvent(hostDelta("רגע, "), clock.now);
  assert.ok(!rec.log.some((l) => l.startsWith("host_delta")), "held back for now");
  run(core, clock, 300, { user: 0.3, host: 0.2 });
  core.handleEvent(hostDelta("בואי נחזור לשאלה על החממות"), clock.now);
  assert.ok(rec.log.includes("host_on"));
  assert.ok(rec.log.includes("host_delta:רגע, בואי נחזור לשאלה על החממות"));
  run(core, clock, 4000);
  assert.equal(rec.hostTurns.length, 1);
});

test("barge-in: the host falling silent while the student speaks is 'cleared'", () => {
  const { core, rec, clock } = make();
  run(core, clock, 300, { host: 0.2 });
  core.handleEvent(hostDelta("אז השאלה הבאה היא "), clock.now);
  run(core, clock, 1000, { host: 0.2 });
  run(core, clock, 500, { host: 0.2, user: 0.3 }); // the student cuts in
  run(core, clock, 2000, { user: 0.3 }); // she yields
  assert.ok(rec.log.includes("host_off:cleared"));
  assert.equal(core.metrics().barge_ins, 1);
});

test("director: note with tag, latency, busy flag, usage counted once", () => {
  const { core, rec, clock } = make();
  core.handleEvent({ type: "session.delegation.created", delegation: { id: "d1", target: "responses" }, response_id: "resp_1" }, clock.now);
  assert.deepEqual(rec.busy, [true]);
  run(core, clock, 2000);
  core.handleEvent(backend("d1", { type: "response.created", response: { id: "resp_1" } }), clock.now);
  core.handleEvent(backend("d1", { type: "response.output_text.delta", item_id: "m1", delta: "[[q:2 move:next]]\n" }), clock.now);
  core.handleEvent(backend("d1", { type: "response.output_text.done", item_id: "m1", text: "[[q:2 move:next]]\nואיך בחרת את מקרה הבוחן?" }), clock.now);
  const usage = { input_tokens: 3000, output_tokens: 200, input_tokens_details: { cached_tokens: 2000 }, output_tokens_details: { reasoning_tokens: 120 } };
  const done = backend("d1", { type: "response.completed", response: { id: "resp_1", usage, output: [] } });
  core.handleEvent(done, clock.now);
  core.handleEvent(done, clock.now); // a replay must not double the usage
  assert.equal(rec.notes.length, 1);
  assert.equal(rec.notes[0].question, 2);
  assert.equal(rec.notes[0].move, "next");
  assert.equal(rec.notes[0].text, "ואיך בחרת את מקרה הבוחן?");
  assert.ok(rec.notes[0].latencyMs! >= 1900 && rec.notes[0].latencyMs! <= 2100);
  assert.deepEqual(rec.busy, [true, false]);
  // The host speaks the note 700 ms later.
  run(core, clock, 700);
  run(core, clock, 300, { host: 0.2 });
  const m = core.metrics();
  assert.equal(m.backend_responses, 1);
  assert.equal(m.backend_input_tokens, 3000);
  assert.equal(m.backend_cached_tokens, 2000);
  assert.equal(m.backend_reasoning_tokens, 120);
  assert.equal(m.delegation_ms.length, 1);
  assert.equal(m.note_to_speech_ms.length, 1);
  assert.ok(m.note_to_speech_ms[0] >= 600 && m.note_to_speech_ms[0] <= 900, String(m.note_to_speech_ms[0]));
  assert.ok(m.est_cost_usd > 0);
});

test("director: a function call keeps the delegation busy until the continuation ends", () => {
  const { core, rec, clock } = make();
  core.handleEvent({ type: "session.delegation.created", delegation: { id: "d1", target: "responses" } }, clock.now);
  core.handleEvent(backend("d1", { type: "response.created", response: { id: "r1" } }), clock.now);
  core.handleEvent(
    backend("d1", {
      type: "response.output_item.done",
      item: { type: "function_call", name: "flag_answer", call_id: "call_1", arguments: '{"category":"contradiction","description":"d","quote":"q","confidence":"low"}' },
    }),
    clock.now,
  );
  assert.equal(rec.tools.length, 1);
  assert.equal(rec.tools[0].name, "flag_answer");
  assert.equal(rec.tools[0].args.category, "contradiction");
  assert.equal(rec.tools[0].delegationId, "d1");
  core.noteToolResult("d1"); // the room answered at once
  core.handleEvent(backend("d1", { type: "response.completed", response: { id: "r1", usage: { input_tokens: 10, output_tokens: 5 } } }), clock.now);
  assert.deepEqual(rec.busy, [true], "still waiting for the continuation");
  run(core, clock, 1500);
  core.handleEvent(backend("d1", { type: "response.created", response: { id: "r2" } }), clock.now);
  core.handleEvent(backend("d1", { type: "response.output_text.done", item_id: "m", text: "[[q:2 move:stay]] תני דוגמה אחת." }), clock.now);
  core.handleEvent(backend("d1", { type: "response.completed", response: { id: "r2", usage: { input_tokens: 12, output_tokens: 6 } } }), clock.now);
  assert.deepEqual(rec.busy, [true, false]);
  assert.equal(rec.notes.length, 1);
  assert.equal(core.metrics().delegation_ms.length, 1);
  assert.equal(core.metrics().backend_responses, 2);
});

test("director: a delegation with no result is reported as stalled, once", () => {
  const { core, rec, clock } = make();
  core.handleEvent({ type: "session.delegation.created", delegation: { id: "d1", target: "responses" } }, clock.now);
  run(core, clock, 9000);
  assert.equal(rec.stalls, 0);
  run(core, clock, 5000);
  assert.equal(rec.stalls, 1);
  assert.equal(core.metrics().director_stalls, 1);
});

test("a rejected backend configuration is reported once; other errors are warnings", () => {
  const { core, rec, clock } = make();
  const bad = { type: "error", error: { type: "invalid_request_error", code: "responses_validation_failed", message: "model not available" } };
  core.handleEvent(bad, clock.now);
  core.handleEvent(bad, clock.now);
  core.handleEvent({ type: "error", error: { code: null, message: "append rejected" } }, clock.now);
  assert.deepEqual(rec.unavailable, ["model not available"]);
  assert.equal(core.metrics().warnings, 3);
});

test("echo of the host's own words through the microphone is never stored as an answer", () => {
  const { core, rec, clock } = make();
  run(core, clock, 300, { host: 0.2 });
  core.handleEvent(hostDelta("איך המעבר לחממות השפיע על צריכת האנרגיה בערבה?"), clock.now);
  run(core, clock, 2500, { host: 0.2, user: 0.2 }); // the speakers leak into the mic
  core.handleEvent(userDelta("איך המעבר לחממות השפיע על צריכת האנרגיה בערבה"), clock.now);
  run(core, clock, 5000);
  assert.equal(rec.userTurns.length, 0);
  assert.equal(core.metrics().echoes_dropped, 1);
  assert.ok(wordOverlap("שלום עולם יפה", "עולם יפה מאוד") > 0.6);
});

test("flush stores what is still open when the room closes", () => {
  const { core, rec, clock } = make();
  run(core, clock, 1500, { user: 0.3 });
  core.handleEvent(userDelta("התשובה האחרונה שלי"), clock.now);
  run(core, clock, 200, { user: 0.3 });
  assert.equal(rec.userTurns.length, 0);
  core.flush(clock.now);
  assert.equal(rec.userTurns.length, 1);
  assert.equal(rec.userTurns[0].text, "התשובה האחרונה שלי");
});

test("voice latency: from the level falling on the student's side to the host's first sound", () => {
  const { core, clock } = make();
  run(core, clock, 2000, { user: 0.3 });
  run(core, clock, 600); // the student is done; the release hold is still running
  run(core, clock, 300, { host: 0.2 });
  const m = core.metrics();
  assert.equal(m.voice_latency_ms.length, 1);
  assert.ok(m.voice_latency_ms[0] >= 500 && m.voice_latency_ms[0] <= 750, String(m.voice_latency_ms[0]));
});

test("session.closed carries the final usage", () => {
  const { core, clock } = make();
  core.handleEvent({ type: "session.usage.updated", usage: { seconds: 12 }, context_window: { usage_ratio: 0.1 } }, clock.now);
  core.handleEvent({ type: "session.closed", reason: "close_requested", usage: { seconds: 95 } }, clock.now);
  const m = core.metrics();
  assert.equal(m.voice_seconds, 95);
  assert.ok(Math.abs(m.est_cost_usd - (95 / 60) * 0.05) < 0.001);
});
