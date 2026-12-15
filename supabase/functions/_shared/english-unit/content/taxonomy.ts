/**
 * The taxonomy of the practice question bank for Part A (personal
 * response) and Part B (the project): the topic domains a set belongs to,
 * the skills a question can ask for, what each level emphasises, and the
 * small pieces every built-in set is made with.
 *
 * What is official and what is ours:
 * - The "possible topics" lists are the ones the Table of Specifications
 *   prints (S1 p.4 for Part A, p.5 for Part B). They are kept here as
 *   labels so that every domain can say which of them it covers.
 * - The domains, the skill tags and the level emphasis are product
 *   decisions: a way to organise practice. None of them is an exam rule and
 *   none of them affects a score.
 *
 * Runtime-neutral: no imports outside `_shared/`, explicit `.ts`, no enums.
 */
import type { AnswerKey, EuQuestionSetRow, ExpectedElement, QuestionSkill, QuestionSupport } from "../tables.ts";
import type { CefrLevel, Citation, LocalizedText, UnitLevel } from "../types.ts";
import { draftSetKeywords } from "./keywords.ts";

/** The parts this bank covers. Part C sets belong to a video and live next to it. */
export type BankPart = "A" | "B";

/* ------------------------------------------------------------------ */
/* The official topic lists                                            */
/* ------------------------------------------------------------------ */

/** The "possible topics" of Part A, as printed in the Table of Specifications. */
export const OFFICIAL_PART_A_TOPICS = [
  "Advertising",
  "Animals",
  "Education",
  "Fame and celebrities",
  "Favorite Books and Movies",
  "Food",
  "Free time activities",
  "Friendship",
  "Future plans",
  "Games",
  "Health",
  "Hobbies and habits / routines",
  "Holidays and customs",
  "Hometown",
  "Languages",
  "Music",
  "Personal Belongings",
  "Personal Strengths and Weaknesses",
  "Professional Ambitions",
  "Reflection on Personal Experiences",
  "Respect",
  "Role models",
  "School",
  "Sports",
  "Suggesting Individual/ Community Change",
  "Technology",
  "Transportation",
  "Vacations",
  "Volunteering",
] as const;

/** The "possible topics" of Part B, as printed in the Table of Specifications. */
export const OFFICIAL_PART_B_TOPICS = [
  "Topic and reason for choice",
  "What was learned",
  "What they wanted to learn",
  "Learning skills improved",
  "Interesting facts learned",
  "Surprising information",
  "Future use of information",
  "Redoing it if opportunity arose",
  "Topic related to literary piece",
  "How the project influenced them",
  "How the project helped them understand the literary text better",
  "Reflections on: Challenges of the work",
  "Reflections on: Teamwork vs. individual work",
  "Reflections on: Finding information on the topic",
  "Reflections on: Writing up their project",
  "Reflections on: Learning and language skills",
  "Reflections on: Personal achievement and feeling",
] as const;

export type OfficialPartATopic = (typeof OFFICIAL_PART_A_TOPICS)[number];
export type OfficialPartBTopic = (typeof OFFICIAL_PART_B_TOPICS)[number];

export const OFFICIAL_TOPICS_CITATION: Readonly<Record<BankPart, Citation>> = {
  A: { sourceId: "S1", page: 4, establishes: "The \"possible topics\" column of the Part A row of the Table of Specifications." },
  B: { sourceId: "S1", page: 5, establishes: "The \"possible topics\" column of the Part B row of the Table of Specifications." },
};

/**
 * Official Part B topics the generic bank leaves out on purpose: they only
 * fit a bridging project built on a literary text, and a set has to work
 * for any project.
 */
export const PART_B_TOPICS_NOT_IN_GENERIC_BANK: readonly OfficialPartBTopic[] = [
  "Topic related to literary piece",
  "How the project helped them understand the literary text better",
];

/* ------------------------------------------------------------------ */
/* Domains                                                             */
/* ------------------------------------------------------------------ */

export interface TopicDomain {
  /** The value of a set's `topic`, and the middle segment of its key. */
  id: string;
  part: BankPart;
  name: LocalizedText;
  /** One line, in our words. */
  description: string;
  /** The official "possible topics" this domain covers, as printed. */
  officialTopics: readonly string[];
}

/** Part A: the areas of a teenager's life a personal question can be about. */
export const PART_A_DOMAINS: readonly TopicDomain[] = [
  {
    id: "school",
    part: "A",
    name: { en: "School and learning", he: "בית הספר ולמידה" },
    description: "Lessons, homework, tests, and learning that happens outside the classroom.",
    officialTopics: ["Education", "School"],
  },
  {
    id: "friends",
    part: "A",
    name: { en: "Friends and social life", he: "חברים וחיי חברה" },
    description: "Making friends, time together, what a good friend is, getting along, respect.",
    officialTopics: ["Friendship", "Respect"],
  },
  {
    id: "family",
    part: "A",
    name: { en: "Family and home", he: "משפחה ובית" },
    description: "Life at home: helping out, food, celebrations and special days, time together.",
    officialTopics: ["Food", "Holidays and customs"],
  },
  {
    id: "free-time",
    part: "A",
    name: { en: "Free time and hobbies", he: "פנאי ותחביבים" },
    description: "Weekends, things done for fun, games, learning a new skill.",
    officialTopics: ["Free time activities", "Games", "Hobbies and habits / routines"],
  },
  {
    id: "technology",
    part: "A",
    name: { en: "Technology and media", he: "טכנולוגיה ומדיה" },
    description: "Phones, apps, social media, advertising, and technology as a tool for studying.",
    officialTopics: ["Technology", "Advertising"],
  },
  {
    id: "community",
    part: "A",
    name: { en: "Community and volunteering", he: "קהילה והתנדבות" },
    description: "Helping others, the place where one lives, groups for young people, changing something for the better.",
    officialTopics: ["Volunteering", "Suggesting Individual/ Community Change", "Hometown"],
  },
  {
    id: "future",
    part: "A",
    name: { en: "Future plans and work", he: "תוכניות לעתיד ועבודה" },
    description: "Goals for the future, jobs, choosing a career, teenagers who work.",
    officialTopics: ["Future plans", "Professional Ambitions"],
  },
  {
    id: "health",
    part: "A",
    name: { en: "Health and sport", he: "בריאות וספורט" },
    description: "Sport and exercise, playing and watching, healthy habits.",
    officialTopics: ["Health", "Sports"],
  },
  {
    id: "places",
    part: "A",
    name: { en: "Places and travel", he: "מקומות וטיולים" },
    description: "Places worth visiting, trips, where people live, getting around.",
    officialTopics: ["Vacations", "Transportation"],
  },
  {
    id: "culture",
    part: "A",
    name: { en: "Culture: music, films, books and languages", he: "תרבות: מוזיקה, סרטים, ספרים ושפות" },
    description: "Music, things to watch and read, famous people, languages.",
    officialTopics: ["Music", "Favorite Books and Movies", "Fame and celebrities", "Languages"],
  },
  {
    id: "environment",
    part: "A",
    name: { en: "The environment and animals", he: "סביבה ובעלי חיים" },
    description: "Nature, pets and other animals, everyday choices that affect the environment, waste.",
    officialTopics: ["Animals"],
  },
  {
    id: "growth",
    part: "A",
    name: { en: "Personal growth and habits", he: "התפתחות אישית והרגלים" },
    description: "Strengths, routines, role models, getting through something hard, the things people own.",
    officialTopics: ["Personal Strengths and Weaknesses", "Reflection on Personal Experiences", "Role models", "Personal Belongings"],
  },
];

/** Part B: the sides of a project the second question of a set can turn to. */
export const PART_B_DOMAINS: readonly TopicDomain[] = [
  {
    id: "choice",
    part: "B",
    name: { en: "The topic and why it was chosen", he: "הנושא והבחירה בו" },
    description: "What drew the student to the topic, and whether they would choose it again.",
    officialTopics: ["Topic and reason for choice", "What they wanted to learn", "Redoing it if opportunity arose"],
  },
  {
    id: "process",
    part: "B",
    name: { en: "The process and the sources", he: "תהליך העבודה והמקורות" },
    description: "How information was found and how the project was planned and written.",
    officialTopics: ["Reflections on: Finding information on the topic", "Reflections on: Writing up their project"],
  },
  {
    id: "findings",
    part: "B",
    name: { en: "Findings and conclusions", he: "הממצאים והמסקנות" },
    description: "The most important thing found out, and what was surprising.",
    officialTopics: ["Interesting facts learned", "Surprising information"],
  },
  {
    id: "challenges",
    part: "B",
    name: { en: "Difficulties and how they were handled", he: "קשיים והתמודדות" },
    description: "The hardest part of the work, and working alone or with others.",
    officialTopics: ["Reflections on: Challenges of the work", "Reflections on: Teamwork vs. individual work"],
  },
  {
    id: "learning",
    part: "B",
    name: { en: "What was learned", he: "מה נלמד בעבודה" },
    description: "Skills that improved, and how the understanding of the topic changed.",
    officialTopics: ["What was learned", "Learning skills improved", "Reflections on: Learning and language skills"],
  },
  {
    id: "reflection",
    part: "B",
    name: { en: "Opinion and reflection", he: "מבט אישי על העבודה" },
    description: "What the student is proud of, and how the project influenced them.",
    officialTopics: ["How the project influenced them", "Reflections on: Personal achievement and feeling"],
  },
  {
    id: "next",
    part: "B",
    name: { en: "Recommendations and what comes next", he: "המלצות והמשך" },
    description: "Where the learning could be useful later, and what the student would add with more time.",
    officialTopics: ["Future use of information"],
  },
];

export const TOPIC_DOMAINS: readonly TopicDomain[] = [...PART_A_DOMAINS, ...PART_B_DOMAINS];

export function domainsFor(part: BankPart): readonly TopicDomain[] {
  return part === "A" ? PART_A_DOMAINS : PART_B_DOMAINS;
}

export function getDomain(part: BankPart, id: string): TopicDomain | null {
  return domainsFor(part).find((d) => d.id === id) ?? null;
}

/* ------------------------------------------------------------------ */
/* Skills and levels                                                   */
/* ------------------------------------------------------------------ */

/** The skills a Part A or Part B question can ask for. The two remaining tags belong to Part C. */
export const BANK_SKILLS = [
  "description",
  "explanation",
  "opinion",
  "justification",
  "comparison",
  "reflection",
  "examples",
  "future_planning",
] as const satisfies readonly QuestionSkill[];
export type BankSkill = (typeof BANK_SKILLS)[number];

export const SKILL_GUIDE: Readonly<Record<BankSkill, { name: LocalizedText; asks: string }>> = {
  description: { name: { en: "Description", he: "תיאור" }, asks: "Say what something is like, what happened, or what someone does." },
  explanation: { name: { en: "Explanation", he: "הסבר" }, asks: "Say why or how." },
  opinion: { name: { en: "Opinion", he: "הבעת דעה" }, asks: "Take a position." },
  justification: { name: { en: "Justification", he: "נימוק" }, asks: "Support a position with reasons that weigh the question." },
  comparison: { name: { en: "Comparison", he: "השוואה" }, asks: "Set two things side by side and say how they differ." },
  reflection: { name: { en: "Reflection", he: "רפלקציה" }, asks: "Look back at an experience and say what it meant or taught." },
  examples: { name: { en: "Examples", he: "דוגמאות" }, asks: "Give one or more specific instances." },
  future_planning: { name: { en: "Future planning", he: "תכנון לעתיד" }, asks: "Talk about plans, intentions and what could be." },
};

/**
 * What items written for a level lean on. A set for both levels is written
 * so that a B1 speaker can answer it fully and a B2 speaker has room to go
 * further. The level is never a cap: the rubric of the student's level
 * judges the answer, not the wording of the question.
 */
export const LEVEL_PROFILE: Readonly<Record<UnitLevel, { cefr: CefrLevel; emphasis: readonly BankSkill[]; itemsLookLike: string }>> = {
  4: {
    cefr: "B1",
    emphasis: ["description", "explanation", "examples", "opinion"],
    itemsLookLike:
      "Concrete and familiar: the student's own day, places, people and likes. Questions ask to describe, to explain why, to give an example, and for a simple opinion.",
  },
  5: {
    cefr: "B2",
    emphasis: ["justification", "comparison", "reflection", "future_planning"],
    itemsLookLike:
      "Still about familiar life, with more to weigh: two sides of an issue, a comparison, a reason for a choice, a look back at an experience, a hypothetical.",
  },
};

/**
 * How many non-sensitive sets a domain needs at each level. Part A: two,
 * because the exam offers a choice of two sets and practice in one domain
 * should be able to do the same. Part B: one, because one set is asked.
 */
export const BANK_COVERAGE: Readonly<Record<BankPart, { nonSensitiveSetsPerTopicAndLevel: number }>> = {
  A: { nonSensitiveSetsPerTopicAndLevel: 2 },
  B: { nonSensitiveSetsPerTopicAndLevel: 1 },
};

/* ------------------------------------------------------------------ */
/* Building the built-in sets                                          */
/* ------------------------------------------------------------------ */

/** The date every built-in set of content version 1 carries. */
export const BUILTIN_CONTENT_DATE = "2026-12-07T00:00:00.000Z";

const BUILTIN_ID_PREFIX: Readonly<Record<BankPart, string>> = {
  A: "e0a00000-0000-4000-a000-",
  B: "e0b00000-0000-4000-a000-",
};

/**
 * The fixed id of a built-in set: its number in file order (1-based) as
 * twelve hex digits after the part's prefix. Never random, so a database
 * and the code agree on which row is which.
 */
export function builtinSetId(part: BankPart, n: number): string {
  if (!Number.isInteger(n) || n < 1) throw new Error(`builtinSetId: ${n} is not a set number`);
  return BUILTIN_ID_PREFIX[part] + n.toString(16).padStart(12, "0");
}

/** Added to the evaluator guidance of every sensitive set. */
export const SENSITIVE_TOPIC_GUIDANCE =
  "This topic can be personal. An answer in general terms, or about people the student only knows of, is a full answer.";

/** What an author writes for one set. Everything else about the row is the same for all built-in sets. */
export interface SetDraft {
  /** "a.school.homework-load": part, domain id, a short name. */
  key: string;
  levels: UnitLevel[];
  skills: BankSkill[];
  sensitive?: boolean;
  intro: string;
  questions: [string, string];
  /** The on-screen keywords of each question. Left out, they are drafted from the question's own words (`keywords.ts`). */
  keywords?: [string[], string[]];
  /** What a full answer to each question includes, as ideas. */
  expected: [ExpectedElement[], ExpectedElement[]];
  /** One note for the evaluator per question. */
  notes: [string, string];
  /** Evaluator guidance for this set only, after the guidance common to the part. */
  guidance?: string[];
  support: QuestionSupport;
  /**
   * After the first release only. A set whose wording changes is not edited
   * in place: the old draft gets `retired: true` and the new wording is
   * added at the end of the file with the same key and the next `version`.
   */
  version?: number;
  /** A set that is no longer offered. It keeps its place and its id, and its row is `disabled`. */
  retired?: boolean;
  /** When the set was added, for sets added after content version 1 (an ISO time). */
  added?: string;
}

/**
 * One expected element of a personal answer. In Parts A and B nothing has a
 * "right content", so every element is open: any reasoned way of meeting
 * the idea counts, and the alternatives name a few of them.
 */
export function idea(id: string, element: string, ...alternatives: string[]): ExpectedElement {
  return { id, element, alternatives, open: true };
}

/**
 * Turns drafts into rows. Ids follow file order, so new sets are added at
 * the end and no draft is ever moved or removed. Every row is an AI draft:
 * a person's review is recorded in the database, never in this file.
 */
export function defineBuiltinSets(part: BankPart, commonGuidance: readonly string[], drafts: readonly SetDraft[]): EuQuestionSetRow[] {
  return drafts.map((draft, index): EuQuestionSetRow => {
    const answerKey: AnswerKey = {
      questions: [
        { expected: draft.expected[0], notes: draft.notes[0] },
        { expected: draft.expected[1], notes: draft.notes[1] },
      ],
      guidance: [...commonGuidance, ...(draft.sensitive ? [SENSITIVE_TOPIC_GUIDANCE] : []), ...(draft.guidance ?? [])],
    };
    const date = draft.added ?? BUILTIN_CONTENT_DATE;
    return {
      id: builtinSetId(part, index + 1),
      key: draft.key,
      part,
      set_no: null,
      video_id: null,
      levels: [...draft.levels],
      topic: draft.key.split(".")[1] ?? "",
      skills: [...draft.skills],
      intro: draft.intro,
      questions: [draft.questions[0], draft.questions[1]],
      keywords: draft.keywords ?? draftSetKeywords(draft.questions),
      answer_key: answerKey,
      support: draft.support,
      sensitive: draft.sensitive === true,
      bank: "practice",
      origin: "builtin",
      review_status: "ai_draft",
      publication_status: draft.retired ? "disabled" : "published",
      content_version: draft.version ?? 1,
      created_by: null,
      reviewed_by: null,
      reviewed_at: null,
      created_at: date,
      updated_at: date,
    };
  });
}

/* ------------------------------------------------------------------ */
/* Choosing sets                                                       */
/* ------------------------------------------------------------------ */

export interface SetQuery {
  part: BankPart;
  level: UnitLevel;
  /** A domain id. Omit for every domain. */
  topic?: string;
  /** False leaves sensitive sets out. Default true. */
  includeSensitive?: boolean;
}

/** The sets of a part that a student of a level can be given. Works on any rows, built-in or from the database. */
export function setsFor(rows: readonly EuQuestionSetRow[], query: SetQuery): EuQuestionSetRow[] {
  return rows.filter(
    (row) =>
      row.part === query.part &&
      row.levels.includes(query.level) &&
      (query.topic === undefined || row.topic === query.topic) &&
      (query.includeSensitive !== false || !row.sensitive),
  );
}

/**
 * Sets a student can be given instead of `set`: the same part and level,
 * never sensitive, the same domain first and the other domains after it.
 */
export function nonSensitiveAlternatives(rows: readonly EuQuestionSetRow[], set: EuQuestionSetRow, level: UnitLevel): EuQuestionSetRow[] {
  const pool = rows.filter((row) => row.id !== set.id && row.part === set.part && !row.sensitive && row.levels.includes(level));
  return [...pool.filter((row) => row.topic === set.topic), ...pool.filter((row) => row.topic !== set.topic)];
}
