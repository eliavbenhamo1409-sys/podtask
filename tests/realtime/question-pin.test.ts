// The forest room's pinned question: where the question starts in a host
// turn, and which question the big text shows as the conversation goes on.
// Run from the repo root:
//   node --experimental-transform-types --import ./tests/integrity/register.mjs --test "tests/realtime/*.test.ts"
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  detectExplicitQuestionNumber,
  findQuestionAnnouncement,
  questionBodyOffset,
} from "../../lib/realtime/host-text-heuristics.ts";
import {
  shouldRepinQuestion,
  visibleQuestionPin,
  type QuestionPin,
} from "../../lib/realtime/question-pin.ts";
import { CaptionPacer } from "../../lib/realtime/caption-pacer.ts";

const body = (text: string, lang: string) => text.slice(questionBodyOffset(text, lang));

test("question body starts after the ordinal announcement (he)", () => {
  assert.equal(
    body("תודה רבה, תשובה מעניינת. אנחנו בשאלה השנייה — איך בחרת את שיטת המחקר?", "he"),
    "איך בחרת את שיטת המחקר?",
  );
  assert.equal(
    body("שלום, אני אריה. אנחנו בשאלה הראשונה: מה הטענה המרכזית בעבודה?", "he"),
    "מה הטענה המרכזית בעבודה?",
  );
  assert.equal(
    body("יפה מאוד. אנחנו בשאלה החמישית והאחרונה — מה היית משנה היום?", "he"),
    "מה היית משנה היום?",
  );
  assert.equal(body("עברנו לשאלה 3. למה בחרת בנושא?", "he"), "למה בחרת בנושא?");
});

test("question body starts after the ordinal announcement (en)", () => {
  assert.equal(
    body("Great, thanks. We're on the second question — how did you pick the sample?", "en"),
    "how did you pick the sample?",
  );
  assert.equal(
    body("We're on the fifth and final question: what would you change?", "en"),
    "what would you change?",
  );
});

test("question body starts after the ordinal announcement (ar, with diacritics)", () => {
  assert.equal(
    body("شكرًا. نحن في السؤالِ الأوَّل، كيف اخترت الموضوع؟", "ar"),
    "كيف اخترت الموضوع؟",
  );
  // "الاول" is found inside "الأُولَى": the rest of the word is not the question.
  assert.equal(body("نحن في السُّؤَال الأُولَى، ما رأيك؟", "ar"), "ما رأيك؟");
  assert.equal(
    body("نحن في السؤال الخامس والأخير، ما الذي ستغيره؟", "ar"),
    "ما الذي ستغيره؟",
  );
});

test("no announcement, or nothing after it: the whole turn", () => {
  assert.equal(questionBodyOffset("אפשר לתת דוגמה קונקרטית?", "he"), 0);
  assert.equal(questionBodyOffset("We're on the second question.", "en"), 0);
  assert.equal(questionBodyOffset("", "he"), 0);
});

test("findQuestionAnnouncement agrees with detectExplicitQuestionNumber", () => {
  const cases: Array<[string, string, number]> = [
    ["אנחנו בשאלה השלישית — ...", "he", 2],
    ["השאלה השניה היא...", "he", 1],
    ["שאלה מספר 4: ...", "he", 3],
    ["We're on the third question — ...", "en", 2],
    ["Question number 2: ...", "en", 1],
    ["نحن في السؤال الثالث، ...", "ar", 2],
    ["سؤال رقم 4", "ar", 3],
    ["Can you give an example?", "en", -1],
    ["تحدث أكثر عن ذلك", "ar", -1],
  ];
  for (const [text, lang, expected] of cases) {
    assert.equal(detectExplicitQuestionNumber(text, lang), expected, text);
    const found = findQuestionAnnouncement(text, lang);
    assert.equal(found?.index ?? -1, expected, text);
    if (found) assert.ok(found.start < found.end && found.end <= text.length, text);
  }
});

test("repin rules: forward, firmer, swap; never back or sideways", () => {
  const pin = (index: number, firm: boolean): QuestionPin => ({
    index,
    captionId: null,
    text: "x",
    start: 0,
    firm,
  });
  assert.equal(shouldRepinQuestion(null, { index: 0, firm: false, forced: false }), true);
  assert.equal(shouldRepinQuestion(pin(1, true), { index: 2, firm: false, forced: false }), true);
  // A follow-up on the same question, or a mention of an earlier one.
  assert.equal(shouldRepinQuestion(pin(1, true), { index: 1, firm: true, forced: false }), false);
  assert.equal(shouldRepinQuestion(pin(1, true), { index: 0, firm: true, forced: false }), false);
  // A fuzzy pin gives way to the real announcement of the same question.
  assert.equal(shouldRepinQuestion(pin(0, false), { index: 0, firm: true, forced: false }), true);
  assert.equal(shouldRepinQuestion(pin(1, true), { index: 1, firm: true, forced: true }), true);
  // The student spoke over the pinned turn: her re-ask of the same question
  // takes over (the pin may hold only part of it); a non-firm turn does not.
  assert.equal(shouldRepinQuestion(pin(1, true), { index: 1, firm: true, forced: false }, true), true);
  assert.equal(shouldRepinQuestion(pin(1, true), { index: 1, firm: false, forced: false }, true), false);
});

test("a pinned turn with nothing revealed yet does not show its full text early", () => {
  const prev: QuestionPin = { index: 0, captionId: "a", text: "x", start: 0, firm: true };
  const next: QuestionPin = { index: 1, captionId: "b", text: "We're on the second question — why?", start: 30, firm: true };
  const captions = [{ id: "a", text: "What is the main claim?" }, { id: "b", text: "" }];
  assert.deepEqual(visibleQuestionPin([prev, next], captions), { index: 0, text: "What is the main claim?" });
});

test("barge-in: the question stays pinned while she answers the interruption", () => {
  const pacer = new CaptionPacer({ charsPerSecond: 15, makeId: (() => {
    let n = 0;
    return () => `t${++n}`;
  })() });
  const pins: QuestionPin[] = [];
  const pinTurn = (text: string, index: number) => {
    const turn = pacer.findTurnByText(text);
    assert.ok(turn, "turn found");
    pins.push({ index, captionId: turn.id, text: turn.text, start: questionBodyOffset(turn.text, "he"), firm: true });
  };
  let now = 0;

  // Question 1 is spoken in full.
  const q1 = "שלום! אנחנו בשאלה הראשונה — מה הטענה המרכזית?";
  pacer.pushDelta(q1, now, "r1");
  pacer.finalize(q1, now, "r1");
  pinTurn(q1, 0);
  pacer.playbackStarted(now, "r1");
  now += 10_000;
  pacer.tick(now);
  pacer.playbackStopped(now, "r1");
  assert.deepEqual(visibleQuestionPin(pins, pacer.snapshot()), { index: 0, text: "מה הטענה המרכזית?" });

  // Question 2: the text arrives at once, the voice is still on the reaction.
  const q2 = "תודה רבה, זו תשובה מעניינת מאוד. אנחנו בשאלה השנייה — איך בחרת את שיטת המחקר שלך?";
  pacer.pushDelta(q2, now, "r2");
  pacer.finalize(q2, now, "r2");
  pinTurn(q2, 1);
  pacer.playbackStarted(now, "r2");
  now += 50;
  pacer.tick(now);
  // Not said yet: the previous question stays.
  assert.equal(visibleQuestionPin(pins, pacer.snapshot())?.index, 0);

  // The student cuts in while she is still on the reaction: the buffer is
  // cleared, the whole turn is revealed, and question 2 is pinned in full.
  now += 300;
  pacer.playbackStopped(now, "r2");
  assert.deepEqual(visibleQuestionPin(pins, pacer.snapshot()), {
    index: 1,
    text: "איך בחרת את שיטת המחקר שלך?",
  });

  // Her reply to the interruption and a nudge are not new questions.
  for (const [id, reply] of [["r3", "בטח, אני מקשיבה."], ["r4", "קחי את הזמן, גם מחשבה ראשונה זה מצוין."]]) {
    pacer.pushDelta(reply, now, id);
    pacer.finalize(reply, now, id);
    pacer.playbackStarted(now, id);
    now += 5000;
    pacer.tick(now);
    pacer.playbackStopped(now, id);
    assert.equal(visibleQuestionPin(pins, pacer.snapshot())?.text, "איך בחרת את שיטת המחקר שלך?");
  }
});

test("before the first question nothing is pinned", () => {
  assert.equal(visibleQuestionPin([], [{ id: "a", text: "שלום, אני אריה" }]), null);
});

test("an unmatched turn falls back to the text it was pinned with", () => {
  const pin: QuestionPin = { index: 2, captionId: null, text: "We're on the third question — why?", start: 29, firm: true };
  assert.deepEqual(visibleQuestionPin([pin], []), { index: 2, text: "why?" });
});

test("findTurnByText returns the newest matching turn", () => {
  const pacer = new CaptionPacer({ charsPerSecond: 15 });
  pacer.finalize("same text", 0, "a");
  pacer.finalize("other", 0, "b");
  const found = pacer.findTurnByText("  same text ");
  assert.equal(found?.text, "same text");
  assert.equal(found?.id, pacer.snapshot()[0].id);
  assert.equal(pacer.findTurnByText("missing"), null);
});
