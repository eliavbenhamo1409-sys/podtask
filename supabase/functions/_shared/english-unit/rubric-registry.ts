/**
 * The rubric registry: the official COBE rubrics as locked, versioned data.
 *
 * What is embedded and where it comes from (all from S1, the Winter - Summer
 * 2027 edition, updated 15-09-2026):
 *   weights          p.7 (four points), p.8 (five points)
 *   bands            p.7, p.8: 100-76, 75-55, 54-26, 25-0, per criterion
 *   descriptors      p.7, p.8, one per criterion, band and level
 *   deductions       p.3 and p.9, the same for both levels
 *
 * The descriptors here are OPERATIONAL PARAPHRASES written for this product.
 * They keep the official ladder of qualifiers (the words that separate one
 * band, and one level, from the next) and follow the official tables point
 * by point, but they are not the Ministry's wording and must never be shown
 * as such. `officialText` is the slot for the verbatim wording; it stays
 * null until someone entitled to supply it does (`wording` then becomes
 * "official" for that version).
 *
 * A version is immutable once published: a change in the official documents
 * means a new version id, never an edit. Evaluations store the version id.
 * Weights and bands are not configurable by teachers, admins or models.
 */
import type { BandKey, Citation, CefrLevel, CriterionKey, ProductDecision, UnitLevel } from "./types.ts";
import { BAND_KEYS, CRITERION_KEYS } from "./types.ts";

export interface BandRange {
  /** Inclusive, whole grades. */
  min: number;
  max: number;
}

export interface BandDescriptor {
  /** Paraphrase, one entry per bullet of the official cell. */
  points: readonly string[];
  /** Verbatim official wording when supplied by an authorised party. */
  officialText: string | null;
}

export interface RubricCriterion {
  key: CriterionKey;
  /** The criterion's name as the official table prints it. */
  officialName: string;
  weightPercent: number;
  descriptors: Readonly<Record<BandKey, BandDescriptor>>;
}

export interface LengthBracket {
  /** Whole seconds, inclusive. `maxSeconds: null` means no upper limit. */
  minSeconds: number;
  maxSeconds: number | null;
  /** Percentage taken off the grade given from ALL criteria. */
  deductionPercent: number;
}

export const ZERO_CONDITION_KEYS = [
  "foul_language",
  "empty_file",
  "unintelligible",
  "not_in_english",
  "under_minimum_length",
] as const;
export type ZeroConditionKey = (typeof ZERO_CONDITION_KEYS)[number];

export interface DeductionRules {
  /** A response with less speech than this scores 0 on all criteria (any part). */
  minimumResponseSeconds: number;
  /** Part B only. Brackets cover every whole second from 0 upwards. */
  partBLength: readonly LengthBracket[];
  /** Taken off Topic Development ONLY when exactly one question of the set was answered. */
  oneQuestionAnsweredTopicDevelopmentPercent: number;
  /** Conditions that give 0 for the entire section. */
  zeroConditions: readonly ZeroConditionKey[];
  citations: {
    minimumResponse: Citation;
    partBLength: Citation;
    questionsAnswered: Citation;
    zeroConditions: Citation;
    readingFromNotes: Citation;
    partCEligibility: Citation;
  };
}

export interface RubricNote {
  id: string;
  /** Paraphrase of an official note printed with the rubric. */
  note: string;
  citation: Citation;
}

export interface RubricVersion {
  id: string;
  level: UnitLevel;
  cefr: CefrLevel;
  /** The Ministry's questionnaire code for this exam. */
  examCode: string;
  edition: string;
  sourceId: string;
  sourcePage: number;
  /** Date printed on the source edition. */
  sourceUpdatedOn: string;
  status: "active" | "historical";
  wording: "paraphrase" | "official";
  bands: Readonly<Record<BandKey, BandRange>>;
  criteria: Readonly<Record<CriterionKey, RubricCriterion>>;
  deductions: DeductionRules;
  notes: readonly RubricNote[];
}

const S1 = "S1";

/** S1 p.7 and p.8: the same four ranges for every criterion at both levels. */
const BANDS_2027: Readonly<Record<BandKey, BandRange>> = {
  band_1: { min: 76, max: 100 },
  band_2: { min: 55, max: 75 },
  band_3: { min: 26, max: 54 },
  band_4: { min: 0, max: 25 },
};

/** S1 p.3 and p.9: "DEDUCTIONS for FOUR and FIVE points are the SAME". */
const DEDUCTIONS_2027: DeductionRules = {
  minimumResponseSeconds: 20,
  partBLength: [
    { minSeconds: 60, maxSeconds: null, deductionPercent: 0 },
    { minSeconds: 40, maxSeconds: 59, deductionPercent: 20 },
    { minSeconds: 20, maxSeconds: 39, deductionPercent: 50 },
    { minSeconds: 0, maxSeconds: 19, deductionPercent: 100 },
  ],
  oneQuestionAnsweredTopicDevelopmentPercent: 50,
  zeroConditions: ZERO_CONDITION_KEYS,
  citations: {
    minimumResponse: {
      sourceId: S1,
      page: 3,
      establishes: "A response of less than 20 seconds, in any part, receives 0 for all criteria (repeated on p.9).",
    },
    partBLength: {
      sourceId: S1,
      page: 9,
      establishes:
        "Part B only, taken off the grade given from all criteria: 1:00-2:00 nothing, 0:40-0:59 20%, 0:20-0:39 50%, below 0:20 100%.",
    },
    questionsAnswered: {
      sourceId: S1,
      page: 9,
      establishes: "All questions of the set answered: nothing. Only one question answered: 50% off the points given to Topic Development only.",
    },
    zeroConditions: {
      sourceId: S1,
      page: 9,
      establishes:
        "0 for the entire section: foul language, an empty file, unintelligible language, answers not in English (religious holidays and national celebrations excepted), under 20 seconds of speech.",
    },
    readingFromNotes: {
      sourceId: S1,
      page: 9,
      establishes: "Clearly reading from a page or notes is handled as suspected misconduct by the Ministry, not as a deduction.",
    },
    partCEligibility: {
      sourceId: S1,
      page: 3,
      establishes:
        "A student must answer at least one Part C question; with no recording for either, or a completely empty recording, there is no grade for the exam (repeated on p.9).",
    },
  },
};

const NOTES_2027 = (page: number): RubricNote[] => [
  {
    id: "compensation_strategies",
    note:
      "A response may use compensation strategies appropriately and effectively (fillers, set expressions, self-correction, substitution, paraphrasing, rephrasing, hesitation). They are part of natural speech, not faults.",
    citation: { sourceId: S1, page, establishes: "Note under the rubric; the strategies are listed in the general guidelines on p.3." },
  },
  {
    id: "part_c_based_on_clip",
    note:
      "In Part C the answer has to be based on what is said in the clip. Topic Development may be reduced for an answer that is inaccurate or not based on it.",
    citation: { sourceId: S1, page, establishes: "Note under the rubric." },
  },
];

function descriptor(points: string[]): BandDescriptor {
  return { points, officialText: null };
}

const FOUR_POINT_2027: RubricVersion = {
  id: "cobe-2027-4pt",
  level: 4,
  cefr: "B1",
  examCode: "016486",
  edition: "Winter - Summer 2027",
  sourceId: S1,
  sourcePage: 7,
  sourceUpdatedOn: "2026-09-15",
  status: "active",
  wording: "paraphrase",
  bands: BANDS_2027,
  criteria: {
    topic_development: {
      key: "topic_development",
      officialName: "Topic Development (Extended answers)",
      weightPercent: 60,
      descriptors: {
        band_1: descriptor([
          "Mostly relevant to the topic that was asked.",
          "Shows understanding of the key information, the questions and the prompts.",
          "Logical and well organized.",
          "Well developed: detailed explanations or examples support the answer.",
        ]),
        band_2: descriptor([
          "Partially relevant to the topic that was asked.",
          "Shows partial understanding of the key information, the questions and the prompts.",
          "Mostly logical and well organized.",
          "Mostly developed: some details, some explanations or examples support the answer.",
        ]),
        band_3: descriptor([
          "Minimally relevant to the topic that was asked.",
          "Shows minimal understanding of the key information, the questions and the prompts.",
          "Partially organized.",
          "Lacks details: too few or only limited explanations and examples to support the answer.",
        ]),
        band_4: descriptor([
          "Irrelevant to the topic.",
          "Shows a lack of understanding of the key information, the questions and the prompts.",
          "Lacks organization.",
          "Lacks details: no explanations and no examples.",
        ]),
      },
    },
    delivery: {
      key: "delivery",
      officialName: "Delivery (Clarity and Fluency)",
      weightPercent: 10,
      descriptors: {
        band_1: descriptor([
          "Mostly comprehensible: pace, intonation and word stress allow clear and easy comprehension.",
          "Some hesitations.",
        ]),
        band_2: descriptor([
          "Partially comprehensible: pace, intonation and word stress allow only partial comprehension.",
          "Many hesitations.",
        ]),
        band_3: descriptor([
          "Minimally comprehensible: pace, intonation and word stress make the speech difficult to comprehend.",
          "Mostly hesitant.",
        ]),
        band_4: descriptor([
          "Incomprehensible: pace, intonation and word stress are unintelligible.",
          "Extremely hesitant.",
        ]),
      },
    },
    vocabulary: {
      key: "vocabulary",
      officialName: "Vocabulary",
      weightPercent: 20,
      descriptors: {
        band_1: descriptor(["Mostly correct and varied use of appropriate words, chunks and expressions."]),
        band_2: descriptor(["Partially correct and mostly varied use of appropriate words, chunks and expressions."]),
        band_3: descriptor(["Minimally correct use, with some inappropriate use or repetition of words, chunks and expressions."]),
        band_4: descriptor(["Mostly incorrect and repetitive use of words, chunks and expressions."]),
      },
    },
    language: {
      key: "language",
      officialName: "Language",
      weightPercent: 10,
      descriptors: {
        band_1: descriptor([
          "Mostly correct use of appropriate language structures.",
          "English only, apart from religious holidays, national celebrations and culturally bound phrases.",
        ]),
        band_2: descriptor([
          "Partially correct use of appropriate language structures.",
          "English only, apart from religious holidays, national celebrations and culturally bound phrases.",
        ]),
        band_3: descriptor([
          "Minimal use of appropriate language structures, with many errors.",
          "Uses languages other than English beyond religious holidays, national celebrations and culturally bound phrases.",
        ]),
        band_4: descriptor(["Mostly incorrect use of language structures.", "Very limited use of English in answering the questions."]),
      },
    },
  },
  deductions: DEDUCTIONS_2027,
  notes: NOTES_2027(7),
};

const FIVE_POINT_2027: RubricVersion = {
  id: "cobe-2027-5pt",
  level: 5,
  cefr: "B2",
  examCode: "016586",
  edition: "Winter - Summer 2027",
  sourceId: S1,
  sourcePage: 8,
  sourceUpdatedOn: "2026-09-15",
  status: "active",
  wording: "paraphrase",
  bands: BANDS_2027,
  criteria: {
    topic_development: {
      key: "topic_development",
      officialName: "Topic Development (Extended answers)",
      weightPercent: 50,
      descriptors: {
        band_1: descriptor([
          "Relevant to the topic that was asked.",
          "Shows complete understanding of the key information, the questions and the prompts.",
          "Logical and well organized.",
          "Well developed and in depth: detailed explanations or examples support the answer.",
        ]),
        band_2: descriptor([
          "Mostly relevant to the topic that was asked.",
          "Shows understanding of the key information, the questions and the prompts for the most part.",
          "Mostly logical and well organized.",
          "Mostly developed, but lacking some detail, explanations or examples to support the answer.",
        ]),
        band_3: descriptor([
          "Partially relevant to the topic that was asked.",
          "Shows partial understanding of the key information, the questions and the prompts.",
          "Partially organized.",
          "Lacks development: little detail, or superficial explanations and examples.",
        ]),
        band_4: descriptor([
          "Irrelevant to the topic.",
          "Shows a lack of understanding of the key information, the questions and the prompts.",
          "Lacks organization.",
          "Lacks development: no depth, no explanations and no examples.",
        ]),
      },
    },
    delivery: {
      key: "delivery",
      officialName: "Delivery (Clarity and Fluency)",
      weightPercent: 15,
      descriptors: {
        band_1: descriptor([
          "Comprehensible: pace, intonation and word stress allow clear and easy comprehension.",
          "Almost no hesitations.",
        ]),
        band_2: descriptor([
          "Mostly comprehensible: pace, intonation and word stress allow clear and easy comprehension for the most part.",
          "Some hesitations.",
        ]),
        band_3: descriptor([
          "Partially comprehensible: pace, intonation and word stress make the speech difficult to comprehend.",
          "Many hesitations.",
        ]),
        band_4: descriptor(["Incomprehensible: pace, intonation and word stress are unintelligible.", "Mostly hesitant."]),
      },
    },
    vocabulary: {
      key: "vocabulary",
      officialName: "Vocabulary",
      weightPercent: 20,
      descriptors: {
        band_1: descriptor(["Correct and varied use of appropriate words, chunks and expressions."]),
        band_2: descriptor(["Mostly correct and mostly varied use of appropriate words, chunks and expressions."]),
        band_3: descriptor(["Partially correct use, with some inappropriate use or repetition of words, chunks and expressions."]),
        band_4: descriptor(["Mostly incorrect and repetitive use of words, chunks and expressions."]),
      },
    },
    language: {
      key: "language",
      officialName: "Language",
      weightPercent: 15,
      descriptors: {
        band_1: descriptor([
          "Correct use of appropriate language structures.",
          "English only, apart from religious holidays and national celebrations.",
        ]),
        band_2: descriptor([
          "Mostly correct use of appropriate language structures.",
          "English only, apart from religious holidays and national celebrations.",
        ]),
        band_3: descriptor([
          "Partial use of appropriate language structures, with many errors.",
          "English only, apart from religious holidays and national celebrations.",
        ]),
        band_4: descriptor([
          "Mostly incorrect use of language structures.",
          "Uses languages other than English beyond religious holidays and national celebrations.",
        ]),
      },
    },
  },
  deductions: DEDUCTIONS_2027,
  notes: NOTES_2027(8),
};

export const RUBRIC_VERSIONS: readonly RubricVersion[] = [FOUR_POINT_2027, FIVE_POINT_2027];

/**
 * What the superseded 2021 edition (S6) said differently. Kept so that
 * nobody "corrects" the registry back to numbers found in an old PDF.
 * Not a rubric version: nothing can be scored with it.
 */
export const SUPERSEDED_2021_DIFFERENCES: ReadonlyArray<{ topic: string; then: string; now: string; citation: Citation }> = [
  {
    topic: "Bands",
    then: "100-76, 75-51, 50-26, 25-0",
    now: "100-76, 75-55, 54-26, 25-0",
    citation: { sourceId: "S6", page: 8 },
  },
  {
    topic: "Part B length table",
    then: "0:50-1:00 5%, 0:40-0:49 10%, 0:16-0:39 20%, below 0:15 100%",
    now: "0:40-0:59 20%, 0:20-0:39 50%, below 0:20 100%",
    citation: { sourceId: "S6", page: 9 },
  },
  {
    topic: "Number of recorded files per answer",
    then: "3-5 files 50%, 6-8 files 75%, more than 8 files 100%",
    now: "No deduction exists: the exam software prevents a third file; two files are allowed (S1 p.10)",
    citation: { sourceId: "S6", page: 10 },
  },
  {
    topic: "Minimum length in Parts A and C",
    then: "No minimum time",
    now: "Under 20 seconds scores 0 in any part (S1 p.3)",
    citation: { sourceId: "S6", page: 9 },
  },
];

/**
 * Decisions taken where S1 is silent. None of them moves a score in a way
 * the official tables do not; each is listed in SCORING-RULES.md.
 */
export const SCORING_PRODUCT_DECISIONS: readonly ProductDecision[] = [
  {
    id: "length_whole_seconds",
    decision: "A response length is cut down to whole seconds before it is compared with the official brackets (39.9 s counts as 0:39).",
    reason: "The official table is written in minutes and seconds as a clock shows them.",
    needsConfirmation: true,
  },
  {
    id: "length_is_speech_span",
    decision:
      "Response length is measured inside the recording, from the first speech to the last, pauses in between included. Session time and silence before or after the answer never count.",
    reason:
      "S1 speaks of the length of the student's answer and of seconds of speech without defining how silence is counted; a rater hears the answer, not the session.",
    needsConfirmation: true,
  },
  {
    id: "part_b_over_two_minutes",
    decision: "A Part B answer longer than two minutes gets no deduction.",
    reason: "The table gives full points for 1:00-2:00 and says nothing above it; inventing a penalty is not allowed.",
    needsConfirmation: true,
  },
  {
    id: "response_is_the_graded_unit",
    decision: "\"Section\" in the zero rules and \"part\" in the 20-second rule are applied per recorded response: A, B, C set 1 and C set 2 separately.",
    reason: "Each of the four responses is graded on the rubric on its own (S8) and the two Part C sets are recorded separately.",
    needsConfirmation: true,
  },
  {
    id: "no_rounding_in_engine",
    decision: "The engine keeps full precision. Whole numbers are a display choice of this product (half rounds up).",
    reason: "No official rounding rule exists; the official calculator shows values such as 88.375.",
    needsConfirmation: false,
  },
  {
    id: "no_deduction_for_zero_questions",
    decision: "An answer that addresses none of the set's questions gets no extra deduction; its Topic Development grade already says so.",
    reason: "The official table has rows for all questions and for only one question, nothing else.",
    needsConfirmation: true,
  },
  {
    id: "model_judged_zero_needs_human",
    decision:
      "Foul language, unintelligible speech and answers not in English never zero a response automatically: the engine reports them as proposed and a person confirms.",
    reason: "A bad recording or a transcription failure looks the same to a model; a zero must not come from a technical fault.",
    needsConfirmation: false,
  },
];

/** One active rubric per level, and unique ids: checked once, when the module loads. */
function assertRegistry(versions: readonly RubricVersion[]): void {
  const ids = new Set<string>();
  const active = new Set<number>();
  for (const version of versions) {
    if (ids.has(version.id)) throw new Error(`rubric id used twice: ${version.id}`);
    ids.add(version.id);
    if (version.status !== "active") continue;
    if (active.has(version.level)) throw new Error(`two active rubrics for level ${version.level}`);
    active.add(version.level);
  }
}
assertRegistry(RUBRIC_VERSIONS);

export function getRubric(id: string): RubricVersion {
  const found = RUBRIC_VERSIONS.find((r) => r.id === id);
  if (!found) throw new Error(`unknown rubric version: ${id}`);
  return found;
}

/** The rubric a new evaluation uses for a level. Throws for a level with no active rubric (3 points, BOOST). */
export function activeRubric(level: number): RubricVersion {
  const found = RUBRIC_VERSIONS.find((r) => r.level === level && r.status === "active");
  if (!found) throw new Error(`no active rubric for level ${level}`);
  return found;
}

export function hasActiveRubric(level: number): boolean {
  return RUBRIC_VERSIONS.some((r) => r.level === level && r.status === "active");
}

/** The band a whole grade falls in. Bands are defined on whole grades only. */
export function bandForScore(rubric: RubricVersion, score: number): BandKey {
  if (!Number.isInteger(score) || score < 0 || score > 100) {
    throw new Error(`a criterion grade is a whole number from 0 to 100, got ${score}`);
  }
  for (const key of BAND_KEYS) {
    const range = rubric.bands[key];
    if (score >= range.min && score <= range.max) return key;
  }
  throw new Error(`rubric ${rubric.id} has no band for ${score}`);
}

/**
 * Structural checks a rubric version must pass before anything is scored
 * with it. Returns the problems found; an empty list means it is sound.
 */
export function validateRubric(rubric: RubricVersion): string[] {
  const problems: string[] = [];
  const weightSum = CRITERION_KEYS.reduce((sum, key) => sum + rubric.criteria[key].weightPercent, 0);
  if (weightSum !== 100) problems.push(`weights sum to ${weightSum}, not 100`);
  for (const key of CRITERION_KEYS) {
    const criterion = rubric.criteria[key];
    if (criterion.key !== key) problems.push(`criterion ${key} is filed under the wrong key`);
    if (!Number.isInteger(criterion.weightPercent) || criterion.weightPercent <= 0) problems.push(`criterion ${key} has a bad weight`);
    for (const band of BAND_KEYS) {
      if (!criterion.descriptors[band] || criterion.descriptors[band].points.length === 0) {
        problems.push(`criterion ${key} has no descriptor for ${band}`);
      }
    }
  }
  // The bands must cover 0..100 exactly once.
  const seen = new Array<number>(101).fill(0);
  for (const band of BAND_KEYS) {
    const { min, max } = rubric.bands[band];
    for (let s = min; s <= max; s++) seen[s] += 1;
  }
  if (seen.some((n) => n !== 1)) problems.push("bands do not cover 0..100 exactly once");
  // The Part B brackets must cover every whole second from 0 upwards exactly once.
  const brackets = [...rubric.deductions.partBLength].sort((a, b) => a.minSeconds - b.minSeconds);
  let next = 0;
  for (const bracket of brackets) {
    if (bracket.minSeconds !== next) problems.push(`Part B length brackets leave a gap or overlap at ${next}s`);
    if (bracket.maxSeconds === null) {
      next = Number.POSITIVE_INFINITY;
    } else {
      next = bracket.maxSeconds + 1;
    }
    if (bracket.deductionPercent < 0 || bracket.deductionPercent > 100) problems.push("a length deduction is outside 0..100");
  }
  if (next !== Number.POSITIVE_INFINITY) problems.push("Part B length brackets have no open upper bracket");
  if (rubric.wording === "official") {
    for (const key of CRITERION_KEYS) {
      for (const band of BAND_KEYS) {
        if (!rubric.criteria[key].descriptors[band].officialText) problems.push(`wording is official but ${key}/${band} has no official text`);
      }
    }
  }
  return problems;
}
