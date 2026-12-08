/**
 * Acceptance 22, screen layer: Aria's neural mind follows the real state of
 * the room's audio and nothing else.
 *
 *  - The room's state (components/english-unit/aria/aria-state.ts): the mind
 *    moves as speech only while the reading voice speaks, shows work only
 *    while something is really saved or asked, and listens only while the
 *    microphone records.
 *  - The reading voice (lib/english-unit/client/speech.ts): "speaking" is
 *    true only once the device's speech engine says the sound started, and
 *    ends with it, with a stop, or when the sound never starts.
 *
 *  - Aria's live voice: its audio drives the same states. Her voice playing
 *    is speaking, the student heard while she can hear is listening, the
 *    model behind her working is processing; never more than that.
 *
 * What this does not cover: a real browser's speech engine (its events are
 * faked here), real audio levels (the live voice's edges are tested in
 * live-voice-core.test.ts), and the mind's drawing itself.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { ariaStateOf, MIND_OF, type AriaInputs } from "../../components/english-unit/aria/aria-state.ts";
import { Speaker, SPEAKER_IDLE } from "../../lib/english-unit/client/speech.ts";

/* ------------------------------ the room's state ------------------------------ */

function everyInput(): AriaInputs[] {
  const all: AriaInputs[] = [];
  for (const finished of [false, true])
    for (const online of [false, true])
      for (const speaking of [false, true])
        for (const activity of ["idle", "listening", "processing"] as const)
          for (const busy of [false, true]) all.push({ finished, online, speaking, activity, busy });
  return all;
}

test("acceptance 22: the mind speaks only while the voice speaks, works only while work is done, listens only while recording", () => {
  for (const input of everyInput()) {
    const state = ariaStateOf(input);
    const mind = MIND_OF[state];
    const live = !input.finished && input.online;
    const label = JSON.stringify(input);
    assert.equal(mind === "speaking", live && input.speaking, `speaking: ${label}`);
    assert.equal(mind === "listening", live && !input.speaking && input.activity === "listening", `listening: ${label}`);
    assert.equal(mind === "thinking", live && !input.speaking && input.activity !== "listening" && (input.activity === "processing" || input.busy), `thinking: ${label}`);
    assert.equal(state === "completed", input.finished, `completed: ${label}`);
    assert.equal(state === "reconnecting", !input.finished && !input.online, `reconnecting: ${label}`);
  }
});

test("the live voice drives the same states: her voice is speaking, the student heard is listening, the model's work is processing", () => {
  const calm: AriaInputs = { finished: false, online: true, speaking: false, activity: "idle", busy: false };
  const quiet = { speaking: false, listening: false, working: false };
  assert.equal(ariaStateOf({ ...calm, live: quiet }), "idle", "an open voice with nothing going on is idle");
  assert.equal(ariaStateOf({ ...calm, live: null }), "idle");
  for (const speaking of [false, true])
    for (const listening of [false, true])
      for (const working of [false, true])
        for (const activity of ["idle", "listening", "processing"] as const)
          for (const reading of [false, true]) {
            const input: AriaInputs = { ...calm, speaking: reading, activity, live: { speaking, listening, working } };
            const state = ariaStateOf(input);
            const label = JSON.stringify(input);
            assert.equal(state === "speaking", reading || speaking, `speaking: ${label}`);
            assert.equal(state === "listening", !reading && !speaking && (activity === "listening" || listening), `listening: ${label}`);
            assert.equal(state === "processing", !reading && !speaking && activity !== "listening" && !listening && (activity === "processing" || working), `processing: ${label}`);
          }
  // The end and a dropped connection stay as they were, whatever the voice does.
  const loud = { speaking: true, listening: true, working: true };
  assert.equal(ariaStateOf({ ...calm, finished: true, live: loud }), "completed");
  assert.equal(ariaStateOf({ ...calm, online: false, live: loud }), "reconnecting");
});

test("nothing going on is idle, never processing; a dropped connection and the end are still", () => {
  const calm: AriaInputs = { finished: false, online: true, speaking: false, activity: "idle", busy: false };
  assert.equal(ariaStateOf(calm), "idle");
  assert.equal(ariaStateOf({ ...calm, busy: true }), "processing");
  assert.equal(ariaStateOf({ ...calm, activity: "processing" }), "processing");
  assert.equal(ariaStateOf({ ...calm, activity: "listening", busy: true }), "listening");
  assert.equal(ariaStateOf({ ...calm, online: false, speaking: true, busy: true }), "reconnecting");
  assert.equal(ariaStateOf({ ...calm, finished: true, online: false, speaking: true }), "completed");
  assert.deepEqual([MIND_OF.reconnecting, MIND_OF.completed, MIND_OF.idle], ["idle", "idle", "idle"]);
});

/* ------------------------------ the reading voice ------------------------------ */

class FakeUtterance {
  lang = "";
  voice: unknown = null;
  rate = 1;
  volume = 1;
  onstart: (() => void) | null = null;
  onend: (() => void) | null = null;
  onerror: ((event: { error: string }) => void) | null = null;
  readonly text: string;
  constructor(text: string) {
    this.text = text;
  }
}

class FakeSynth {
  readonly spoken: FakeUtterance[] = [];
  cancelled = 0;
  speaking = false;
  pending = false;
  getVoices() {
    return [{ lang: "en-US", name: "Samantha", localService: true }];
  }
  addEventListener() {}
  removeEventListener() {}
  speak(utterance: FakeUtterance) {
    this.spoken.push(utterance);
  }
  cancel() {
    this.cancelled += 1;
  }
}

const globals = globalThis as Record<string, unknown>;

/** A Speaker on a fake device. `withEngine: false` is a device that cannot speak at all. */
function device(withEngine = true): { speaker: Speaker; synth: FakeSynth } {
  const synth = new FakeSynth();
  globals.window = withEngine ? { speechSynthesis: synth } : {};
  globals.SpeechSynthesisUtterance = FakeUtterance;
  const speaker = new Speaker();
  return { speaker, synth };
}

test.afterEach(() => {
  delete globals.window;
  delete globals.SpeechSynthesisUtterance;
});

/** Lets the speaker's awaits run (setImmediate is not one of the faked timers). */
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

test("the voice is 'speaking' only after the engine says the sound started, and not after it ended", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { speaker, synth } = device();
  const done = speaker.speak(["Hello there.", "   ", "What do you think?"]);
  await settle();
  assert.equal(synth.spoken.length, 1);
  assert.deepEqual(speaker.getSnapshot(), SPEAKER_IDLE, "nothing is heard before the engine says it started");

  synth.spoken[0].onstart?.();
  assert.deepEqual(speaker.getSnapshot(), { speaking: true, line: 0 });
  synth.spoken[0].onend?.();
  await settle();
  // The engine's pause between two lines of one reading: still the same reading.
  assert.equal(speaker.getSnapshot().speaking, true);
  assert.deepEqual(synth.spoken.map((utterance) => utterance.text), ["Hello there.", "What do you think?"], "an empty line is skipped");

  synth.spoken[1].onstart?.();
  assert.deepEqual(speaker.getSnapshot(), { speaking: true, line: 2 });
  synth.spoken[1].onend?.();
  assert.equal(await done, "done");
  assert.deepEqual(speaker.getSnapshot(), SPEAKER_IDLE);
});

test("a sound that never starts: after three seconds the reading stops as blocked, and she was never shown speaking", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { speaker, synth } = device();
  const changes: boolean[] = [];
  speaker.subscribe(() => changes.push(speaker.getSnapshot().speaking));
  const done = speaker.speak(["Hello."]);
  await settle();
  t.mock.timers.tick(2999);
  assert.equal(speaker.getSnapshot().speaking, false);
  t.mock.timers.tick(1);
  assert.equal(await done, "blocked");
  assert.ok(synth.cancelled >= 2, "the engine was told to drop the line");
  assert.equal(changes.includes(true), false);
});

test("the next line of a reading that never starts ends the speaking state within three seconds", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { speaker, synth } = device();
  const done = speaker.speak(["One.", "Two."]);
  await settle();
  synth.spoken[0].onstart?.();
  synth.spoken[0].onend?.();
  await settle();
  assert.equal(speaker.getSnapshot().speaking, true);
  t.mock.timers.tick(3000);
  assert.equal(await done, "blocked");
  assert.deepEqual(speaker.getSnapshot(), SPEAKER_IDLE);
});

test("a stop silences her at once, and late events of the stopped line change nothing", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { speaker, synth } = device();
  const done = speaker.speak(["A long question about your project."]);
  await settle();
  synth.spoken[0].onstart?.();
  assert.equal(speaker.getSnapshot().speaking, true);
  speaker.stop();
  assert.deepEqual(speaker.getSnapshot(), SPEAKER_IDLE);
  assert.equal(await done, "stopped");
  synth.spoken[0].onstart?.();
  synth.spoken[0].onend?.();
  assert.deepEqual(speaker.getSnapshot(), SPEAKER_IDLE);
});

test("an engine that refuses or fails ends the speaking state; a device with no engine never speaks", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  for (const [error, outcome] of [
    ["not-allowed", "blocked"],
    ["synthesis-failed", "unavailable"],
  ] as const) {
    const { speaker, synth } = device();
    const done = speaker.speak(["Hello."]);
    await settle();
    synth.spoken[0].onstart?.();
    synth.spoken[0].onerror?.({ error });
    assert.equal(await done, outcome);
    assert.deepEqual(speaker.getSnapshot(), SPEAKER_IDLE, error);
  }

  const { speaker } = device(false);
  assert.equal(await speaker.speak(["Hello."]), "unavailable");
  assert.deepEqual(speaker.getSnapshot(), SPEAKER_IDLE);
});
