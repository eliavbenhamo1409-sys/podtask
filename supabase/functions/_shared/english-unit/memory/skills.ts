/**
 * The learner skills: what a session's goal, a feedback point and a line of
 * the learning profile are about.
 *
 * This list is a product taxonomy, not an official one. Each skill names
 * the rubric criterion it serves so that feedback stays tied to what the
 * exam assesses, but a skill estimate is never a score and is never read
 * by the evaluator.
 *
 * "speak_clearly" is about being understood. It is never about an accent:
 * the rubric judges whether the speech is comprehensible, not how native it
 * sounds, and no accent is ever recorded as a weakness.
 */
import type { SessionGoal } from "../tables.ts";
import type { CriterionKey, ExamPart, LocalizedText } from "../types.ts";

export interface LearnerSkill {
  id: string;
  criterion: CriterionKey;
  /** Parts where the skill is practised. */
  parts: readonly ExamPart[];
  label: LocalizedText;
  /** One sentence for a session goal, addressed to the student. Hebrew in the feminine second person. */
  goal: LocalizedText;
}

export const LEARNER_SKILLS = [
  {
    id: "answer_both_questions",
    criterion: "topic_development",
    parts: ["A", "B", "C"],
    label: { he: "לענות על שתי השאלות", en: "Answering both questions" },
    goal: { he: "לענות על שתי השאלות של הסט בתשובה אחת רצופה.", en: "Answer both questions of the set in one continuous answer." },
  },
  {
    id: "develop_ideas",
    criterion: "topic_development",
    parts: ["A", "B", "C"],
    label: { he: "לפתח רעיון עם פרטים ודוגמאות", en: "Developing ideas with details and examples" },
    goal: { he: "להוסיף לכל רעיון פרט או דוגמה אחת משלך.", en: "Add one detail or example of your own to each idea." },
  },
  {
    id: "give_reasons",
    criterion: "topic_development",
    parts: ["A", "B", "C"],
    label: { he: "לנמק דעה", en: "Giving reasons for an opinion" },
    goal: { he: "לומר מה דעתך ולהסביר למה, עם סיבה אחת ברורה לפחות.", en: "Say what you think and explain why, with at least one clear reason." },
  },
  {
    id: "organise_answer",
    criterion: "topic_development",
    parts: ["A", "B", "C"],
    label: { he: "לארגן תשובה", en: "Organising an answer" },
    goal: { he: "לבנות תשובה עם פתיחה, שתיים או שלוש נקודות וסיום קצר.", en: "Build an answer with an opening, two or three points and a short ending." },
  },
  {
    id: "speak_long_enough",
    criterion: "topic_development",
    parts: ["A", "B", "C"],
    label: { he: "לדבר מספיק זמן", en: "Speaking long enough" },
    goal: { he: "להמשיך לדבר עד שאמרת את כל מה שרצית, בלי לעצור מוקדם.", en: "Keep speaking until you have said everything you wanted, without stopping early." },
  },
  {
    id: "present_project",
    criterion: "topic_development",
    parts: ["B"],
    label: { he: "להציג את הפרויקט", en: "Presenting the project" },
    goal: { he: "להסביר במה עוסק הפרויקט שלך ומה גילית בו, במילים שלך.", en: "Explain what your project is about and what you found, in your own words." },
  },
  {
    id: "reflect_on_project",
    criterion: "topic_development",
    parts: ["B"],
    label: { he: "לחשוב על התהליך", en: "Reflecting on the process" },
    goal: { he: "לספר מה למדת מהעבודה על הפרויקט ומה היית עושה אחרת.", en: "Tell what you learned from working on the project and what you would do differently." },
  },
  {
    id: "retell_clip",
    criterion: "topic_development",
    parts: ["C"],
    label: { he: "לספר מה קרה בסרטון", en: "Retelling the clip" },
    goal: { he: "לספר במילים שלך מה קורה בסרטון, לפי הסדר.", en: "Tell in your own words what happens in the clip, in order." },
  },
  {
    id: "interpret_clip",
    criterion: "topic_development",
    parts: ["C"],
    label: { he: "לפרש את הסרטון", en: "Interpreting the clip" },
    goal: { he: "להסביר מה המסר של הסרטון ולבסס את זה על משהו שראית או שמעת בו.", en: "Explain the message of the clip and base it on something you saw or heard in it." },
  },
  {
    id: "speak_fluently",
    criterion: "delivery",
    parts: ["A", "B", "C"],
    label: { he: "לדבר ברצף", en: "Speaking fluently" },
    goal: { he: "להמשיך משפט גם כשחסרה מילה: לתאר אותה במילים אחרות ולהתקדם.", en: "Keep a sentence going when a word is missing: describe it in other words and move on." },
  },
  {
    id: "speak_clearly",
    criterion: "delivery",
    parts: ["A", "B", "C"],
    label: { he: "לדבר ברור", en: "Speaking clearly" },
    goal: { he: "לדבר בקצב רגוע ולסיים כל משפט, כדי שיהיה קל להבין אותך.", en: "Speak at a calm pace and finish each sentence, so that you are easy to understand." },
  },
  {
    id: "use_varied_words",
    criterion: "vocabulary",
    parts: ["A", "B", "C"],
    label: { he: "לגוון באוצר מילים", en: "Using varied words" },
    goal: { he: "להחליף מילה שחוזרת הרבה במילה אחרת שמתאימה.", en: "Replace a word you repeat a lot with another word that fits." },
  },
  {
    id: "use_precise_words",
    criterion: "vocabulary",
    parts: ["A", "B", "C"],
    label: { he: "לבחור מילים מדויקות לנושא", en: "Choosing precise words for the topic" },
    goal: { he: "להשתמש בשלוש מילים שקשורות ישירות לנושא השאלה.", en: "Use three words that belong directly to the topic of the question." },
  },
  {
    id: "control_tenses",
    criterion: "language",
    parts: ["A", "B", "C"],
    label: { he: "לשלוט בזמנים", en: "Controlling tenses" },
    goal: { he: "לשמור על אותו זמן לאורך סיפור: עבר לעבר, הווה להווה.", en: "Keep one tense through a story: past for the past, present for the present." },
  },
  {
    id: "build_sentences",
    criterion: "language",
    parts: ["A", "B", "C"],
    label: { he: "לבנות משפטים מגוונים", en: "Building varied sentences" },
    goal: { he: "לחבר שני משפטים קצרים למשפט אחד עם because, although או so.", en: "Join two short sentences into one with because, although or so." },
  },
  {
    id: "basic_accuracy",
    criterion: "language",
    parts: ["A", "B", "C"],
    label: { he: "לדייק במבנים בסיסיים", en: "Getting basic structures right" },
    goal: { he: "לבדוק התאמה בין נושא לפועל במשפטים פשוטים, למשל she goes ולא she go.", en: "Check that subject and verb agree in simple sentences, for example she goes, not she go." },
  },
] as const satisfies readonly LearnerSkill[];

export type LearnerSkillId = (typeof LEARNER_SKILLS)[number]["id"];

const BY_ID = new Map<string, LearnerSkill>(LEARNER_SKILLS.map((s) => [s.id, s]));

export function isLearnerSkill(id: string): id is LearnerSkillId {
  return BY_ID.has(id);
}

export function learnerSkill(id: string): LearnerSkill | null {
  return BY_ID.get(id) ?? null;
}

export function skillsForPart(part: ExamPart): LearnerSkill[] {
  return LEARNER_SKILLS.filter((s) => (s.parts as readonly ExamPart[]).includes(part));
}

export function skillsForCriterion(criterion: CriterionKey): LearnerSkill[] {
  return LEARNER_SKILLS.filter((s) => s.criterion === criterion);
}

/** A session goal for a skill. Throws on an unknown skill: goals are never free text. */
export function goalFor(skill: string, secondary: string[] = []): SessionGoal {
  const found = BY_ID.get(skill);
  if (!found) throw new Error(`unknown learner skill: ${skill}`);
  return { skill: found.id, statement: found.goal, secondary: secondary.filter(isLearnerSkill) };
}
