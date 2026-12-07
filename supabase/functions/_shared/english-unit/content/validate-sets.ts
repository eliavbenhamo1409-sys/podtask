/**
 * Checks on question sets: one set at a time (`validateQuestionSet`, for
 * Parts A, B and C alike) and a bank as a whole (`validateBank`).
 *
 * Both return a list of problem codes; an empty list means valid. A code
 * may carry a detail after a colon (`unknown_skill:storytelling`), and
 * `validateBank` puts the set's key in front of a set's own problems
 * (`a.school.homework-load: intro_missing`).
 *
 * What is checked here is form and safety, never quality: that a set has
 * the shape the exam and the scoring engine rely on (exactly two prompts,
 * answered together), that its answer key and its support are usable, that
 * nothing in it asks a student for a sensitive personal detail or opens a
 * topic the product keeps out of practice, and that a bank can offer every
 * student a real choice. Whether a question is a good question is for a
 * person to decide in review.
 *
 * The two safety families (`asks_for_sensitive_disclosure:*` and
 * `excluded_topic:*`) are plain text patterns. They catch the obvious
 * wording and nothing more; a clean result is not a review.
 */
import { questionSetUsable } from "../content-rules.ts";
import { QUESTION_SKILLS, type EuQuestionSetRow, type ExpectedElement } from "../tables.ts";
import { UNIT_LEVELS, type UnitLevel } from "../types.ts";
import { keywordProblems } from "./keywords.ts";
import { BANK_COVERAGE, BANK_SKILLS, domainsFor, getDomain, type BankPart } from "./taxonomy.ts";

export const SET_LIMITS = {
  introMaxChars: 160,
  questionMaxChars: 240,
  elementMaxChars: 220,
  /** An idea is a direction, not an answer; a language item is an opener or a word. */
  supportIdeaMaxChars: 140,
  supportLanguageMaxChars: 100,
} as const;

/**
 * Wording that asks a student for a sensitive personal detail. Checked on
 * what is put to the student as a question: the lead-in, the two questions
 * and their simpler versions.
 */
export const DISCLOSURE_PATTERNS: ReadonlyArray<{ kind: string; pattern: RegExp }> = [
  { kind: "family_circumstances", pattern: /\byour (?:parents|mother|father|mom|dad|family)(?:'s|s'|')? (?:income|salary|money|jobs?|divorce|separation|problems?)\b/i },
  { kind: "family_circumstances", pattern: /\b(?:do|does|did|are|is|were|was) your (?:parents|mother|father|mom|dad) (?:work|earn|divorced|separated|married|together|alive|argue|fight)\b/i },
  { kind: "money", pattern: /\bhow much (?:money|pocket money)\b/i },
  { kind: "money", pattern: /\bhow much (?:do|does|did) (?:you|your \w+) (?:earn|make|get paid)\b/i },
  { kind: "money", pattern: /\b(?:are you|is your family) (?:rich|poor)\b/i },
  { kind: "health", pattern: /\byour (?:weight|body|illness|disease|diagnosis|medication|disabilit(?:y|ies)|mental health|diet)\b/i },
  { kind: "health", pattern: /\b(?:do|did|have) you (?:ever )?(?:have|had|suffer(?:ed)? from) (?:a |an |any )?(?:illness|disease|disorder|disability|medical condition)\b/i },
  { kind: "religion", pattern: /\b(?:are you|is your family) (?:religious|secular|observant|traditional)\b/i },
  { kind: "religion", pattern: /\bdo you believe in\b/i },
  { kind: "religion", pattern: /\byour (?:religion|faith|religious beliefs?)\b/i },
  { kind: "relationships", pattern: /\b(?:boyfriend|girlfriend|dating|romantic|in love|crush)\b/i },
  { kind: "personal_difficulty", pattern: /\bhave you ever (?:been|felt) (?:bullied|abused|depressed|rejected|lonely)\b/i },
  { kind: "personal_difficulty", pattern: /\b(?:trauma|abuse|self-harm|suicid\w*)\b/i },
  { kind: "personal_difficulty", pattern: /\b(?:death|loss) of (?:a|your) \w+/i },
];

/**
 * Topics the product keeps out of practice content for students aged 15 to
 * 18 across school sectors. Checked on everything a student sees: the
 * lead-in, the questions and the support.
 */
export const EXCLUDED_TOPIC_PATTERNS: ReadonlyArray<{ kind: string; pattern: RegExp }> = [
  { kind: "politics", pattern: /\b(?:politics?|political|politicians?|elections?|governments?|parliament|knesset|prime minister|protest(?:s|ers)?|demonstrations?)\b/i },
  { kind: "religion", pattern: /\b(?:religions?|religious|god|pray(?:s|er|ers|ing)?|synagogues?|mosques?|church(?:es)?|bible|quran|koran|torah)\b/i },
  { kind: "military_and_security", pattern: /\b(?:army|military|soldiers?|war|wars|weapons?|terror(?:ism|ists?)?|enlist(?:ment|ing)?|combat|missiles?|rockets?)\b/i },
];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const KEY = /^([abc])\.([a-z0-9]+(?:-[a-z0-9]+)*)\.([a-z0-9]+(?:-[a-z0-9]+)*)$/;
const LEAD_IN = /^(?:to (?:start|begin)(?: with)?|first(?:ly)?|second(?:ly)?|then|next|now|in addition|also|finally|please)[,:]?\s+/i;
const PROMPT_VERB = /^(?:describe|tell|explain|talk|give|name|compare|share|choose|think|imagine|list|say|suggest|recommend|summari[sz]e)\b/i;
const READS_LIKE_AN_ANSWER = /^(?:i|my|we|our)\b/i;

const BANKS: readonly string[] = ["practice", "confidential"];
const ORIGINS: readonly string[] = ["builtin", "authored", "ai_generated"];
const REVIEW_STATUSES: readonly string[] = ["ai_draft", "in_review", "approved", "rejected"];
const PUBLICATION_STATUSES: readonly string[] = ["draft", "published", "disabled"];

function isText(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

/** Lower-case words only, so that two wordings compare by what they say. */
function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** True when the text puts something to the student: a question, or an instruction such as "Describe ...". */
export function isPrompt(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.includes("?")) return true;
  let rest = trimmed;
  for (let i = 0; i < 3; i++) {
    const next = rest.replace(LEAD_IN, "");
    if (next === rest) break;
    rest = next;
  }
  return PROMPT_VERB.test(rest);
}

function isBankPart(part: string): part is BankPart {
  return part === "A" || part === "B";
}

function checkElement(element: ExpectedElement, part: string, seen: Set<string>, add: (code: string) => void): void {
  const id = isText(element.id) ? element.id : "";
  if (!id) add("element_id_missing");
  else if (seen.has(id)) add(`duplicate_element_id:${id}`);
  else seen.add(id);
  const label = id || "?";
  if (!isText(element.element)) add(`element_text_missing:${label}`);
  else if (element.element.length > SET_LIMITS.elementMaxChars) add(`element_too_long:${label}`);
  if (!Array.isArray(element.alternatives) || element.alternatives.some((a) => !isText(a) || a.length > SET_LIMITS.elementMaxChars)) {
    add(`element_alternatives_malformed:${label}`);
  }
  if (typeof element.open !== "boolean") add(`element_open_missing:${label}`);
  const time = element.video_time;
  if (isBankPart(part)) {
    // A personal answer has no right content: nothing in it can be closed.
    if (element.open === false) add(`personal_element_must_be_open:${label}`);
    if (time !== undefined && time !== null) add(`video_time_only_for_part_c:${label}`);
  } else if (time !== undefined && time !== null) {
    if (!(Number.isFinite(time.from) && Number.isFinite(time.to) && time.from >= 0 && time.to > time.from)) add(`bad_video_time:${label}`);
  }
}

/** The problems of one set. Empty means the set has a valid form. */
export function validateQuestionSet(row: EuQuestionSetRow): string[] {
  const problems: string[] = [];
  const add = (code: string): void => {
    if (!problems.includes(code)) problems.push(code);
  };
  const part: string = row.part;

  /* identity */
  if (typeof row.id !== "string" || !UUID.test(row.id)) add("id_not_a_uuid");
  if (part !== "A" && part !== "B" && part !== "C") add("unknown_part");
  if (!isText(row.topic)) add("topic_missing");
  else if (isBankPart(part) && !getDomain(part, row.topic)) add(`unknown_topic:${row.topic}`);
  const key = typeof row.key === "string" ? KEY.exec(row.key) : null;
  if (!key) add("key_malformed");
  else {
    if (key[1] !== part.toLowerCase()) add("key_part_mismatch");
    if (isBankPart(part) && key[2] !== row.topic) add("key_topic_mismatch");
  }

  /* levels and skills */
  if (!Array.isArray(row.levels) || row.levels.length === 0) add("levels_empty");
  else {
    const seen = new Set<number>();
    for (const level of row.levels) {
      if (!(UNIT_LEVELS as readonly number[]).includes(level)) add(`unknown_level:${level}`);
      if (seen.has(level)) add(`duplicate_level:${level}`);
      seen.add(level);
    }
  }
  if (!Array.isArray(row.skills) || row.skills.length === 0) add("skills_empty");
  else {
    const seen = new Set<string>();
    for (const skill of row.skills) {
      if (!(QUESTION_SKILLS as readonly string[]).includes(skill)) add(`unknown_skill:${skill}`);
      else if (isBankPart(part) && !(BANK_SKILLS as readonly string[]).includes(skill)) add(`skill_not_for_part:${skill}`);
      if (seen.has(skill)) add(`duplicate_skill:${skill}`);
      seen.add(skill);
    }
  }

  /* the lead-in and the two questions */
  if (!isText(row.intro)) add("intro_missing");
  else if (row.intro.length > SET_LIMITS.introMaxChars) add("intro_too_long");
  const questions: unknown = row.questions;
  const twoQuestions = Array.isArray(questions) && questions.length === 2;
  if (!twoQuestions) add("a_set_has_exactly_two_questions");
  const asked: string[] = Array.isArray(questions) ? questions.filter(isText) : [];
  if (Array.isArray(questions)) {
    questions.forEach((question, index) => {
      const n = index + 1;
      if (!isText(question)) add(`question_${n}_empty`);
      else {
        if (!isPrompt(question)) add(`question_${n}_is_not_a_question`);
        if (question.length > SET_LIMITS.questionMaxChars) add(`question_${n}_too_long`);
      }
    });
    if (asked.length === 2 && normalize(asked[0]) === normalize(asked[1])) add("questions_are_duplicates");
  }

  /* the on-screen keywords: optional, and made only of each question's own words */
  const keywords: unknown = row.keywords;
  if (keywords !== null && keywords !== undefined) {
    if (!Array.isArray(keywords) || keywords.length !== 2) add("keywords_need_one_list_per_question");
    else if (twoQuestions) {
      keywords.forEach((list, index) => {
        const question = (questions as unknown[])[index];
        for (const problem of keywordProblems(isText(question) ? question : "", list)) add(`question_${index + 1}_${problem}`);
      });
    }
  }

  /* what belongs to Part C only */
  if (part === "C") {
    if (row.set_no !== 1 && row.set_no !== 2) add("part_c_needs_set_no");
    if (!isText(row.video_id)) add("part_c_needs_video");
    if (!row.answer_key) add("answer_key_missing");
  } else {
    if (row.set_no !== null && row.set_no !== undefined) add("set_no_only_for_part_c");
    if (row.video_id !== null && row.video_id !== undefined) add("video_only_for_part_c");
  }

  /* the answer key */
  if (row.answer_key) {
    const entries: unknown = row.answer_key.questions;
    if (!Array.isArray(entries) || entries.length !== 2) add("answer_key_needs_one_entry_per_question");
    if (Array.isArray(entries)) {
      const seen = new Set<string>();
      row.answer_key.questions.forEach((entry, index) => {
        const n = index + 1;
        if (!entry || !Array.isArray(entry.expected) || entry.expected.length === 0) add(`answer_key_question_${n}_empty`);
        else for (const element of entry.expected) checkElement(element, part, seen, add);
        if (entry && typeof entry.notes !== "string") add(`answer_key_question_${n}_notes_missing`);
      });
    }
    if (!Array.isArray(row.answer_key.guidance) || row.answer_key.guidance.some((line) => !isText(line))) add("guidance_malformed");
  }

  /* the support */
  const simpler: string[] = [];
  if (row.support) {
    const given: unknown = row.support.simpler;
    if (!Array.isArray(given) || given.length !== 2 || given.some((s) => !isText(s))) add("support_simpler_needs_two");
    else {
      simpler.push(...(given as string[]));
      simpler.forEach((text, index) => {
        const n = index + 1;
        if (!isPrompt(text)) add(`support_simpler_${n}_is_not_a_question`);
        if (text.length > SET_LIMITS.questionMaxChars) add(`support_simpler_${n}_too_long`);
        const question = Array.isArray(questions) ? questions[index] : null;
        if (isText(question) && normalize(text) === normalize(question)) add(`support_repeats_question_${n}`);
      });
    }
    const ideas: unknown = row.support.ideas;
    if (!Array.isArray(ideas) || ideas.length === 0 || ideas.some((i) => !isText(i))) add("support_ideas_empty");
    else {
      if (ideas.some((i: string) => i.length > SET_LIMITS.supportIdeaMaxChars)) add("support_idea_too_long");
      // Ideas point in a direction. A sentence in the first person is an answer to memorise.
      if (ideas.some((i: string) => READS_LIKE_AN_ANSWER.test(i.trim()))) add("support_idea_reads_like_an_answer");
    }
    const language: unknown = row.support.language;
    if (!Array.isArray(language) || language.length === 0 || language.some((l) => !isText(l))) add("support_language_empty");
    else if (language.some((l: string) => l.length > SET_LIMITS.supportLanguageMaxChars)) add("support_language_too_long");
  }

  /* status */
  if (typeof row.sensitive !== "boolean") add("sensitive_not_boolean");
  if (!BANKS.includes(row.bank)) add("unknown_bank");
  if (!ORIGINS.includes(row.origin)) add("unknown_origin");
  if (!REVIEW_STATUSES.includes(row.review_status)) add("unknown_review_status");
  if (!PUBLICATION_STATUSES.includes(row.publication_status)) add("unknown_publication_status");
  if (!Number.isInteger(row.content_version) || row.content_version < 1) add("bad_content_version");
  // Approval is an act of a person: it always names who and when.
  if (row.review_status === "approved" && (!isText(row.reviewed_by) || !isText(row.reviewed_at))) add("approved_without_reviewer");

  /* safety */
  const put = [isText(row.intro) ? row.intro : "", ...asked, ...simpler];
  for (const { kind, pattern } of DISCLOSURE_PATTERNS) {
    if (put.some((text) => pattern.test(text))) add(`asks_for_sensitive_disclosure:${kind}`);
  }
  const shown = [...put];
  if (row.support) {
    if (Array.isArray(row.support.ideas)) shown.push(...row.support.ideas.filter(isText));
    if (Array.isArray(row.support.language)) shown.push(...row.support.language.filter(isText));
  }
  for (const { kind, pattern } of EXCLUDED_TOPIC_PATTERNS) {
    if (shown.some((text) => pattern.test(text))) add(`excluded_topic:${kind}`);
  }

  return problems;
}

export interface BankValidationOptions {
  /**
   * Check that every domain of a part has enough sets at every level, and
   * that every sensitive set has alternatives. On by default for each part
   * the list contains; turn it off to check a partial list.
   */
  coverage?: boolean;
}

/**
 * The problems of a bank as a whole: every set's own problems, ids and
 * keys that repeat, two versions of one set offered at once, questions
 * that repeat, domains too thin to offer a choice, and sensitive sets with
 * nothing to offer in their place.
 */
export function validateBank(rows: readonly EuQuestionSetRow[], options: BankValidationOptions = {}): string[] {
  const problems: string[] = [];

  for (const row of rows) {
    for (const problem of validateQuestionSet(row)) problems.push(`${row.key}: ${problem}`);
  }

  /* ids and keys. A key may appear once per content version, and only one of its versions is offered. */
  const ids = new Set<string>();
  const keys = new Set<string>();
  const published = new Set<string>();
  for (const row of rows) {
    if (ids.has(row.id)) problems.push(`duplicate_id:${row.id}`);
    ids.add(row.id);
    const versioned = `${row.key}@${row.content_version}`;
    if (keys.has(versioned)) problems.push(`duplicate_key:${versioned}`);
    else if (row.publication_status === "published") {
      if (published.has(row.key)) problems.push(`two_published_versions:${row.key}`);
      published.add(row.key);
    }
    keys.add(versioned);
  }

  /*
   * Questions that repeat. Part A: no question appears in two sets. Part B:
   * the first prompt may repeat (in the exam it is the same in every
   * version); the second may not. Part C: no repeats between the sets of
   * one clip.
   */
  const firstUse = new Map<string, string>();
  for (const row of rows) {
    if (!Array.isArray(row.questions)) continue;
    row.questions.forEach((question, index) => {
      if (!isText(question)) return;
      if (row.part === "B" && index === 0) return;
      const scope = row.part === "C" ? `C:${row.video_id}` : row.part;
      const id = `${scope}|${normalize(question)}`;
      const earlier = firstUse.get(id);
      if (earlier !== undefined && earlier !== row.key) problems.push(`duplicate_question:${earlier}|${row.key}`);
      else firstUse.set(id, row.key);
    });
  }

  /* coverage and alternatives, counted over what practice can actually offer */
  if (options.coverage !== false) {
    const offerable = rows.filter((row) => questionSetUsable(row, "practice"));
    const nonSensitive = (part: BankPart, topic: string, level: UnitLevel): number =>
      offerable.filter((row) => row.part === part && row.topic === topic && !row.sensitive && row.levels.includes(level)).length;

    for (const part of ["A", "B"] as const) {
      if (!rows.some((row) => row.part === part)) continue;
      const required = BANK_COVERAGE[part].nonSensitiveSetsPerTopicAndLevel;
      for (const domain of domainsFor(part)) {
        for (const level of UNIT_LEVELS) {
          const count = nonSensitive(part, domain.id, level);
          if (count < required) problems.push(`thin_coverage:${part}:${domain.id}:${level}:${count}/${required}`);
        }
      }
      for (const row of offerable) {
        if (row.part !== part || !row.sensitive) continue;
        for (const level of row.levels) {
          if (nonSensitive(part, row.topic, level) < required) problems.push(`sensitive_without_alternative:${row.key}:${level}`);
        }
      }
    }
  }

  return problems;
}
