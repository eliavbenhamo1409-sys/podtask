/**
 * Feedback on an answer (`feedback.ts`), checked by code before a student
 * ever sees it, and written once per evaluation after it.
 *
 * What these tests hold the server to:
 *  - one or two strengths, at most two focuses, one next action that works
 *    on the most important focus;
 *  - nothing about the person (traits, her English, readiness, an accent,
 *    her feelings), and no absolute praise, in English and in Hebrew, while
 *    ordinary phrasings that share letters with them pass;
 *  - praise only where the assessment found grounds, and quotes only of
 *    words she said;
 *  - the writer is never given who she is, and is never asked without her
 *    AI consent;
 *  - feedback is shown only beside the evaluation it was written on: a
 *    teacher's decision takes its place;
 *  - a refused draft, or a writer that fails, leaves the evaluation and the
 *    learning profile as they would be without feedback.
 *
 * Runs on the in-memory store, and again on Postgres (on-postgres.test.ts).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { call, type EuActionName, type EuInput, type EuOutput, type SessionView } from "../../supabase/functions/_shared/english-unit/index.ts";
import { EU_HOOKS, EU_REGISTRY } from "../../supabase/functions/_shared/english-unit/api/actions.ts";
import { draft, scriptedAssessor, scriptedFeedback, scriptedSpeech, splitIntoSegments, synthRecording } from "../../supabase/functions/_shared/english-unit/evaluation/mock-provider.ts";
import { checkFeedback, heardInAnswer, writeFeedback, type FeedbackContext } from "../../supabase/functions/_shared/english-unit/feedback.ts";
import type { EvaluationService, FeedbackProvider } from "../../supabase/functions/_shared/english-unit/services.ts";
import { makeWorld, addContent, PEOPLE, type TestWorld } from "../../supabase/functions/_shared/english-unit/testing/world.ts";

const ANSWER =
  "I think students should have less homework. We are at school until three and then we have more work at home. " +
  "For example, last week I had three tests and I also had to finish a project. " +
  "If we had less homework, I could play basketball with my friends and sleep more. " +
  "So in my opinion less homework will make our daily life better.";

const DRAFT = {
  strengths: [{ skill: "give_reasons", text: "נימקת את דעתך עם סיבה ברורה.", quote: "I could play basketball with my friends and sleep more" }],
  focuses: [
    { skill: "use_varied_words", text: "המילה homework חוזרת הרבה; אפשר לגוון.", quote: null },
    { skill: "develop_ideas", text: "אפשר להוסיף לכל רעיון דוגמה נוספת משלך.", quote: "For example, last week I had three tests" },
  ],
  example: { instead_of: "less homework will make our daily life better", try: "Having less homework would make our daily lives better." },
  next_action: { text: "בתרגול הבא נוסיף דוגמה משלך לכל רעיון.", skill: "develop_ideas" },
};

const CONTEXT: FeedbackContext = {
  part: "B",
  language: "he",
  transcript: splitIntoSegments(ANSWER, 1, 69),
  grades: { topic_development: 84, delivery: 82, vocabulary: 80, language: 66 },
  lowest: (grade) => grade <= 25,
  questionsAnswered: 2,
  lengthCut: false,
};

const withStrength = (text: string, over: Record<string, unknown> = {}) => ({ ...DRAFT, strengths: [{ ...DRAFT.strengths[0], text, ...over }] });

/* ------------------------------ the check ------------------------------ */

test("a draft that keeps the rules is kept, its most important focus first", () => {
  const checked = checkFeedback(structuredClone(DRAFT), CONTEXT);
  assert.ok(checked.ok);
  assert.deepEqual(checked.dropped, []);
  assert.deepEqual(checked.feedback.focuses.map((f) => f.skill), ["develop_ideas", "use_varied_words"], "the focus the next action works on comes first");
  assert.deepEqual(checked.feedback.next_action, DRAFT.next_action);
  assert.deepEqual(checked.feedback.example, DRAFT.example);
  // English feedback for a student who asked for it.
  const english = checkFeedback(
    {
      strengths: [{ skill: "give_reasons", text: "You gave a clear reason for your opinion.", quote: null }],
      focuses: [],
      example: null,
      next_action: { text: "Next time, add an example from your own week.", skill: "develop_ideas" },
    },
    { ...CONTEXT, language: "en" },
  );
  assert.ok(english.ok, "with no focus, the next action may work on any skill of the part");
});

test("nothing about the person, and no absolute praise, in either language; ordinary phrasings that look alike pass", () => {
  const refusedHe = [
    "את מוכשרת מאוד באנגלית.",
    "האנגלית שלך חלשה.",
    "את לא מוכנה לבגרות.",
    "המבטא שלך ברור.",
    "נשמע שהיית לחוצה.",
    "התשובה הייתה מושלמת.",
    "דיברת ללא טעויות.",
  ];
  for (const text of refusedHe) {
    const checked = checkFeedback(withStrength(text), CONTEXT);
    assert.equal(checked.ok, false, text);
    if (!checked.ok) assert.ok(checked.reasons.some((r) => r.startsWith("strength_1:about_the_person") || r.startsWith("strength_1:absolute_praise")), `${text}: ${checked.reasons}`);
  }
  const inEnglish = (text: string) => ({ strengths: [{ skill: "give_reasons", text, quote: null }], focuses: [], example: null, next_action: { text: "Next time, add one example of your own.", skill: "develop_ideas" } });
  const refusedEn = ["Your English is poor.", "You are not ready for the Bagrut.", "You are so talented!", "Your accent is lovely.", "You sounded nervous.", "That was perfect.", "You made no mistakes."];
  for (const text of refusedEn) {
    const checked = checkFeedback(inEnglish(text), { ...CONTEXT, language: "en" });
    assert.equal(checked.ok, false, text);
    if (!checked.ok) assert.ok(checked.reasons.some((r) => r === "strength_1:about_the_person" || r === "strength_1:absolute_praise"), `${text}: ${checked.reasons}`);
  }
  // "מבטאת" is "you express", not "accent"; "את דעתך" is not a trait; "character" in a clip is not hers.
  for (const text of ["את מבטאת את דעתך בבירור.", "הסברת את הרעיון בצורה מסודרת.", "תיארת את מה שקרה, לפי הסדר."]) {
    assert.ok(checkFeedback(withStrength(text), CONTEXT).ok, text);
  }
  assert.ok(checkFeedback(inEnglish("You explained what the main character did, in order."), { ...CONTEXT, language: "en" }).ok);
});

test("praise needs grounds in the assessment, and a quote has to be her own words", () => {
  const drop = (draftIn: unknown, context: FeedbackContext = CONTEXT) => {
    const checked = checkFeedback(draftIn, context);
    return checked.ok ? checked.dropped : checked.reasons;
  };
  assert.deepEqual(drop(withStrength("גיוון יפה במילים.", { skill: "use_varied_words", quote: null }), { ...CONTEXT, grades: { ...CONTEXT.grades, vocabulary: 20 } }), ["no_strength", "strength_1:praise_without_grounds"]);
  assert.deepEqual(drop(withStrength("ענית על שתי השאלות.", { skill: "answer_both_questions", quote: null }), { ...CONTEXT, questionsAnswered: 1 }), ["no_strength", "strength_1:praise_without_grounds"]);
  assert.deepEqual(drop(withStrength("דיברת מספיק זמן.", { skill: "speak_long_enough", quote: null }), { ...CONTEXT, lengthCut: true }), ["no_strength", "strength_1:praise_without_grounds"]);
  assert.deepEqual(drop(withStrength("סיפרת יפה את הסרטון.", { skill: "retell_clip", quote: null })), ["no_strength", "strength_1:skill_not_in_part"]);
  assert.deepEqual(drop(withStrength("נימקת היטב.", { quote: "I love long homework" })), ["no_strength", "strength_1:quote_not_in_answer"]);
  // Case, commas and curly apostrophes are not words.
  assert.equal(heardInAnswer("for example last week, I had THREE tests", ANSWER), true);
  assert.equal(heardInAnswer("week I", ANSWER), true);
  assert.equal(heardInAnswer("eek I ha", ANSWER), false, "whole words only");

  // A second strength that breaks a rule is dropped; the first stands.
  const two = { ...DRAFT, strengths: [DRAFT.strengths[0], { skill: "develop_ideas", text: "Good examples.", quote: null }] };
  assert.deepEqual(drop(two), ["strength_2:not_in_hebrew"]);
  const three = { ...DRAFT, strengths: [DRAFT.strengths[0], DRAFT.strengths[0], DRAFT.strengths[0]] };
  assert.deepEqual(drop(three), ["strength_3:over_limit"]);
  assert.deepEqual(drop({ ...DRAFT, focuses: [...DRAFT.focuses, DRAFT.focuses[0]] }), ["focus_3:over_limit"]);
});

test("a next action that does not stand refuses the whole draft; a bad example is only dropped", () => {
  const reasons = (draftIn: unknown) => {
    const checked = checkFeedback(draftIn, CONTEXT);
    return checked.ok ? null : checked.reasons;
  };
  assert.deepEqual(reasons({ ...DRAFT, next_action: { text: "נתרגל זמנים.", skill: "control_tenses" } }), ["next_action:not_a_focus"]);
  assert.deepEqual(reasons({ ...DRAFT, next_action: { text: "נתרגל.", skill: "not-a-skill" } }), ["next_action:skill_not_in_part"]);
  assert.deepEqual(reasons({ ...DRAFT, next_action: null }), ["next_action:malformed"]);
  for (const junk of [null, "text", [], { strengths: "x", focuses: [] }]) assert.deepEqual(reasons(junk), ["malformed"]);

  const example = (value: unknown) => {
    const checked = checkFeedback({ ...DRAFT, example: value }, CONTEXT);
    assert.ok(checked.ok);
    return [checked.feedback.example, checked.dropped];
  };
  assert.deepEqual(example({ instead_of: null, try: "נסי לומר את זה אחרת." }), [null, ["example:not_english"]]);
  assert.deepEqual(example({ instead_of: "homework is the worst", try: "Homework takes a lot of my time." }), [null, ["example:not_her_words"]]);
  assert.deepEqual(example({ instead_of: null, try: "My week was full of tests." }), [{ instead_of: null, try: "My week was full of tests." }, []]);
});

/* ------------------------------ written after an evaluation ------------------------------ */

function providers(): EvaluationService {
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

async function feedbackWorld(writer: FeedbackProvider, aiConsent = true) {
  const w = await makeWorld({ aiConsent, hooks: EU_HOOKS, services: { evaluation: providers(), feedback: writer } });
  await addContent(w.store);
  return w;
}

function go<N extends EuActionName>(w: TestWorld, user: string | null, name: N, input: EuInput<N>): Promise<EuOutput<N>> {
  return call(EU_REGISTRY, w.as(user), name, input);
}

async function practice(w: TestWorld, user: string, mode: "practice" | "learning" = "practice") {
  const { session_id } = await go(w, user, "student.session_start", { kind: "part", mode, part: "B" });
  const view: SessionView = await go(w, user, "student.session_begin", { session_id });
  assert.equal(view.step.kind, "answer");
  const step = view.step as Extract<SessionView["step"], { kind: "answer" }>;
  const started = await go(w, user, "student.recording_start", { response_id: step.response_id });
  const bytes = synthRecording({ seconds: 70, speech: [[1, 69]] });
  assert.equal(w.services.recordings.fulfil(started.upload.url.split("/").pop() ?? "", bytes), true);
  await go(w, user, "student.recording_commit", { response_id: step.response_id, path: started.upload.path, bytes: bytes.byteLength, duration_ms: 70_000, signal: { peak_dbfs: -10, rms_dbfs: -22, clipping_ratio: 0 } });
  await go(w, user, "student.answer_submit", { response_id: step.response_id, reason: "done" });
  const evaluated = await go(w, user, "student.evaluate", { response_id: step.response_id });
  return { sessionId: session_id, responseId: step.response_id, evaluated };
}

test("after an evaluation: feedback is written once, from findings that never say whose answer it was, and the goal follows it", async () => {
  const writer = scriptedFeedback(DRAFT);
  const w = await feedbackWorld(writer);
  const { sessionId, responseId } = await practice(w, PEOPLE.noa);
  const response = await w.store.get("eu_responses", responseId);
  assert.ok(response?.current_evaluation_id);
  const rows = await w.store.find("eu_feedback", { where: { response_id: responseId } });
  assert.equal(rows.length, 1);
  const [row] = rows;
  assert.deepEqual([row.evaluation_id, row.session_id, row.student_id, row.language], [response.current_evaluation_id, sessionId, PEOPLE.noa, "he"]);
  assert.deepEqual(row.versions, { prompt: "scripted-1", model: "scripted-feedback" });
  assert.deepEqual(row.focuses.map((f) => f.skill), ["develop_ideas", "use_varied_words"]);

  // What the writer was given: the findings, the questions and the language. No one's name, no id.
  assert.equal(writer.inputs.length, 1);
  const given = JSON.stringify(writer.inputs[0]);
  for (const secret of [PEOPLE.noa, responseId, sessionId, response.current_evaluation_id, "Noa", "Levi"]) assert.equal(given.includes(secret), false, secret);
  assert.deepEqual(Object.keys(writer.inputs[0].evaluation).sort(), ["audio", "coverage", "criteria", "score", "transcript"]);

  // Once per evaluation, however often it is asked.
  const session = await w.store.get("eu_sessions", sessionId);
  assert.ok(session);
  assert.equal((await writeFeedback(w.store, w.services, session, response))?.id, row.id);
  assert.equal(writer.inputs.length, 1);

  // The student sees it beside her result; the next practice works on its next action, and so does her goal.
  const results = await go(w, PEOPLE.noa, "student.results_view", { session_id: sessionId });
  assert.deepEqual(results.responses[0].feedback?.next_action, DRAFT.next_action);
  assert.deepEqual([results.next.part, results.next.skill], ["B", "develop_ideas"]);
  assert.equal((await go(w, PEOPLE.noa, "student.home", {})).goal?.skill, "develop_ideas", "the profile was computed after the feedback was written");

  // A teacher's decision takes its place: feedback on the evaluation is not shown beside her score.
  const view = await go(w, PEOPLE.tamar, "teacher.response_view", { response_id: responseId });
  assert.ok(view.evaluation);
  await go(w, PEOPLE.tamar, "teacher.review_decide", { response_id: responseId, evaluation_id: view.evaluation.id, decision: "adjusted", criteria: { topic_development: 70, delivery: 80, vocabulary: 70, language: 60 }, reason: "The ideas were developed less than the draft says." });
  const after = await go(w, PEOPLE.noa, "student.results_view", { session_id: sessionId });
  assert.deepEqual([after.responses[0].feedback, after.responses[0].source, after.responses[0].teacher?.decision], [null, "teacher", "adjusted"]);
  assert.equal(JSON.stringify(after).includes("developed less than the draft"), false, "her teacher's reason is written for the record, not sent to her");
});

test("without her AI consent the writer is never asked; once consent is recorded, it is", async () => {
  const writer = scriptedFeedback(DRAFT);
  const w = await feedbackWorld(writer, false);
  const first = await practice(w, PEOPLE.noa);
  assert.equal(writer.inputs.length, 0);
  assert.equal(await w.store.count("eu_feedback"), 0);
  // Even asked directly, with the services as the hooks get them.
  const session = await w.store.get("eu_sessions", first.sessionId);
  const response = await w.store.get("eu_responses", first.responseId);
  assert.ok(session && response);
  assert.equal(await writeFeedback(w.store, w.services, session, response), null);
  assert.equal(writer.inputs.length, 0);

  await go(w, PEOPLE.tamar, "teacher.consent_record", { class_id: w.classes.tamar.id, student_ids: [PEOPLE.noa], reference: "Forms signed" });
  await practice(w, PEOPLE.noa);
  assert.equal(writer.inputs.length, 1);
  assert.equal(await w.store.count("eu_feedback"), 1);
});

test("consent withdrawn after the evaluation: her words are not sent to the writer, though the score was made with consent", async () => {
  const writer = scriptedFeedback(DRAFT);
  // No hooks: the feedback is asked for by hand, after the withdrawal.
  const w = await makeWorld({ aiConsent: true, services: { evaluation: providers(), feedback: writer } });
  await addContent(w.store);
  const noa = await practice(w, PEOPLE.noa);
  const lior = await practice(w, PEOPLE.lior);
  assert.equal(writer.inputs.length, 0);
  await go(w, PEOPLE.tamar, "teacher.consent_withdraw", { student_id: PEOPLE.noa });

  const rows = async (who: { sessionId: string; responseId: string }) => {
    const session = await w.store.get("eu_sessions", who.sessionId);
    const response = await w.store.get("eu_responses", who.responseId);
    assert.ok(session && response);
    assert.equal(response.status, "evaluated", "a score is in force");
    return { session, response };
  };
  const a = await rows(noa);
  assert.equal(await writeFeedback(w.store, w.services, a.session, a.response), null);
  assert.equal(writer.inputs.length, 0);
  // Lior's consent stands: the same call writes his.
  const b = await rows(lior);
  assert.ok(await writeFeedback(w.store, w.services, b.session, b.response));
  assert.equal(writer.inputs.length, 1);
});

test("a learning session gets no feedback; a refused draft or a failing writer leaves the evaluation and the profile as they were", async () => {
  const writer = scriptedFeedback(withStrength("Your English is poor.", { quote: null }));
  const w = await feedbackWorld(writer);
  await practice(w, PEOPLE.noa, "learning");
  assert.equal(writer.inputs.length, 0, "learning is never assessed, so nothing is written about it");

  const refused = await practice(w, PEOPLE.noa);
  assert.equal(writer.inputs.length, 1, "the writer was asked");
  assert.deepEqual(refused.evaluated, { status: "evaluated" });
  assert.equal(await w.store.count("eu_feedback"), 0, "and its draft was refused");
  assert.equal((await w.store.find("eu_skill_evidence", { where: { response_id: refused.responseId } })).length, 2, "the profile still follows the evaluation");

  const failing: FeedbackProvider = {
    name: "failing",
    version: "1",
    write: async () => {
      throw new Error("model unavailable");
    },
  };
  const v = await feedbackWorld(failing);
  const run = await practice(v, PEOPLE.noa);
  assert.deepEqual(run.evaluated, { status: "evaluated" });
  assert.equal((await v.store.get("eu_responses", run.responseId))?.status, "evaluated");
  assert.equal((await v.store.find("eu_skill_evidence", { where: { response_id: run.responseId } })).length, 2);
  assert.equal((await go(v, PEOPLE.noa, "student.results_view", { session_id: run.sessionId })).responses[0].feedback, null);
});
