import { test } from "node:test";
import assert from "node:assert/strict";
import { questionSetUsable } from "../../supabase/functions/_shared/english-unit/content-rules.ts";
import { activeRubric } from "../../supabase/functions/_shared/english-unit/rubric-registry.ts";
import { type EuQuestionSetRow } from "../../supabase/functions/_shared/english-unit/tables.ts";
import { UNIT_LEVELS } from "../../supabase/functions/_shared/english-unit/types.ts";
import { PART_A_GUIDANCE, PART_A_SETS, PART_A_SETS_BY_OFFICIAL_TOPIC } from "../../supabase/functions/_shared/english-unit/content/part-a.ts";
import {
  PART_B_GUIDANCE,
  PART_B_INTRO,
  PART_B_OPENERS,
  PART_B_SETS,
  PART_B_SETS_BY_OFFICIAL_TOPIC,
} from "../../supabase/functions/_shared/english-unit/content/part-b.ts";
import {
  BANK_COVERAGE,
  BANK_SKILLS,
  BUILTIN_CONTENT_DATE,
  LEVEL_PROFILE,
  OFFICIAL_PART_A_TOPICS,
  OFFICIAL_PART_B_TOPICS,
  PART_A_DOMAINS,
  PART_B_DOMAINS,
  PART_B_TOPICS_NOT_IN_GENERIC_BANK,
  SENSITIVE_TOPIC_GUIDANCE,
  builtinSetId,
  defineBuiltinSets,
  getDomain,
  idea,
  nonSensitiveAlternatives,
  setsFor,
  type SetDraft,
} from "../../supabase/functions/_shared/english-unit/content/taxonomy.ts";
import { isPrompt, validateBank, validateQuestionSet } from "../../supabase/functions/_shared/english-unit/content/validate-sets.ts";
import { draftKeywords, keywordProblems, KEYWORD_LIMITS } from "../../supabase/functions/_shared/english-unit/content/keywords.ts";

const BANK: EuQuestionSetRow[] = [...PART_A_SETS, ...PART_B_SETS];

/**
 * The order of the built-in sets. Ids are positional, so this list is what
 * keeps them fixed: a set that is moved or removed fails here. A new set is
 * added at the end of its file and at the end of its list.
 */
const PART_A_ORDER = [
  "a.school.homework-load",
  "a.school.favorite-subject",
  "a.school.learning-outside-class",
  "a.school.tests-and-grades",
  "a.friends.making-friends",
  "a.friends.a-day-with-friends",
  "a.friends.what-makes-a-friend",
  "a.friends.disagreements",
  "a.friends.respect",
  "a.friends.respect-at-school",
  "a.family.helping-at-home",
  "a.family.food-and-cooking",
  "a.family.special-days",
  "a.family.time-with-family",
  "a.family.food-choices",
  "a.family.a-celebration",
  "a.free-time.weekends",
  "a.free-time.something-for-fun",
  "a.free-time.learning-a-new-skill",
  "a.free-time.games",
  "a.free-time.games-and-learning",
  "a.technology.your-phone",
  "a.technology.apps-and-websites",
  "a.technology.social-media",
  "a.technology.technology-and-studying",
  "a.technology.advertising",
  "a.community.helping-others",
  "a.community.a-meeting-place",
  "a.community.improving-your-area",
  "a.community.groups-and-clubs",
  "a.future.a-future-goal",
  "a.future.a-job-i-would-like",
  "a.future.choosing-a-career",
  "a.future.teenagers-and-work",
  "a.health.sport-in-your-week",
  "a.health.playing-or-watching",
  "a.health.team-or-individual",
  "a.health.healthy-habits",
  "a.places.a-place-to-visit",
  "a.places.a-trip-i-remember",
  "a.places.city-or-small-town",
  "a.places.getting-around",
  "a.culture.music",
  "a.culture.something-to-watch-or-read",
  "a.culture.famous-people",
  "a.culture.languages",
  "a.culture.books-and-movies",
  "a.culture.learning-languages",
  "a.culture.a-famous-person",
  "a.environment.time-in-nature",
  "a.environment.pets",
  "a.environment.everyday-choices",
  "a.environment.less-waste",
  "a.environment.animals-and-people",
  "a.growth.your-strengths",
  "a.growth.daily-routine",
  "a.growth.role-models",
  "a.growth.hard-at-first",
  "a.growth.a-special-object",
  "a.growth.things-we-own",
  "a.growth.someone-i-learn-from",
];

const PART_B_ORDER = [
  "b.choice.personal-connection",
  "b.choice.choose-again",
  "b.process.finding-information",
  "b.process.writing-it-up",
  "b.findings.most-important",
  "b.findings.surprise",
  "b.challenges.hardest-part",
  "b.challenges.alone-or-together",
  "b.learning.skills",
  "b.learning.before-and-after",
  "b.reflection.proud-of",
  "b.reflection.influence",
  "b.next.useful-later",
  "b.next.one-more-month",
];

const SENSITIVE_KEYS = ["a.friends.disagreements", "a.family.time-with-family", "a.health.healthy-habits", "a.growth.hard-at-first"];

function byKey(key: string): EuQuestionSetRow {
  const row = BANK.find((r) => r.key === key);
  assert.ok(row, `no set ${key}`);
  return row;
}

function only(level: 4 | 5): EuQuestionSetRow[] {
  return PART_A_SETS.filter((s) => s.levels.length === 1 && s.levels[0] === level);
}

/* ------------------------------ the bank ------------------------------ */

test("every built-in Part A and Part B set has a valid form", () => {
  for (const set of BANK) assert.deepEqual(validateQuestionSet(set), [], set.key);
});

test("the bank validates as a whole: ids, keys, questions, coverage and alternatives", () => {
  assert.deepEqual(validateBank(BANK), []);
  assert.deepEqual(validateBank(PART_A_SETS), []);
  assert.deepEqual(validateBank(PART_B_SETS), []);
});

test("the bank is large enough and split between the levels", () => {
  assert.ok(PART_A_SETS.length >= 36, `Part A has ${PART_A_SETS.length} sets`);
  assert.ok(PART_B_SETS.length >= 12, `Part B has ${PART_B_SETS.length} sets`);
  const both = PART_A_SETS.filter((s) => s.levels.length === 2);
  const groups = [both.length, only(4).length, only(5).length];
  assert.equal(groups[0] + groups[1] + groups[2], PART_A_SETS.length);
  for (const size of groups) {
    assert.ok(size >= 12, `a level group has only ${size} sets`);
    const share = size / PART_A_SETS.length;
    assert.ok(share >= 0.25 && share <= 0.45, `a level group is ${Math.round(share * 100)}% of Part A, not about a third`);
  }
  // The exam asks the same Part B prompts at both levels (S4), and so does the bank.
  for (const set of PART_B_SETS) assert.deepEqual(set.levels, [4, 5], set.key);
  for (const level of UNIT_LEVELS) {
    assert.ok(setsFor(BANK, { part: "A", level }).length >= 24);
    assert.ok(setsFor(BANK, { part: "B", level }).length >= 12);
  }
});

test("ids are fixed uuids that follow file order", () => {
  assert.deepEqual(
    PART_A_SETS.map((s) => s.key),
    PART_A_ORDER,
  );
  assert.deepEqual(
    PART_B_SETS.map((s) => s.key),
    PART_B_ORDER,
  );
  PART_A_SETS.forEach((set, index) => assert.equal(set.id, builtinSetId("A", index + 1)));
  PART_B_SETS.forEach((set, index) => assert.equal(set.id, builtinSetId("B", index + 1)));
  assert.equal(byKey("a.school.homework-load").id, "e0a00000-0000-4000-a000-000000000001");
  assert.equal(byKey("a.environment.less-waste").id, "e0a00000-0000-4000-a000-000000000035");
  assert.equal(byKey("a.growth.hard-at-first").id, "e0a00000-0000-4000-a000-00000000003a");
  assert.equal(byKey("a.growth.someone-i-learn-from").id, "e0a00000-0000-4000-a000-00000000003d");
  assert.equal(byKey("b.choice.personal-connection").id, "e0b00000-0000-4000-a000-000000000001");
  assert.equal(byKey("b.next.one-more-month").id, "e0b00000-0000-4000-a000-00000000000e");
  assert.throws(() => builtinSetId("A", 0));
  assert.equal(new Set(BANK.map((s) => s.id)).size, BANK.length);
  assert.equal(new Set(BANK.map((s) => s.key)).size, BANK.length);
});

test("every row carries the fixed fields of built-in practice content", () => {
  for (const set of BANK) {
    assert.equal(set.set_no, null, set.key);
    assert.equal(set.video_id, null, set.key);
    assert.equal(set.bank, "practice", set.key);
    assert.equal(set.origin, "builtin", set.key);
    assert.equal(set.publication_status, "published", set.key);
    assert.equal(set.content_version, 1, set.key);
    assert.equal(set.created_by, null, set.key);
    assert.equal(set.created_at, BUILTIN_CONTENT_DATE, set.key);
    assert.equal(set.updated_at, BUILTIN_CONTENT_DATE, set.key);
    assert.equal(set.topic, set.key.split(".")[1], set.key);
    assert.ok(getDomain(set.part as "A" | "B", set.topic), `${set.key}: topic is not a domain of its part`);
  }
});

test("nothing an AI drafted is approved, and every set is usable in learning and practice", () => {
  for (const set of BANK) {
    assert.equal(set.review_status, "ai_draft", set.key);
    assert.equal(set.reviewed_by, null, set.key);
    assert.equal(set.reviewed_at, null, set.key);
    assert.equal(questionSetUsable(set, "learning"), true, set.key);
    assert.equal(questionSetUsable(set, "practice"), true, set.key);
  }
  // A person's approval always names the person.
  assert.ok(validateQuestionSet({ ...BANK[0], review_status: "approved" }).includes("approved_without_reviewer"));
  assert.deepEqual(validateQuestionSet({ ...BANK[0], review_status: "approved", reviewed_by: "7b1f6f0e-0000-4000-a000-000000000001", reviewed_at: "2027-01-10T08:00:00.000Z" }), []);
});

/* ------------------------- domains and coverage ------------------------- */

test("Part A covers at least ten life domains, each with a real choice at each level", () => {
  const used = new Set(PART_A_SETS.map((s) => s.topic));
  assert.ok(used.size >= 10, `only ${used.size} domains have sets`);
  assert.equal(used.size, PART_A_DOMAINS.length, "a domain has no sets");
  const required = BANK_COVERAGE.A.nonSensitiveSetsPerTopicAndLevel;
  assert.equal(required, 2);
  for (const domain of PART_A_DOMAINS) {
    for (const level of UNIT_LEVELS) {
      const choice = setsFor(BANK, { part: "A", level, topic: domain.id, includeSensitive: false });
      assert.ok(choice.length >= required, `${domain.id} at ${level} points offers ${choice.length} non-sensitive sets`);
    }
  }
});

test("Part B covers every side of a project at both levels", () => {
  for (const domain of PART_B_DOMAINS) {
    for (const level of UNIT_LEVELS) {
      assert.ok(setsFor(BANK, { part: "B", level, topic: domain.id, includeSensitive: false }).length >= 1, `${domain.id} at ${level}`);
    }
  }
  assert.equal(PART_B_SETS.filter((s) => s.sensitive).length, 0);
});

test("the domains account for the official possible topics, and name nothing else", () => {
  const officialA = new Set<string>(OFFICIAL_PART_A_TOPICS);
  const mappedA = PART_A_DOMAINS.flatMap((d) => d.officialTopics);
  for (const topic of mappedA) assert.ok(officialA.has(topic), `"${topic}" is not a Part A topic of the Table of Specifications`);
  assert.equal(new Set(mappedA).size, mappedA.length, "an official topic is claimed by two domains");
  assert.deepEqual([...mappedA].sort(), [...officialA].sort());

  const officialB = new Set<string>(OFFICIAL_PART_B_TOPICS);
  const mappedB = PART_B_DOMAINS.flatMap((d) => d.officialTopics);
  for (const topic of mappedB) assert.ok(officialB.has(topic), `"${topic}" is not a Part B topic of the Table of Specifications`);
  assert.equal(new Set(mappedB).size, mappedB.length);
  for (const topic of PART_B_TOPICS_NOT_IN_GENERIC_BANK) assert.ok(officialB.has(topic));
  assert.deepEqual([...mappedB, ...PART_B_TOPICS_NOT_IN_GENERIC_BANK].sort(), [...officialB].sort());

  const ids = [...PART_A_DOMAINS, ...PART_B_DOMAINS].map((d) => d.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const domain of [...PART_A_DOMAINS, ...PART_B_DOMAINS]) {
    assert.ok(domain.name.en.trim() && domain.name.he.trim() && domain.description.trim(), domain.id);
  }
});

test("every official possible topic of Part A has a set at each level", () => {
  assert.deepEqual(Object.keys(PART_A_SETS_BY_OFFICIAL_TOPIC).sort(), [...OFFICIAL_PART_A_TOPICS].sort());
  for (const topic of OFFICIAL_PART_A_TOPICS) {
    const keys = PART_A_SETS_BY_OFFICIAL_TOPIC[topic];
    assert.equal(new Set(keys).size, keys.length, `"${topic}" lists a set twice`);
    const sets = keys.map((key) => {
      const set = PART_A_SETS.find((s) => s.key === key);
      assert.ok(set, `"${topic}" names a set that does not exist: ${key}`);
      return set;
    });
    for (const level of UNIT_LEVELS) {
      assert.ok(sets.some((s) => s.levels.includes(level)), `no set for "${topic}" at ${level} points`);
    }
  }
  // The few sets about subjects the official list does not name. A new one is added here on purpose.
  const listed = new Set(Object.values(PART_A_SETS_BY_OFFICIAL_TOPIC).flat());
  assert.deepEqual(
    PART_A_SETS.map((s) => s.key).filter((key) => !listed.has(key)),
    ["a.family.helping-at-home", "a.family.time-with-family", "a.environment.time-in-nature"],
  );
});

test("every official possible topic of Part B is asked, except the two about a literary text", () => {
  assert.deepEqual(Object.keys(PART_B_SETS_BY_OFFICIAL_TOPIC).sort(), [...OFFICIAL_PART_B_TOPICS].sort());
  const keys = new Set(PART_B_SETS.map((s) => s.key));
  for (const topic of OFFICIAL_PART_B_TOPICS) {
    const sets = PART_B_SETS_BY_OFFICIAL_TOPIC[topic];
    const leftOut = PART_B_TOPICS_NOT_IN_GENERIC_BANK.includes(topic);
    assert.equal(sets.length > 0, !leftOut, `"${topic}"`);
    assert.equal(new Set(sets).size, sets.length, `"${topic}" lists a set twice`);
    for (const key of sets) assert.ok(keys.has(key), `"${topic}" names a set that does not exist: ${key}`);
  }
  // The first prompt of every set asks for the reason for the choice or for what the student wanted to learn.
  const byFirstPrompt = new Set([...PART_B_SETS_BY_OFFICIAL_TOPIC["Topic and reason for choice"], ...PART_B_SETS_BY_OFFICIAL_TOPIC["What they wanted to learn"]]);
  for (const set of PART_B_SETS) assert.ok(byFirstPrompt.has(set.key), set.key);
  for (const key of PART_B_SETS_BY_OFFICIAL_TOPIC["What they wanted to learn"]) {
    assert.match(byKey(key).questions[0], /wanted to find out|hope to learn/, key);
  }
  // The second prompt of every set belongs to at least one of the other topics.
  const bySecondPrompt = new Set(
    OFFICIAL_PART_B_TOPICS.filter((topic) => topic !== "What they wanted to learn").flatMap((topic) =>
      topic === "Topic and reason for choice" ? ["b.choice.personal-connection"] : PART_B_SETS_BY_OFFICIAL_TOPIC[topic],
    ),
  );
  for (const set of PART_B_SETS) assert.ok(bySecondPrompt.has(set.key), set.key);
});

test("a sensitive set is never the only option of its domain and level", () => {
  assert.deepEqual(BANK.filter((s) => s.sensitive).map((s) => s.key), SENSITIVE_KEYS);
  for (const key of SENSITIVE_KEYS) {
    const set = byKey(key);
    assert.ok(set.answer_key?.guidance.includes(SENSITIVE_TOPIC_GUIDANCE), `${key}: the evaluator is not told the topic is personal`);
    for (const level of set.levels) {
      const alternatives = nonSensitiveAlternatives(BANK, set, level);
      const sameDomain = alternatives.filter((a) => a.topic === set.topic);
      assert.ok(sameDomain.length >= 2, `${key} at ${level} points has ${sameDomain.length} alternatives in its domain`);
      // The same domain comes first, then the rest of the part.
      assert.deepEqual(alternatives.slice(0, sameDomain.length), sameDomain);
      for (const alternative of alternatives) {
        assert.equal(alternative.sensitive, false);
        assert.equal(alternative.part, set.part);
        assert.ok(alternative.levels.includes(level));
        assert.notEqual(alternative.id, set.id);
      }
    }
  }
  for (const set of BANK.filter((s) => !s.sensitive)) assert.ok(!set.answer_key?.guidance.includes(SENSITIVE_TOPIC_GUIDANCE), set.key);
});

/* --------------------------- what a set holds --------------------------- */

test("every set has an answer key made of open ideas", () => {
  for (const set of BANK) {
    const key = set.answer_key;
    assert.ok(key, set.key);
    assert.equal(key.questions.length, 2, set.key);
    const common = set.part === "A" ? PART_A_GUIDANCE : PART_B_GUIDANCE;
    assert.deepEqual(key.guidance.slice(0, common.length), [...common], set.key);
    const ids = key.questions.flatMap((q) => q.expected.map((e) => e.id));
    assert.equal(new Set(ids).size, ids.length, `${set.key}: element ids repeat`);
    key.questions.forEach((question, index) => {
      assert.ok(question.expected.length >= 2, `${set.key}: question ${index + 1} names fewer than two ideas`);
      assert.ok(question.notes.trim().length > 0, `${set.key}: question ${index + 1} has no note`);
      for (const element of question.expected) {
        assert.ok(element.id.startsWith(`q${index + 1}.`), `${set.key}: ${element.id}`);
        // A personal answer has no right content, and there is always more than one way to meet an idea.
        assert.equal(element.open, true, `${set.key}: ${element.id}`);
        assert.ok(element.alternatives.length >= 1, `${set.key}: ${element.id} has no alternative`);
        assert.equal(element.video_time, undefined, `${set.key}: ${element.id}`);
      }
    });
  }
});

test("every set has a support that helps without repeating the question or handing over an answer", () => {
  const letters = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  for (const set of BANK) {
    const support = set.support;
    assert.ok(support, set.key);
    assert.equal(support.simpler.length, 2, set.key);
    support.simpler.forEach((text, index) => {
      assert.ok(isPrompt(text), `${set.key}: simpler ${index + 1} is not a question`);
      assert.notEqual(letters(text), letters(set.questions[index]), `${set.key}: simpler ${index + 1} repeats the question`);
    });
    // A simpler version is a rewrite, not the question with one word changed.
    set.questions.forEach((question, index) => {
      const asked = new Set(letters(question.replace(/^In addition, /, "")).split(" "));
      const simpler = new Set(letters(support.simpler[index]).split(" "));
      const shared = [...asked].filter((word) => simpler.has(word)).length;
      const overlap = shared / (asked.size + simpler.size - shared);
      assert.ok(overlap < 0.8, `${set.key}: simpler ${index + 1} is the question again (${overlap.toFixed(2)} of the words are shared)`);
    });
    assert.ok(support.ideas.length >= 3, `${set.key}: fewer than three ideas`);
    assert.ok(support.language.length >= 6, `${set.key}: fewer than six language items`);
    for (const idea of support.ideas) assert.ok(!/^(i|my|we|our)\b/i.test(idea), `${set.key}: "${idea}" reads like an answer`);
    assert.ok(support.language.some((item) => item.includes("…")), `${set.key}: no sentence opener`);
  }
});

test("skills: all eight are used, Part C tags never, and each level's sets lean on its emphasis", () => {
  for (const skill of BANK_SKILLS) {
    const count = PART_A_SETS.filter((s) => s.skills.includes(skill)).length;
    assert.ok(count >= 4, `${skill} is asked in only ${count} Part A sets`);
  }
  for (const set of BANK) {
    for (const skill of set.skills) assert.ok((BANK_SKILLS as readonly string[]).includes(skill), `${set.key}: ${skill}`);
    assert.ok(set.skills.length >= 2 && set.skills.length <= 5, set.key);
  }
  // 4 points: concrete tasks. 5 points: something to weigh, compare, justify or look back on.
  for (const set of only(4)) {
    assert.ok(set.skills.some((s) => s === "description" || s === "explanation" || s === "examples"), set.key);
  }
  for (const set of only(5)) {
    assert.ok(set.skills.some((s) => (LEVEL_PROFILE[5].emphasis as readonly string[]).includes(s)), set.key);
  }
  for (const level of UNIT_LEVELS) assert.equal(LEVEL_PROFILE[level].cefr, activeRubric(level).cefr);
});

test("the examples tag and the wording of the questions agree", () => {
  // "for example" inside a question is a hint to the student. The tag records a request for an example.
  const asksForExamples = (question: string) => /\bexamples?\b/i.test(question.replace(/\bfor example\b/gi, ""));
  for (const set of BANK) {
    assert.equal(set.skills.includes("examples"), set.questions.some(asksForExamples), set.key);
  }
  assert.equal(asksForExamples("Describe a trip, for example a school trip."), false);
  assert.equal(asksForExamples("Which skills did you improve, for example writing? Give examples."), true);
});

test("Part A sets follow the form of the exam: a topic line, then two questions", () => {
  const intros = new Set<string>();
  for (const set of PART_A_SETS) {
    assert.match(set.intro, /^Today I'd like you to talk about .+\.$/, set.key);
    assert.ok(!intros.has(set.intro), `${set.key}: the topic line repeats`);
    intros.add(set.intro);
    assert.equal(set.questions.length, 2, set.key);
    for (const question of set.questions) {
      assert.ok(isPrompt(question), `${set.key}: "${question}"`);
      assert.ok(question.length <= 160, `${set.key}: a question of ${question.length} characters`);
    }
  }
});

test("Part B sets follow the form of the exam: the project in brief, then one side of the work", () => {
  const openers = Object.values(PART_B_OPENERS).map((o) => o.question);
  assert.equal(new Set(openers).size, 3);
  const second = new Set<string>();
  for (const set of PART_B_SETS) {
    assert.equal(set.intro, PART_B_INTRO, set.key);
    assert.ok(openers.includes(set.questions[0]), `${set.key}: the first prompt is not one of the openers`);
    assert.match(set.questions[0], /\bproject\b/, set.key);
    assert.match(set.questions[1], /^In addition, /, set.key);
    assert.match(set.questions[1], /\bproject\b/, set.key);
    assert.ok(!second.has(set.questions[1]), `${set.key}: the second prompt repeats`);
    second.add(set.questions[1]);
    assert.ok(set.skills.includes("description"), set.key);
  }
  // The first prompt repeats between sets, as it does in the exam, and the bank check allows exactly that.
  assert.ok(PART_B_SETS.filter((s) => s.questions[0] === openers[0]).length >= 2);
  for (const opener of openers) assert.ok(PART_B_SETS.some((s) => s.questions[0] === opener));
});

/* ------------------------------ the checks ------------------------------ */

test("the set check catches a malformed set", () => {
  const good = byKey("a.school.homework-load");
  const check = (over: Partial<EuQuestionSetRow>) => validateQuestionSet({ ...good, ...over });
  const has = (problems: string[], code: string) => assert.ok(problems.includes(code), `expected ${code} in ${JSON.stringify(problems)}`);

  has(check({ questions: ["Only one question?"] as unknown as [string, string] }), "a_set_has_exactly_two_questions");
  has(check({ questions: ["Homework.", good.questions[1]] }), "question_1_is_not_a_question");
  has(check({ questions: [good.questions[0], `  ${good.questions[0].toUpperCase()} `] }), "questions_are_duplicates");
  has(check({ intro: "  " }), "intro_missing");
  has(check({ video_id: "e0f00000-0000-4000-a000-000000000001" }), "video_only_for_part_c");
  has(check({ set_no: 1 }), "set_no_only_for_part_c");
  has(check({ skills: ["comprehension"] }), "skill_not_for_part:comprehension");
  has(check({ skills: [] }), "skills_empty");
  has(check({ levels: [3 as unknown as 4] }), "unknown_level:3");
  has(check({ levels: [] }), "levels_empty");
  has(check({ topic: "astrology", key: "a.astrology.the-stars" }), "unknown_topic:astrology");
  has(check({ key: "b.school.homework-load" }), "key_part_mismatch");
  has(check({ key: "a.friends.homework-load" }), "key_topic_mismatch");
  has(check({ id: "not-an-id" }), "id_not_a_uuid");
  has(check({ content_version: 0 }), "bad_content_version");

  const support = good.support!;
  has(check({ support: { ...support, simpler: [good.questions[0], support.simpler[1]] } }), "support_repeats_question_1");
  has(check({ support: { ...support, ideas: ["I think homework is good because it helps me remember"] } }), "support_idea_reads_like_an_answer");
  has(check({ support: { ...support, language: [] } }), "support_language_empty");

  const key = good.answer_key!;
  const closed = { ...key, questions: [{ ...key.questions[0], expected: [{ ...key.questions[0].expected[0], open: false }] }, key.questions[1]] };
  has(check({ answer_key: closed }), "personal_element_must_be_open:q1.position");
  const repeated = { ...key, questions: [key.questions[0], { ...key.questions[1], expected: [key.questions[0].expected[0]] }] };
  has(check({ answer_key: repeated }), "duplicate_element_id:q1.position");
  has(check({ answer_key: { ...key, questions: [key.questions[0]] } }), "answer_key_needs_one_entry_per_question");
});

test("the set check refuses questions that ask for a sensitive detail or open an excluded topic", () => {
  const good = byKey("a.family.helping-at-home");
  const check = (first: string) => validateQuestionSet({ ...good, questions: [first, good.questions[1]], keywords: null });
  const has = (problems: string[], code: string) => assert.ok(problems.includes(code), `expected ${code} in ${JSON.stringify(problems)}`);

  has(check("How much money do your parents earn? Explain."), "asks_for_sensitive_disclosure:money");
  has(check("Tell me about your parents' divorce."), "asks_for_sensitive_disclosure:family_circumstances");
  has(check("What is your religion, and how important is it to you? Explain."), "asks_for_sensitive_disclosure:religion");
  has(check("Have you ever been bullied at school? Explain."), "asks_for_sensitive_disclosure:personal_difficulty");
  has(check("Do you have a girlfriend or a boyfriend? Explain."), "asks_for_sensitive_disclosure:relationships");
  has(check("What do you think about your weight? Explain."), "asks_for_sensitive_disclosure:health");
  has(check("Which political party should young people support? Explain."), "excluded_topic:politics");
  has(check("Should everyone serve in the army? Explain."), "excluded_topic:military_and_security");
  has(check("Is one religion better than another? Explain."), "excluded_topic:religion");
  // Ordinary words that only look like the patterns are left alone.
  assert.deepEqual(check("Is it good to spend a warm evening at home? Explain."), []);
});

test("the set check works for Part C rows", () => {
  const partC: EuQuestionSetRow = {
    ...byKey("a.school.homework-load"),
    id: "e0c00000-0000-4000-a000-000000000001",
    key: "c.sample-clip.set-1",
    part: "C",
    set_no: 1,
    video_id: "e0f00000-0000-4000-a000-000000000001",
    topic: "sample-clip",
    skills: ["comprehension", "examples"],
    intro: "Here is the first set of questions about the clip.",
    questions: ["What problem does the speaker describe at the start of the clip? Explain.", "Name two things the team does to solve it."],
    keywords: [["problem", "start"], ["two things", "solve"]],
    answer_key: {
      questions: [
        { expected: [{ id: "q1.problem", element: "States the problem the speaker opens with", alternatives: [], open: false, video_time: { from: 0, to: 35 } }], notes: "" },
        { expected: [{ id: "q2.actions", element: "Names two of the actions shown", alternatives: ["Describes them in other words"], open: false, video_time: { from: 40, to: 120 } }], notes: "" },
      ],
      guidance: ["Answers must rest on the clip."],
    },
    support: null,
  };
  assert.deepEqual(validateQuestionSet(partC), []);
  assert.deepEqual(validateBank([partC]), [], "a list with no Part A or Part B set is not checked for their coverage");

  const has = (over: Partial<EuQuestionSetRow>, code: string) => {
    const problems = validateQuestionSet({ ...partC, ...over });
    assert.ok(problems.includes(code), `expected ${code} in ${JSON.stringify(problems)}`);
  };
  has({ set_no: null }, "part_c_needs_set_no");
  has({ video_id: null }, "part_c_needs_video");
  has({ answer_key: null }, "answer_key_missing");
  has({ key: "a.sample-clip.set-1" }, "key_part_mismatch");
  const key = partC.answer_key!;
  const badTime = { ...key, questions: [{ ...key.questions[0], expected: [{ ...key.questions[0].expected[0], video_time: { from: 50, to: 20 } }] }, key.questions[1]] };
  has({ answer_key: badTime }, "bad_video_time:q1.problem");

  // Two sets of one clip may not share a question; two clips may.
  const second = { ...partC, id: "e0c00000-0000-4000-a000-000000000002", key: "c.sample-clip.set-2", set_no: 2 as const };
  assert.ok(validateBank([partC, second]).includes("duplicate_question:c.sample-clip.set-1|c.sample-clip.set-2"));
  const otherClip = { ...second, key: "c.other-clip.set-1", video_id: "e0f00000-0000-4000-a000-000000000002", topic: "other-clip" };
  assert.deepEqual(validateBank([partC, otherClip]), []);
});

test("the bank check catches repeats, thin coverage and a sensitive set with nothing in its place", () => {
  const first = PART_A_SETS[0];
  const twice = validateBank([first, first], { coverage: false });
  assert.ok(twice.includes(`duplicate_id:${first.id}`));
  assert.ok(twice.includes(`duplicate_key:${first.key}@1`));

  const copied = { ...PART_A_SETS[1], questions: [first.questions[0], PART_A_SETS[1].questions[1]] as [string, string] };
  assert.ok(validateBank([first, copied], { coverage: false }).includes(`duplicate_question:${first.key}|${copied.key}`));

  // A set's own problems are reported under its key.
  assert.ok(validateBank([{ ...first, intro: "" }], { coverage: false }).includes(`${first.key}: intro_missing`));

  const without = (key: string) => BANK.filter((s) => s.key !== key);
  assert.ok(validateBank(without("a.school.favorite-subject")).includes("thin_coverage:A:school:4:1/2"));
  const noWatching = validateBank(without("a.health.playing-or-watching"));
  assert.ok(noWatching.includes("thin_coverage:A:health:4:1/2"));
  assert.ok(noWatching.includes("sensitive_without_alternative:a.health.healthy-habits:4"));
  assert.ok(validateBank(without("b.next.useful-later")).length === 0, "one set per side of the project is enough in Part B");
  assert.ok(validateBank(BANK.filter((s) => s.topic !== "next")).includes("thin_coverage:B:next:4:0/1"));

  // Only what practice can offer counts: a draft or a rejected set does not fill a domain.
  const drafted = BANK.map((s) => (s.key === "a.school.favorite-subject" ? { ...s, publication_status: "draft" as const } : s));
  assert.ok(validateBank(drafted).includes("thin_coverage:A:school:4:1/2"));
  const rejected = BANK.map((s) => (s.key === "a.school.favorite-subject" ? { ...s, review_status: "rejected" as const } : s));
  assert.ok(validateBank(rejected).includes("thin_coverage:A:school:4:1/2"));
});

test("after release a reworded set is a new version at the end, and the old one is retired", () => {
  const draft = (over: Partial<SetDraft> = {}): SetDraft => ({
    key: "a.school.sample",
    levels: [4, 5],
    skills: ["description", "explanation"],
    intro: "Today I'd like you to talk about your classroom.",
    questions: ["Describe the room where you study at school.", "What would you change in it? Explain."],
    expected: [
      [idea("q1.room", "Describes the room", "Describes another place at school where they study")],
      [idea("q2.change", "Names a change and explains it", "Says nothing should change and explains why")],
    ],
    notes: ["Any description is valid.", "Any change is valid, and so is none."],
    support: { simpler: ["Tell me about your classroom.", "What do you want to change there? Why?"], ideas: ["the seats, the walls, the light"], language: ["In my classroom there is…"] },
    ...over,
  });
  const reworded = draft({ version: 2, added: "2027-03-01T00:00:00.000Z", questions: ["Describe the classroom you spend the most time in.", "What would you change in it? Explain."] });
  const rows = defineBuiltinSets("A", PART_A_GUIDANCE, [draft({ retired: true }), reworded]);
  assert.deepEqual(
    rows.map((row) => [row.id, row.key, row.content_version, row.publication_status, row.created_at]),
    [
      [builtinSetId("A", 1), "a.school.sample", 1, "disabled", BUILTIN_CONTENT_DATE],
      [builtinSetId("A", 2), "a.school.sample", 2, "published", "2027-03-01T00:00:00.000Z"],
    ],
  );
  for (const row of rows) assert.equal(row.review_status, "ai_draft", "a new wording starts unreviewed");
  assert.equal(questionSetUsable(rows[0], "practice"), false);
  assert.equal(questionSetUsable(rows[1], "practice"), true);
  // The question the two versions share is not a repeat: it is the same set.
  assert.deepEqual(validateBank(rows, { coverage: false }), []);
  // Forgetting to retire the old wording offers the set twice.
  const both = defineBuiltinSets("A", PART_A_GUIDANCE, [draft(), reworded]);
  assert.deepEqual(validateBank(both, { coverage: false }), ["two_published_versions:a.school.sample"]);
  // The same version twice is a different mistake.
  assert.ok(validateBank(defineBuiltinSets("A", PART_A_GUIDANCE, [draft(), draft()]), { coverage: false }).includes("duplicate_key:a.school.sample@1"));
  // Today the bank is content version 1 throughout, with nothing retired.
  for (const set of BANK) assert.deepEqual([set.content_version, set.publication_status], [1, "published"], set.key);
});

test("choosing sets: by part, level and domain, with or without the sensitive ones", () => {
  assert.equal(setsFor(BANK, { part: "A", level: 4 }).length, 41);
  assert.equal(setsFor(BANK, { part: "A", level: 5 }).length, 40);
  assert.equal(setsFor(BANK, { part: "A", level: 4, includeSensitive: false }).length, 38);
  assert.equal(setsFor(BANK, { part: "A", level: 5, includeSensitive: false }).length, 38);
  assert.equal(setsFor(BANK, { part: "B", level: 4 }).length, PART_B_SETS.length);
  assert.deepEqual(
    setsFor(BANK, { part: "A", level: 4, topic: "family" }).map((s) => s.key),
    ["a.family.helping-at-home", "a.family.food-and-cooking", "a.family.time-with-family", "a.family.food-choices", "a.family.a-celebration"],
  );
  assert.deepEqual(
    setsFor(BANK, { part: "A", level: 5, topic: "family", includeSensitive: false }).map((s) => s.key),
    ["a.family.helping-at-home", "a.family.special-days", "a.family.food-choices"],
  );
  const instead = nonSensitiveAlternatives(BANK, byKey("a.family.time-with-family"), 4);
  assert.deepEqual(
    instead.slice(0, 2).map((s) => s.key),
    ["a.family.helping-at-home", "a.family.food-and-cooking"],
  );
  assert.ok(instead.length > 2);
});

test("keywords are made only of each question's own words, and every built-in set has them", () => {
  for (const set of [...PART_A_SETS, ...PART_B_SETS]) {
    assert.ok(set.keywords, `${set.key} has no keywords`);
    set.keywords.forEach((list, index) => {
      assert.ok(list.length >= 1 && list.length <= KEYWORD_LIMITS.max, `${set.key} question ${index + 1}: ${list.length} keywords`);
      assert.deepEqual(keywordProblems(set.questions[index], list), [], `${set.key} question ${index + 1}: ${JSON.stringify(list)}`);
    });
  }
  // A negation stays with the word it negates, and a task word is kept.
  const drafted = draftKeywords("How would your afternoons change if you had no homework at all? Give an example.");
  assert.deepEqual(drafted, ["afternoons", "change", "no homework", "example"]);
  // A negation is kept in the question's own wording and is never moved onto a later word ("not social").
  assert.deepEqual(draftKeywords("Why do some people not like social media?"), ["why", "not like", "social", "media"]);
  assert.deepEqual(draftKeywords("Why do you think people choose to help others without being paid? Explain."), ["why", "choose", "help", "others", "without being paid"]);
  assert.deepEqual(draftKeywords("Why don’t teenagers read books?"), ["why", "don't", "teenagers", "read", "books"]);
  // A keyword that the question does not contain is a hint, and is refused.
  assert.deepEqual(keywordProblems("Do you enjoy doing sport? Explain.", ["music"]), ["keyword_not_in_question"]);
  assert.deepEqual(keywordProblems("Do you enjoy doing sport? Explain.", ["sport enjoy"]), ["keyword_not_in_question"], "the words keep the question's order");
  assert.deepEqual(keywordProblems("Do you enjoy doing sport? Explain.", ["enjoy sport"]), []);
  const good = byKey("a.school.homework-load");
  assert.ok(validateQuestionSet({ ...good, keywords: [["homework"], ["free pizza"]] }).includes("question_2_keyword_not_in_question"));
  assert.ok(validateQuestionSet({ ...good, keywords: [["homework"]] as unknown as [string[], string[]] }).includes("keywords_need_one_list_per_question"));
  assert.deepEqual(validateQuestionSet({ ...good, keywords: null }), [], "a set may have no keywords");
});
