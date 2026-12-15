/**
 * Feedback on one answer, checked by code before anything is stored
 * (specification §17, "feedback in a human way").
 *
 * A feedback writer (a model) drafts it from the evaluation. Nothing it
 * drafts reaches a student until code has checked it:
 *  - one or two things done well, at most two focuses, one next action;
 *  - every point is about a learner skill practised in this part, and about
 *    this answer: a quote is her own words, found in the transcript;
 *  - praise only where the assessment found something to praise: not on a
 *    criterion graded in the lowest band, not "both questions answered"
 *    when one was, not "long enough" when the length rule cut points, and
 *    never absolute ("perfect", "flawless");
 *  - nothing about the person: no traits, no verdict on her English or on
 *    her readiness for the Bagrut, nothing about an accent or her feelings;
 *  - the next action works on the most important focus (the first one);
 *    with no focus, on a skill of the part;
 *  - written in her feedback language; the example, when there is one, is
 *    in English, and what it replaces is her own words.
 * A point that breaks a rule is dropped. Feedback left without a strength,
 * or whose next action does not stand, is refused whole: the student then
 * sees her result without written feedback, never feedback nobody checked.
 *
 * The word lists are a guard behind the writer's own instructions, not a
 * proof: they catch the phrasings the specification names and their close
 * relatives, in English and in Hebrew.
 *
 * `writeFeedback` asks the writer once per evaluation, and only when her
 * consent lets her words reach a model (the hooks get the services
 * unfiltered, so consent is checked here again).
 */
import { modePolicy } from "./modes.ts";
import { loadConsent, mayUseAi } from "./consent.ts";
import { joinTranscript } from "./evaluation/audio.ts";
import { learnerSkill } from "./memory/skills.ts";
import { buildSessionResult } from "./results.ts";
import { bandForScore, getRubric } from "./rubric-registry.ts";
import { QUESTIONS_PER_SET, type ResponseScore } from "./scoring.ts";
import type { EuServices, FeedbackDraft } from "./services.ts";
import { brokenUniqueRule, type EuStore } from "./store.ts";
import type { EuFeedbackRow, EuResponseRow, EuSessionRow, FeedbackPoint, TranscriptSegment } from "./tables.ts";
import { CRITERION_KEYS, PART_OF_RESPONSE, type CriterionKey, type ExamPart, type UiLocale } from "./types.ts";

export const FEEDBACK_RULES = {
  strengths: { min: 1, max: 2 },
  focuses: { max: 2 },
  pointChars: 300,
  actionChars: 240,
  exampleChars: 200,
  quoteChars: 240,
} as const;

const HEBREW = /[֐-׿]/;
const LATIN = /[A-Za-z]/;
/** A Hebrew word on its own, prefixes allowed, no other Hebrew letter around it. */
const he = (word: string) => new RegExp(`(?<![\\u0590-\\u05FF])[הבולמכש]?${word}(?![\\u0590-\\u05FF])`);

/** Talking about the person instead of the answer. */
const ABOUT_THE_PERSON: readonly RegExp[] = [
  /\byou(?:'re|’re| are)\s+(?:(?:so|very|really|quite|a|an|not)\s+)*(?:lazy|stupid|dumb|weak|bad|poor|slow|careless|hopeless|unprepared|prepared|smart|clever|brilliant|talented|gifted|a natural)\b/i,
  /\byour\s+english\s+(?:is|was|seems|sounds)\s+(?:\w+\s+)?(?:poor|bad|weak|terrible|awful|limited|good|great|excellent|perfect|fluent)\b/i,
  /\bready\s+for\s+(?:the\s+)?(?:bagrut|exam|matriculation)\b/i,
  /\baccents?\b/i,
  /\b(?:nervous|anxious|stressed|shy|insecure|confident|confidence|upset|emotional)\b/i,
  /\b(?:personality|intelligent|intelligence)\b/i,
  he("מבטא(?:ך|יך|ים)?"),
  /מוכנה\s+ל(?:בגרות|בחינה)/,
  /האנגלית\s+שלך\s+(?:היא\s+)?(?:\S+\s+)?(?:חלשה|גרועה|ירודה|דלה|טובה|מצוינת|מושלמת|שוטפת)/,
  /(?<![֐-׿])את\s+(?:ממש\s+|מאוד\s+|לא\s+)?(?:עצלנית|חלשה|גרועה|איטית|רשלנית|חכמה|מוכשרת|גאונה|מוכנה)(?![֐-׿])/,
  he("(?:לחוצה|מתוחה|ביישנית|נרגשת|נבוכה)"),
  /חסרת\s+ביטחון|בטוחה\s+בעצמך|ביטחון\s+עצמי/,
  he("אישיות"),
];

/**
 * True when a text talks about the person instead of the answer: traits,
 * feelings, an accent, readiness for the exam. The evaluators' rationales
 * and notes are held to the same list (`evaluation/openai-assessor.ts`).
 */
export function speaksAboutThePerson(text: string): boolean {
  return ABOUT_THE_PERSON.some((pattern) => pattern.test(text));
}

/** Praise no single answer earns. */
const ABSOLUTE_PRAISE: readonly RegExp[] = [
  /\b(?:perfect(?:ly)?|flawless(?:ly)?|impeccabl[ey]|native[- ]like)\b/i,
  /\b(?:no|zero|without\s+(?:any\s+)?)\s*(?:mistakes?|errors?)\b/i,
  he("מושלמ(?:ת|ים|ות)?"),
  /(?:ללא|בלי|אפס)\s+(?:שום\s+)?(?:טעויות|טעות|שגיאות)/,
  /כמו\s+(?:דוברת|דובר)\s+(?:ילידית|ילידי|שפת\s+אם)/,
];

function textProblem(text: string, language: UiLocale, max: number): string | null {
  if (text.length === 0) return "empty";
  if (text.length > max) return "too_long";
  if (ABOUT_THE_PERSON.some((pattern) => pattern.test(text))) return "about_the_person";
  if (ABSOLUTE_PRAISE.some((pattern) => pattern.test(text))) return "absolute_praise";
  if (language === "he" && !HEBREW.test(text)) return "not_in_hebrew";
  if (language === "en" && HEBREW.test(text)) return "not_in_english";
  return null;
}

/** Lower case, letters, digits and apostrophes only, single spaces. */
function normalise(text: string): string {
  return text
    .toLowerCase()
    .replace(/[’‘`]/g, "'")
    .replace(/[^\p{L}\p{N}']+/gu, " ")
    .trim();
}

/** Whether these words were said, as they are, in the answer. */
export function heardInAnswer(quote: string, transcript: string): boolean {
  const words = normalise(quote);
  return words.length > 0 && ` ${normalise(transcript)} `.includes(` ${words} `);
}

export interface FeedbackContext {
  part: ExamPart;
  language: UiLocale;
  transcript: readonly TranscriptSegment[];
  /** The criterion grades of the score in force. */
  grades: Readonly<Record<CriterionKey, number | null>>;
  /** Whether a grade is in the rubric's lowest band. */
  lowest: (grade: number) => boolean;
  /** How many of the questions the score counts as answered. */
  questionsAnswered: number | null;
  /** The Part B length rule cut points. */
  lengthCut: boolean;
}

export type FeedbackCheck = { ok: true; feedback: FeedbackDraft; dropped: string[] } | { ok: false; reasons: string[] };

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function checkPoint(raw: unknown, kind: "strength" | "focus", context: FeedbackContext, transcript: string): { point: FeedbackPoint } | { problem: string } {
  const o = record(raw);
  if (!o || typeof o.skill !== "string" || typeof o.text !== "string" || (o.quote !== null && o.quote !== undefined && typeof o.quote !== "string")) return { problem: "malformed" };
  const skill = learnerSkill(o.skill);
  if (!skill || !skill.parts.includes(context.part)) return { problem: "skill_not_in_part" };
  const text = o.text.trim();
  const problem = textProblem(text, context.language, FEEDBACK_RULES.pointChars);
  if (problem) return { problem };
  const quote = typeof o.quote === "string" && o.quote.trim().length > 0 ? o.quote.trim() : null;
  if (quote !== null && (quote.length > FEEDBACK_RULES.quoteChars || !heardInAnswer(quote, transcript))) return { problem: "quote_not_in_answer" };
  if (kind === "strength") {
    const grade = context.grades[skill.criterion];
    if (grade === null || context.lowest(grade)) return { problem: "praise_without_grounds" };
    if (skill.id === "answer_both_questions" && context.questionsAnswered !== QUESTIONS_PER_SET) return { problem: "praise_without_grounds" };
    if (skill.id === "speak_long_enough" && context.lengthCut) return { problem: "praise_without_grounds" };
  }
  return { point: { skill: skill.id, text, quote } };
}

/** Checks a writer's draft against the rules above. */
export function checkFeedback(draft: unknown, context: FeedbackContext): FeedbackCheck {
  const o = record(draft);
  if (!o || !Array.isArray(o.strengths) || !Array.isArray(o.focuses)) return { ok: false, reasons: ["malformed"] };
  const transcript = joinTranscript([...context.transcript]);
  const dropped: string[] = [];
  const keep = (list: unknown[], kind: "strength" | "focus", max: number): FeedbackPoint[] => {
    const out: FeedbackPoint[] = [];
    list.forEach((raw, index) => {
      const checked = checkPoint(raw, kind, context, transcript);
      if ("problem" in checked) dropped.push(`${kind}_${index + 1}:${checked.problem}`);
      else if (out.length >= max) dropped.push(`${kind}_${index + 1}:over_limit`);
      else out.push(checked.point);
    });
    return out;
  };
  const strengths = keep(o.strengths, "strength", FEEDBACK_RULES.strengths.max);
  const focuses = keep(o.focuses, "focus", FEEDBACK_RULES.focuses.max);

  const reasons: string[] = [];
  if (strengths.length < FEEDBACK_RULES.strengths.min) reasons.push("no_strength");

  const action = record(o.next_action);
  let next: FeedbackDraft["next_action"] | null = null;
  if (!action || typeof action.text !== "string" || typeof action.skill !== "string") {
    reasons.push("next_action:malformed");
  } else {
    const skill = learnerSkill(action.skill);
    const text = action.text.trim();
    const problem = textProblem(text, context.language, FEEDBACK_RULES.actionChars);
    if (!skill || !skill.parts.includes(context.part)) reasons.push("next_action:skill_not_in_part");
    else if (problem) reasons.push(`next_action:${problem}`);
    else if (focuses.length > 0 && !focuses.some((focus) => focus.skill === skill.id)) reasons.push("next_action:not_a_focus");
    else next = { text, skill: skill.id };
  }
  if (reasons.length > 0 || next === null) return { ok: false, reasons: [...reasons, ...dropped] };

  // The focus the next action works on is the most important one: it comes first.
  const chosen = next;
  const ordered = [...focuses.filter((focus) => focus.skill === chosen.skill), ...focuses.filter((focus) => focus.skill !== chosen.skill)];

  let example: FeedbackDraft["example"] = null;
  if (o.example !== null && o.example !== undefined) {
    const e = record(o.example);
    const tryText = e && typeof e.try === "string" ? e.try.trim() : "";
    const instead = e && typeof e.instead_of === "string" && e.instead_of.trim().length > 0 ? e.instead_of.trim() : null;
    if (!e || (e.instead_of !== null && e.instead_of !== undefined && typeof e.instead_of !== "string")) dropped.push("example:malformed");
    else if (tryText.length === 0 || tryText.length > FEEDBACK_RULES.exampleChars || HEBREW.test(tryText) || !LATIN.test(tryText)) dropped.push("example:not_english");
    else if (ABOUT_THE_PERSON.some((p) => p.test(tryText)) || ABSOLUTE_PRAISE.some((p) => p.test(tryText))) dropped.push("example:about_the_person");
    else if (instead !== null && (instead.length > FEEDBACK_RULES.quoteChars || !heardInAnswer(instead, transcript))) dropped.push("example:not_her_words");
    else example = { instead_of: instead, try: tryText };
  }
  return { ok: true, feedback: { strengths, focuses: ordered, example, next_action: chosen }, dropped };
}

function gradesOf(score: ResponseScore): Record<CriterionKey, number | null> {
  const out = {} as Record<CriterionKey, number | null>;
  for (const key of CRITERION_KEYS) out[key] = score.criteria[key].score;
  return out;
}

/**
 * Writes the feedback of one evaluated answer, once per evaluation. Only for
 * an answer of an assessed mode that gives feedback, whose result in force is
 * the evaluation's own score, when her consent lets her words reach a model
 * and a writer is configured. The writer is given the evaluation's findings,
 * the questions and the language: never who she is, and no id.
 * Returns the stored row (or the one stored before), or null.
 */
export async function writeFeedback(store: EuStore, services: Pick<EuServices, "feedback">, session: EuSessionRow, response: EuResponseRow): Promise<EuFeedbackRow | null> {
  const writer = services.feedback;
  const policy = modePolicy(session.mode);
  if (!writer || !policy.assessed || policy.feedback === "none") return null;
  if (!mayUseAi(await loadConsent(store, response.student_id))) return null;
  const evaluation = response.current_evaluation_id ? await store.get("eu_evaluations", response.current_evaluation_id) : null;
  if (!evaluation) return null;
  const [existing] = await store.find("eu_feedback", { where: { evaluation_id: evaluation.id }, limit: 1 });
  if (existing) return existing;
  const reviews = await store.find("eu_reviews", { where: { response_id: response.id } });
  const result = buildSessionResult({ session, responses: [response], evaluations: [evaluation], reviews, contentApproved: () => true }).responses[0] ?? null;
  if (!result || result.source !== "evaluation" || !result.score || result.score.status !== "scored") return null;
  const set = await store.get("eu_question_sets", response.question_set_id);
  if (!set) return null;
  const student = await store.get("eu_students", response.student_id);
  const language: UiLocale = student ? student.feedback_language : "he";

  const draft = await writer.write({
    evaluation: { transcript: evaluation.transcript, coverage: evaluation.coverage, criteria: evaluation.criteria, score: evaluation.score, audio: evaluation.audio },
    set: { intro: set.intro, questions: set.questions, part: set.part },
    language,
  });
  const rubric = getRubric(evaluation.versions.rubric_id);
  const checked = checkFeedback(draft, {
    part: PART_OF_RESPONSE[response.response_key],
    language,
    transcript: evaluation.transcript,
    grades: gradesOf(result.score),
    lowest: (grade) => rubric.bands[bandForScore(rubric, grade)].min === 0,
    questionsAnswered: evaluation.coverage?.questions_answered ?? null,
    lengthCut: result.score.deductions.some((deduction) => deduction.rule === "part_b_length"),
  });
  if (!checked.ok) return null;
  try {
    return await store.insert("eu_feedback", {
      id: store.newId(),
      response_id: response.id,
      evaluation_id: evaluation.id,
      session_id: response.session_id,
      student_id: response.student_id,
      language,
      ...checked.feedback,
      versions: { prompt: writer.version, model: writer.name },
      created_at: store.now(),
    });
  } catch (error) {
    // Another call wrote it meanwhile: one feedback per evaluation.
    if (brokenUniqueRule(error) !== "eu_feedback_evaluation") throw error;
    return (await store.find("eu_feedback", { where: { evaluation_id: evaluation.id }, limit: 1 }))[0] ?? null;
  }
}
