/**
 * Keywords of a question: the few words that stay on screen in a simulation,
 * where the question itself is spoken and not shown.
 *
 * In the official exam the animated examiner speaks every question, the
 * student can hear it again, and the screen shows keywords, not the wording
 * (Chief Inspector's Bulletins 2024-25 p.10 and 2025-26 p.8; see
 * `docs/english-unit/RESEARCH-2026-12-07.md`). The Ministry's own keywords
 * are not published, so ours are product content: they are stored on the
 * set, reviewed with it, and can be edited by a content editor.
 *
 * The one rule that keeps them safe is checked by code (`keywordProblems`):
 * every keyword is made of the question's own words, in the question's own
 * order. A keyword can therefore never add an idea, a hint or an answer
 * that the spoken question did not already contain.
 *
 * `draftKeywords` writes a first draft for a question from its own words.
 * It is a plain word filter, not a model.
 */

export const KEYWORD_LIMITS = {
  /** Keywords per question. */
  max: 6,
  /** Words in one keyword ("no homework", "free time"). */
  maxWords: 4,
  maxChars: 40,
} as const;

/** Words that carry no content of their own in a question. */
const FUNCTION_WORDS = new Set(
  (
    "a an the this that these those there here it its it's " +
    "i me my mine myself you your yours yourself we us our ours they them their theirs he him his she her hers " +
    "is are was were be been being am do does did done doing have has had having will would shall should can could may might must " +
    "and or but so if then than as because while when where what which who whom whose how " +
    "of in on at to for from with by about into over under after before between during through up down out off " +
    "some any all both each every either neither one two other another such more most much many few little less least " +
    "very too also just only even still yet again ever always often sometimes usually " +
    "please let's lets think feel say tell talk speak give explain describe mention share name answer question questions " +
    "thing things something anything everything someone anyone everyone people person kinds sort way ways time times lot lots " +
    "like want need make makes made get gets got go goes going come comes take takes " +
    "first second finally next lastly addition begin itself briefly using such sentences sentence"
  ).split(" "),
);

/**
 * Words that turn the meaning of what follows them. A negation is kept only
 * together with the word it stands directly before ("no homework",
 * "don't like", "without being paid"), in the question's own wording. It is
 * never moved onto a later word: "not like social media" must not become
 * "not social".
 */
const NEGATIONS = new Set(["no", "not", "never", "without", "don't", "doesn't", "didn't", "can't", "cannot", "won't", "isn't", "aren't", "shouldn't", "wouldn't", "couldn't"]);

/** Verbs that carry no content alone but do when negated ("not like", "never go"). */
const LIGHT_VERBS = new Set(
  "like want need make makes made get gets got go goes going come comes take takes think feel say tell talk speak give have has had do does did be".split(" "),
);

/** Words of little content that are still kept when a question would otherwise be left with fewer than two keywords. */
const FALLBACK_WORDS = new Set("feel think time way people person someone like want need make".split(" "));

/** Task words worth keeping: they tell the student what kind of answer is asked for. */
const TASK_WORDS = new Set(["why", "example", "examples", "reason", "reasons", "compare", "advantages", "disadvantages", "agree", "disagree", "opinion"]);

function words(text: string): string[] {
  return text.toLowerCase().match(/[a-z0-9]+(?:['’-][a-z0-9]+)*/g) ?? [];
}

/**
 * A first draft of a question's keywords, from its own words: content words
 * in order, a negation kept together with the word it negates, no word
 * twice, at most `KEYWORD_LIMITS.max`.
 */
export function draftKeywords(question: string): string[] {
  const strict = draftWith(question, false);
  return strict.length >= 2 ? strict : draftWith(question, true);
}

function draftWith(question: string, lenient: boolean): string[] {
  const said = words(question).map((w) => w.replace(/’/g, "'"));
  const isContent = (word: string) =>
    TASK_WORDS.has(word) || (lenient && FALLBACK_WORDS.has(word)) || (!FUNCTION_WORDS.has(word) && !NEGATIONS.has(word) && word.length > 2);
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (keyword: string) => {
    if (seen.has(keyword)) return;
    seen.add(keyword);
    out.push(keyword);
  };
  for (let i = 0; i < said.length && out.length < KEYWORD_LIMITS.max; i++) {
    const word = said[i];
    if (NEGATIONS.has(word)) {
      // The negation with the words up to the one it negates, exactly as the question says them
      // ("no homework", "don't like", "without being paid"). Never joined to a word further on.
      if (word.includes("'") || word === "cannot") {
        // A contracted auxiliary in a question stands before the subject ("Why don't teenagers read?"):
        // it is kept as its own keyword, or with a verb that follows it directly ("don't like").
        if (LIGHT_VERBS.has(said[i + 1] ?? "")) {
          push(`${word} ${said[i + 1]}`);
          seen.add(said[i + 1]);
          i += 1;
        } else push(word);
        continue;
      }
      let reach = 1;
      while (reach < KEYWORD_LIMITS.maxWords - 1 && said[i + reach] !== undefined && !isContent(said[i + reach]) && !LIGHT_VERBS.has(said[i + reach]) && !NEGATIONS.has(said[i + reach])) reach++;
      const target = said[i + reach];
      if (target !== undefined && (isContent(target) || LIGHT_VERBS.has(target))) {
        push(said.slice(i, i + reach + 1).join(" "));
        seen.add(target);
        i += reach;
      }
      continue;
    }
    if (isContent(word)) push(word);
  }
  return out;
}

/** The keywords of a set's two questions, drafted from their wording. */
export function draftSetKeywords(questions: readonly [string, string]): [string[], string[]] {
  return [draftKeywords(questions[0]), draftKeywords(questions[1])];
}

/**
 * What is wrong with one question's keywords, as codes. Empty means valid:
 * a short list of short keywords, each made only of words the question
 * itself contains, in the question's order.
 */
export function keywordProblems(question: string, keywords: unknown): string[] {
  if (!Array.isArray(keywords)) return ["keywords_must_be_a_list"];
  const problems: string[] = [];
  if (keywords.length > KEYWORD_LIMITS.max) problems.push("too_many_keywords");
  const said = words(question).map((w) => w.replace(/’/g, "'"));
  const seen = new Set<string>();
  for (const keyword of keywords) {
    if (typeof keyword !== "string" || keyword.trim().length === 0) {
      problems.push("keyword_empty");
      continue;
    }
    const parts = words(keyword).map((w) => w.replace(/’/g, "'"));
    if (parts.length === 0) {
      problems.push("keyword_empty");
      continue;
    }
    if (parts.length > KEYWORD_LIMITS.maxWords || keyword.length > KEYWORD_LIMITS.maxChars) problems.push("keyword_too_long");
    const key = parts.join(" ");
    if (seen.has(key)) problems.push("keyword_twice");
    seen.add(key);
    // Every word of the keyword is in the question, and in the same order.
    let from = 0;
    let found = true;
    for (const part of parts) {
      const at = said.indexOf(part, from);
      if (at === -1) {
        found = false;
        break;
      }
      from = at + 1;
    }
    if (!found) problems.push("keyword_not_in_question");
  }
  return [...new Set(problems)];
}
