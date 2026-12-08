/**
 * What a student's screens receive, read as text: the promise in the header
 * of `api/types.ts`.
 *
 * Each walk goes through a session the way a screen does, through the
 * dispatcher. At every step it reads the view the action returned and every
 * student view a screen could open at that moment (`STUDENT_VIEW_ACTIONS`),
 * and searches them for the fixture's markers (`testing/world.ts`):
 *  - ANSWER-KEY- and CLIP-ANALYSIS-: never, in any mode, at any step;
 *  - SUPPORT-: never in an exam; in learning and practice only what she asked
 *    for on the answer that is open, of that answer's set, and only those parts;
 *  - in an exam, the wording of a set before she reaches it, and of a set the
 *    session does not use.
 * The instructions written for a voice reach her browser too. In practice they
 * are held to the same markers as her screen at the same step. In learning
 * they carry teaching material (`voice/instructions.ts`), with an approved
 * key's elements and alternatives, but never its notes or guidance. Each walk
 * runs on both engines: on GPT-Live the backend's prompt and the greeting
 * are searched with the voice's instructions.
 *
 * In memory only: what is searched is how the views are built, field by field,
 * which does not depend on the store (on-postgres.test.ts compares the stores).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { call, type EuActionName, type EuInput, type EuOutput, type SessionView } from "../../supabase/functions/_shared/english-unit/index.ts";
import { EU_HOOKS, EU_REGISTRY } from "../../supabase/functions/_shared/english-unit/api/actions.ts";
import { STUDENT_VIEW_ACTIONS } from "../../supabase/functions/_shared/english-unit/api/types.ts";
import { draft, scriptedAssessor, scriptedFeedback, scriptedSpeech, synthRecording } from "../../supabase/functions/_shared/english-unit/evaluation/mock-provider.ts";
import type { EvaluationService, VoiceEngine, VoiceService } from "../../supabase/functions/_shared/english-unit/services.ts";
import type { EuQuestionSetRow } from "../../supabase/functions/_shared/english-unit/tables.ts";
import { addContent, makeWorld, PEOPLE, type FixtureContent, type TestWorld } from "../../supabase/functions/_shared/english-unit/testing/world.ts";

const NOA = PEOPLE.noa;

/** Never on a student's screen, in any mode. */
const NEVER = ["ANSWER-KEY", "CLIP-ANALYSIS"];
/** Never in a voice's instructions, not even in learning: the key's notes and guidance are the assessor's. */
const NEVER_SPOKEN = ["ANSWER-KEY-NOTE", "ANSWER-KEY-GUIDANCE"];

const ANSWER =
  "I think students should have less homework. We are at school until three and then we have more work at home. " +
  "For example, last week I had three tests and I also had to finish a project. " +
  "If we had less homework, I could play basketball with my friends and sleep more. " +
  "So in my opinion less homework will make our daily life better.";

function evaluation(): EvaluationService {
  const script = {
    coverage: {
      questions: [
        { addressed: true, evidence: [{ quote: "I think students should have less homework" }], note: "" },
        { addressed: true, evidence: [{ quote: "I could play basketball with my friends and sleep more" }], note: "" },
      ],
      elements_met: [],
      inaccuracies: [],
    },
    criteria: {
      topic_development: draft(84, "For example, last week I had three tests"),
      vocabulary: draft(80, "finish a project"),
      language: draft(66, "less homework will make our daily life better"),
    },
    delivery: draft(82, "", { audio_moments: [{ at: 12, note: "steady pace" }] }),
  };
  return {
    speech: scriptedSpeech({ text: ANSWER }),
    assessor: scriptedAssessor(script),
    secondAssessor: scriptedAssessor(script, "second"),
    versions: { engine: "eu-engine-1", prompt: "test-1", models: { assessor: "scripted" } },
  };
}

const FEEDBACK = {
  strengths: [{ skill: "give_reasons", text: "Your reason was clear.", quote: "I could play basketball with my friends and sleep more" }],
  focuses: [{ skill: "develop_ideas", text: "Add an example of your own to each idea.", quote: "For example, last week I had three tests" }],
  example: { instead_of: "less homework will make our daily life better", try: "Having less homework would make our daily lives better." },
  next_action: { text: "Next time, add an example of your own to each idea.", skill: "develop_ideas" },
};

interface Walk {
  w: TestWorld;
  content: FixtureContent;
  /** The instructions of every grant, in order. */
  told: string[];
}

/** A browser's WebRTC offer, as far as the server is concerned: text it passes on. */
const OFFER = "v=0 projection-offer";

async function world(engine: VoiceEngine = "realtime"): Promise<Walk> {
  const told: string[] = [];
  const voice: VoiceService = {
    engine,
    async mint(input) {
      // Everything a session is opened with: on Live the backend's prompt and the greeting too.
      told.push([input.instructions, input.backend ?? "", input.greeting ?? ""].join("\n\n"));
      return engine === "live"
        ? { engine: "live", model: "voice-test", session_id: "live_projection", sdp: "v=0 projection-answer" }
        : { engine: "realtime", model: "voice-test", client_secret: "ek_test_projection", expires_at: "2026-12-07T12:00:00.000Z" };
    },
  };
  const w = await makeWorld({ aiConsent: true, hooks: EU_HOOKS, services: { evaluation: evaluation(), feedback: scriptedFeedback(FEEDBACK), voice } });
  const content = await addContent(w.store, "approved");
  await go(w, "student.project_save", { title: "Recycling at our school", details: { topic: "How our school recycles paper", challenges: "Getting every class to take part" } });
  return { w, content, told };
}

function go<N extends EuActionName>(w: TestWorld, name: N, input: EuInput<N>): Promise<EuOutput<N>> {
  return call(EU_REGISTRY, w.as(NOA), name, input);
}

/** Records one file for an answer the way a browser does, and submits the answer. */
async function answer(w: TestWorld, responseId: string, seconds: number): Promise<SessionView> {
  const started = await go(w, "student.recording_start", { response_id: responseId });
  const bytes = synthRecording({ seconds, speech: [[1, seconds - 1]] });
  assert.equal(w.services.recordings.fulfil(started.upload.url.split("/").pop() ?? "", bytes), true);
  await go(w, "student.recording_commit", {
    response_id: responseId,
    path: started.upload.path,
    bytes: bytes.byteLength,
    duration_ms: seconds * 1000,
    signal: { peak_dbfs: -10, rms_dbfs: -22, clipping_ratio: 0 },
  });
  return await go(w, "student.answer_submit", { response_id: responseId, reason: "done" });
}

/* ------------------------------ reading ------------------------------ */

/** Searches what a screen received for every word it must not hold. */
function scan(where: string, received: unknown, forbidden: readonly string[]): void {
  const text = typeof received === "string" ? received : JSON.stringify(received);
  for (const word of forbidden) assert.equal(text.includes(word), false, `${where} carries "${word}"`);
}

type StudentView = (typeof STUDENT_VIEW_ACTIONS)[number];

/**
 * Every student view as a screen would open it now. The mapped type makes a
 * view added to STUDENT_VIEW_ACTIONS fail to compile here until it is read.
 */
async function everyView(w: TestWorld, sessionId: string | null): Promise<Array<[string, unknown]>> {
  const open: { [N in StudentView]: () => Promise<unknown[]> } = {
    "student.home": async () => [await go(w, "student.home", {})],
    "student.settings_view": async () => [await go(w, "student.settings_view", {})],
    "student.practice_view": async () => [await go(w, "student.practice_view", { part: "A" }), await go(w, "student.practice_view", { part: "B" }), await go(w, "student.practice_view", { part: "C" })],
    "student.simulation_view": async () => [await go(w, "student.simulation_view", {})],
    "student.session_view": async () => (sessionId ? [await go(w, "student.session_view", { session_id: sessionId })] : []),
    "student.results_view": async () => (sessionId ? [await go(w, "student.results_view", { session_id: sessionId })] : []),
    "student.progress_view": async () => [await go(w, "student.progress_view", {})],
    "student.project_view": async () => [await go(w, "student.project_view", {})],
  };
  const out: Array<[string, unknown]> = [];
  for (const name of STUDENT_VIEW_ACTIONS) for (const view of await open[name]()) out.push([name, view]);
  return out;
}

/** The view an action returned, and every view a screen could open now, searched for `forbidden`. */
async function look(w: TestWorld, sessionId: string | null, where: string, returned: unknown, forbidden: readonly string[]): Promise<void> {
  scan(where, returned, forbidden);
  for (const [name, view] of await everyView(w, sessionId)) scan(`${where}, ${name}`, view, forbidden);
}

function allSets(content: FixtureContent): EuQuestionSetRow[] {
  return [...content.partA, ...content.partB, content.c1, content.c2];
}

function setById(content: FixtureContent, id: string): EuQuestionSetRow {
  const set = allSets(content).find((s) => s.id === id);
  assert.ok(set, "the set is one of the fixture's");
  return set;
}

function simplerOf(set: EuQuestionSetRow): string {
  assert.ok(set.support, "the fixture's sets have support");
  return set.support.simpler[0];
}

/** What may not be on her screens while `open`'s answer is open, after the help she asked for on it. */
function unasked(content: FixtureContent, open: EuQuestionSetRow | null, asked: { explain: boolean; help: boolean }): string[] {
  const out = [...NEVER];
  if (!open || !asked.explain) out.push("SUPPORT-SIMPLER");
  if (!open || !asked.help) out.push("SUPPORT-IDEA", "SUPPORT-LANGUAGE");
  // Another set's simpler wording, whatever she asked for.
  for (const set of allSets(content)) if (set.id !== open?.id) out.push(simplerOf(set));
  return out;
}

/** A grant now, and its instructions held to `forbidden` (practice) or to what is never spoken (learning). */
async function voiceAt(walk: Walk, sessionId: string, mode: "learning" | "practice", where: string, forbidden: readonly string[]): Promise<string> {
  const before = walk.told.length;
  const { grant, reason } = await go(walk.w, "student.session_voice", { session_id: sessionId, sdp: OFFER });
  assert.ok(grant, `${where}: a grant (refused: ${reason})`);
  assert.equal(walk.told.length, before + 1);
  const text = walk.told[before];
  scan(`${where}, the voice's instructions`, text, mode === "practice" ? forbidden : [...NEVER_SPOKEN, ...unseenSimpler(walk.content, text, forbidden)]);
  return text;
}

/** In learning the open set's whole support is teaching material; another set's simpler wording is not, unless that set is offered too. */
function unseenSimpler(content: FixtureContent, text: string, forbidden: readonly string[]): string[] {
  const offered = allSets(content).filter((set) => text.includes(set.questions[0]));
  return forbidden.filter((word) => allSets(content).some((set) => simplerOf(set) === word && !offered.includes(set)));
}

/* ------------------------------ learning and practice ------------------------------ */

for (const engine of ["realtime", "live"] as const) {
for (const mode of ["learning", "practice"] as const) {
  for (const part of ["A", "B", "C"] as const) {
    test(`${mode}, Part ${part} (${engine}): at every step her screens hold no key and no analysis, and of the support only what she asked for on the open answer`, async () => {
      const walk = await world(engine);
      const { w, content } = walk;
      await look(w, null, "before the session", null, unasked(content, null, { explain: false, help: false }));

      const { session_id } = await go(w, "student.session_start", { kind: "part", mode, part });
      const ready = await go(w, "student.session_view", { session_id });
      await look(w, session_id, "ready", ready, unasked(content, null, { explain: false, help: false }));

      let view = await go(w, "student.session_begin", { session_id });
      if (view.step.kind === "choose") {
        await look(w, session_id, "choose", view, unasked(content, null, { explain: false, help: false }));
        view = await go(w, "student.set_choose", { session_id, set_id: view.step.options[0].set_id });
      }

      let last: { responseId: string; set: EuQuestionSetRow } | null = null;
      let answered = 0;
      while (view.step.kind === "answer") {
        const step = view.step;
        const set = setById(content, step.set.set_id);
        const where = `${mode} ${step.response}`;
        await look(w, session_id, `${where}, open`, view, unasked(content, set, { explain: false, help: false }));
        await voiceAt(walk, session_id, mode, `${where}, open`, unasked(content, set, { explain: false, help: false }));

        view = await go(w, "student.help", { response_id: step.response_id, action: "repeat_question" });
        await look(w, session_id, `${where}, after repeat_question`, view, unasked(content, set, { explain: false, help: false }));

        view = await go(w, "student.help", { response_id: step.response_id, action: "explain_question" });
        await look(w, session_id, `${where}, after explain_question`, view, unasked(content, set, { explain: true, help: false }));
        assert.ok(JSON.stringify(view).includes(simplerOf(set)), "what she asked for is on her screen");
        const explained = await voiceAt(walk, session_id, mode, `${where}, after explain_question`, unasked(content, set, { explain: true, help: false }));
        if (mode === "practice") assert.ok(explained.includes(simplerOf(set)), "Aria knows what her screen shows");

        view = await go(w, "student.help", { response_id: step.response_id, action: "help" });
        await look(w, session_id, `${where}, after help`, view, unasked(content, set, { explain: true, help: true }));
        assert.ok(JSON.stringify(view).includes("SUPPORT-IDEA"), "the ideas she asked for are on her screen");
        await voiceAt(walk, session_id, mode, `${where}, after help`, unasked(content, set, { explain: true, help: true }));

        view = await answer(w, step.response_id, part === "A" ? 40 : 70);
        if (mode === "practice") assert.equal((await go(w, "student.evaluate", { response_id: step.response_id })).status, "evaluated");
        last = { responseId: step.response_id, set };
        answered += 1;
      }
      assert.equal(answered, part === "C" ? 2 : 1);
      assert.ok(last);

      // Submitted: no answer is open, so no support is on any screen, and the results hold none.
      await look(w, session_id, `${mode}, all answered`, view, unasked(content, null, { explain: false, help: false }));
      const finished = await go(w, "student.session_finish", { session_id });
      await look(w, session_id, `${mode}, finished`, finished, unasked(content, null, { explain: false, help: false }));

      // Trying again opens a new attempt of the same set, with the help she already had on it, and nothing more.
      view = await go(w, "student.help", { response_id: last.responseId, action: "retry" });
      assert.equal(view.step.kind, "answer");
      await look(w, session_id, `${mode}, a new attempt`, view, unasked(content, last.set, { explain: true, help: true }));
      await voiceAt(walk, session_id, mode, `${mode}, a new attempt`, unasked(content, last.set, { explain: true, help: true }));
    });
  }
}

}

/* ------------------------------ exam ------------------------------ */

test("an exam: at every step her screens hold no key, no analysis and no support, and no set's wording before she reaches it", async () => {
  const walk = await world();
  const { w, content, told } = walk;
  const wording = (sets: EuQuestionSetRow[]) => sets.flatMap((set) => [set.intro, set.questions[0], set.questions[1]]);
  const closed = [...NEVER, "SUPPORT-"];

  const { session_id } = await go(w, "student.session_start", { kind: "simulation", mode: "exam" });
  const ready = await go(w, "student.session_view", { session_id });
  await look(w, session_id, "exam, ready", ready, [...closed, ...wording(allSets(content))]);

  const begun = await go(w, "student.session_begin", { session_id });
  assert.equal(begun.step.kind, "choose");
  if (begun.step.kind !== "choose") return;
  const offered = begun.step.options.map((option) => setById(content, option.set_id));
  const unused = content.partA.filter((set) => !offered.includes(set));
  await look(w, session_id, "exam, choose", begun, [...closed, ...wording([...unused, ...content.partB, content.c1, content.c2])]);

  let view = await go(w, "student.set_choose", { session_id, set_id: offered[0].id });
  const used: EuQuestionSetRow[] = [];
  while (view.step.kind === "answer") {
    const step = view.step;
    const set = setById(content, step.set.set_id);
    used.push(set);
    const notReached = allSets(content).filter((s) => !used.includes(s) && s !== offered[1]);
    // The Part B set the session did not draw is never shown either.
    await look(w, session_id, `exam ${step.response}`, view, [...closed, ...wording(notReached)]);
    const voice = await go(w, "student.session_voice", { session_id });
    assert.deepEqual(voice, { grant: null, reason: "exam_mode" });
    view = await answer(w, step.response_id, step.response === "A" ? 40 : 70);
  }
  assert.deepEqual(
    used.map((set) => set.part),
    ["A", "B", "C", "C"],
  );
  assert.equal(told.length, 0, "no voice model took part");

  const finished = await go(w, "student.session_finish", { session_id });
  for (const row of await w.store.find("eu_responses", { where: { session_id } })) await go(w, "student.evaluate", { response_id: row.id });
  const unusedNow = allSets(content).filter((s) => !used.includes(s) && s !== offered[1]);
  await look(w, session_id, "exam, finished and evaluated", finished, [...closed, ...wording(unusedNow)]);
  const results = await go(w, "student.results_view", { session_id });
  assert.equal(results.visible, true);
  assert.equal(results.responses.length, 4, "the results were read with every answer evaluated");
});
