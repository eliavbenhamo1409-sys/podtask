// A recorded GPT-Live session (2026-11-28, Hebrew, gpt-live-1.1 + gpt-6.2-sol)
// replayed through LiveCore: the real event shapes and the real timing of
// audio, transcript fragments and delegated work.
// The fixture holds: data-channel events (slimmed), the host's audio edges
// measured on the remote track, and the moments the scripted student spoke.
// Run from the repo root:
//   node --experimental-transform-types --import ./tests/integrity/register.mjs --test "tests/realtime/*.test.ts"
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LiveCore, type DirectorNote, type LiveServerEvent, type LiveToolCall } from "../../lib/realtime/live-core.ts";

interface Row {
  t: number;
  k: "ev" | "host_on" | "host_off" | "clip";
  at?: number;
  dur?: number;
  m?: LiveServerEvent;
}

const rows = JSON.parse(
  readFileSync(new URL("./fixtures/live-spike-he.json", import.meta.url), "utf8"),
) as Row[];

function replay() {
  const hostTurns: string[] = [];
  const userTurns: { text: string; startedAt: number }[] = [];
  const notes: DirectorNote[] = [];
  const tools: LiveToolCall[] = [];
  const edges: string[] = [];
  const busy: boolean[] = [];
  const core = new LiveCore({
    onHostTurnDone: (text) => hostTurns.push(text),
    onUserTurnDone: (text, info) => userTurns.push({ text, startedAt: info.startedAt }),
    onDirectorNote: (n) => notes.push(n),
    onToolCall: (c) => {
      tools.push(c);
      core.noteToolResult(c.delegationId); // the room answers at once
    },
    onHostSpeechStart: () => edges.push("host_on"),
    onHostSpeechStop: (_id, reason) => edges.push(`host_off:${reason}`),
    onUserSpeechStart: () => edges.push("user_on"),
    onUserSpeechStop: () => edges.push("user_off"),
    onDirectorBusy: (b) => busy.push(b),
  });
  // Audio levels over time, rebuilt from the recorded edges.
  const hostSpans: [number, number][] = [];
  let open: number | null = null;
  for (const r of rows) {
    if (r.k === "host_on") open = r.at!;
    if (r.k === "host_off" && open !== null) {
      hostSpans.push([open, r.at!]);
      open = null;
    }
  }
  const userSpans: [number, number][] = rows.filter((r) => r.k === "clip").map((r) => [r.t, r.t + r.dur!]);
  const inSpan = (spans: [number, number][], t: number) => spans.some(([a, b]) => t >= a && t < b);
  const events = rows.filter((r) => r.k === "ev");
  const end = rows[rows.length - 1].t + 6000;
  let next = 0;
  for (let t = rows[0].t; t <= end; t += 33) {
    while (next < events.length && events[next].t <= t) {
      core.handleEvent(events[next].m!, t);
      next += 1;
    }
    core.noteLevels(inSpan(hostSpans, t) ? 0.2 : 0, inSpan(userSpans, t) ? 0.3 : 0, t);
    core.tick(t);
  }
  return { core, hostTurns, userTurns, notes, tools, edges, busy, clips: userSpans };
}

test("recorded session: the student's three turns come out whole, at the time they were spoken", () => {
  const { userTurns, clips } = replay();
  assert.equal(userTurns.length, 3, JSON.stringify(userTurns.map((u) => u.text)));
  assert.match(userTurns[0].text, /^לדעתי הטענה המרכזית/);
  assert.match(userTurns[0].text, /תכופים יותר\.?$/);
  assert.match(userTurns[1].text, /פשוט חשוב/);
  assert.match(userTurns[2].text, /לא הבנתי את השאלה/);
  for (let i = 0; i < 3; i++) {
    const offset = userTurns[i].startedAt - clips[i][0];
    assert.ok(offset >= 0 && offset < 600, `turn ${i} starts ${offset} ms after the speech`);
  }
});

test("recorded session: host turns are the greeting, the questions and the rephrasing", () => {
  const { hostTurns, core } = replay();
  const all = hostTurns.join(" | ");
  assert.match(hostTurns[0], /שיחה, לא מבחן/);
  assert.match(hostTurns[0], /\?$/);
  assert.ok(hostTurns.some((t) => /מה משך אותך דווקא לנושא הזה/.test(t)), all);
  assert.ok(hostTurns.some((t) => /עגבניות בערבה/.test(t)), all);
  assert.match(hostTurns[hostTurns.length - 1], /^בטח\./);
  // Her "אהה" / "כן" while the student was talking are listening sounds, not turns.
  assert.ok(!hostTurns.some((t) => /^(אהה|כן)\.?$/.test(t.trim())), all);
  assert.equal(core.metrics().backchannels, 2);
  // The internal tag is never part of what she said.
  assert.ok(!/\[\[|\]\]/.test(all));
});

test("recorded session: two delegations, one with a flag, notes parsed", () => {
  const { notes, tools, busy, core } = replay();
  assert.equal(notes.length, 2);
  assert.equal(notes[0].text, "מה משך אותך דווקא לנושא הזה?");
  assert.equal(notes[0].move, null, "this recorded note came without its tag");
  assert.equal(notes[1].move, "next");
  assert.equal(notes[1].question, 2);
  assert.match(notes[1].text, /^במקרה של העגבניות בערבה/);
  assert.equal(tools.length, 1);
  assert.equal(tools[0].name, "flag_answer");
  assert.equal(tools[0].args.category, "generic_answer");
  assert.deepEqual(busy, [true, false, true, false]);
  const m = core.metrics();
  assert.equal(m.delegations, 2);
  assert.equal(m.backend_responses, 3);
  assert.equal(m.delegation_ms.length, 2);
  assert.ok(m.delegation_ms[0] < 2500 && m.delegation_ms[1] < 5000, JSON.stringify(m.delegation_ms));
  assert.equal(m.voice_seconds, 78);
  assert.equal(m.echoes_dropped, 0);
});
