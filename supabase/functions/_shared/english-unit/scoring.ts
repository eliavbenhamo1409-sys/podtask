/**
 * The deterministic scoring engine.
 *
 * A model (or a teacher) supplies, per response, four criterion grades out
 * of 100 and a few facts about the recording. Everything else is computed
 * here, by code, from the rubric registry: weights, the response grade, the
 * official deductions, the exam total. No model output can change a weight,
 * a band or a deduction, and no number is produced when a fact is missing.
 *
 * Arithmetic (S1 p.3, p.7-9; the Ministry's calculator S8 agrees):
 *   response = sum over criteria of weight% x grade / 100
 *   only one question of the set answered: Topic Development x 0.5
 *   Part B only: response x (1 - length deduction%)
 *   under 20 seconds of speech, or a confirmed zero condition: 0
 *   exam = mean of the four responses (25 points each)
 *
 * Statuses of a response:
 *   scored        a number, from the rubric and the official deductions
 *   zero          an official zero rule applied; the reason is listed
 *   not_assessed  nothing to assess through no fault of the student
 *                 (technical failure, content unavailable). Never a zero.
 *   needs_review  a fact is missing or a model proposed a zero: a person
 *                 decides. Never an automatic number.
 *
 * All sums are kept as whole numbers over a common denominator and divided
 * once, so 39 s of an answer costs exactly what the table says.
 */
import { bandForScore, type RubricVersion, type ZeroConditionKey } from "./rubric-registry.ts";
import { CRITERION_KEYS, PART_OF_RESPONSE, RESPONSE_KEYS, type BandKey, type Citation, type CriterionKey, type ResponseKey } from "./types.ts";

/** Points one response is worth in the exam (S1 p.4-6: Part A 25, Part B 25, Part C 50 as two sets of 25, the split printed under the table on p.6). */
export const RESPONSE_POINTS = 25;
/** Sets hold two questions (S1 p.3). The one-question deduction is defined for that shape only. */
export const QUESTIONS_PER_SET = 2;

export type ResponseAvailability =
  /** A recording exists and can be assessed. */
  | "recorded"
  /** The student gave no answer: no recording, or nothing in it, with working equipment. */
  | "missing"
  /** Microphone, network, storage or transcription failed. Not the student's doing. */
  | "technical_failure"
  /** The question, clip or player was not available. Not the student's doing. */
  | "content_unavailable";

export interface ResponseInput {
  response: ResponseKey;
  availability: ResponseAvailability;
  /**
   * Length of the answer in seconds, measured in the recording from the
   * first speech to the last. Never the session length. Null when unknown.
   */
  lengthSeconds: number | null;
  /** How far off the measured length may be, in seconds. */
  lengthUncertaintySeconds?: number;
  /** How many of the set's two questions the answer addressed. Null when undecided. */
  questionsAnswered: number | null;
  /** Whole grades 0..100. Null for a criterion that could not be assessed. */
  criteria: Record<CriterionKey, number | null>;
  /** Zero conditions a person confirmed, or that are objective (`empty_file`). */
  confirmedZeroConditions?: ZeroConditionKey[];
  /** Zero conditions a model suspects. They send the response to review, they never zero it. */
  proposedZeroConditions?: ZeroConditionKey[];
  /** Other reasons the caller wants a person to look (free codes, kept as given). */
  reviewFlags?: string[];
}

export type ResponseStatus = "scored" | "zero" | "not_assessed" | "needs_review";

export interface AppliedDeduction {
  rule: "one_question_answered" | "part_b_length";
  /** What the percentage is taken from. */
  scope: "topic_development" | "all_criteria";
  percent: number;
  detail: string;
  citation: Citation;
}

export interface CriterionResult {
  /** The grade as given, before any deduction. */
  score: number | null;
  band: BandKey | null;
  weightPercent: number;
  /** Contribution to the response grade after criterion-level deductions (0..weight). */
  contribution: number | null;
}

export interface ResponseScore {
  response: ResponseKey;
  rubricId: string;
  status: ResponseStatus;
  criteria: Record<CriterionKey, CriterionResult>;
  /** The weighted grade before any deduction, 0..100. */
  weighted: number | null;
  deductions: AppliedDeduction[];
  /** The response grade, 0..100, full precision. */
  final: number | null;
  /** `final` expressed in exam points, 0..25. */
  points: number | null;
  maxPoints: number;
  /** Why a zero was given (official conditions only). */
  zeroReasons: ZeroConditionKey[];
  zeroCitation: Citation | null;
  /** Why no number was produced, or why a person should look at a produced one. */
  reviewFlags: string[];
  /** Notes that do not change the score. */
  notes: string[];
}

const EMPTY_CRITERIA = (rubric: RubricVersion): Record<CriterionKey, CriterionResult> => {
  const out = {} as Record<CriterionKey, CriterionResult>;
  for (const key of CRITERION_KEYS) {
    out[key] = { score: null, band: null, weightPercent: rubric.criteria[key].weightPercent, contribution: null };
  }
  return out;
};

function assertGrade(key: string, value: number): void {
  if (!Number.isInteger(value) || value < 0 || value > 100) {
    throw new Error(`criterion ${key}: a grade is a whole number from 0 to 100, got ${value}`);
  }
}

/** Whole seconds, as a clock shows them (product decision `length_whole_seconds`). */
export function wholeSeconds(lengthSeconds: number): number {
  if (!Number.isFinite(lengthSeconds) || lengthSeconds < 0) throw new Error(`bad response length: ${lengthSeconds}`);
  return Math.floor(lengthSeconds + 1e-9);
}

/** The Part B length deduction for a length in whole seconds. */
export function partBLengthDeduction(rubric: RubricVersion, seconds: number): number {
  const whole = wholeSeconds(seconds);
  for (const bracket of rubric.deductions.partBLength) {
    if (whole >= bracket.minSeconds && (bracket.maxSeconds === null || whole <= bracket.maxSeconds)) {
      return bracket.deductionPercent;
    }
  }
  throw new Error(`rubric ${rubric.id} has no Part B bracket for ${whole}s`);
}

/** The thresholds at which the outcome of a length changes for this response. */
function lengthThresholds(rubric: RubricVersion, response: ResponseKey): number[] {
  const thresholds = new Set<number>([rubric.deductions.minimumResponseSeconds]);
  if (PART_OF_RESPONSE[response] === "B") {
    for (const bracket of rubric.deductions.partBLength) if (bracket.minSeconds > 0) thresholds.add(bracket.minSeconds);
  }
  return [...thresholds].sort((a, b) => a - b);
}

function zeroScore(
  rubric: RubricVersion,
  input: ResponseInput,
  reasons: ZeroConditionKey[],
  citation: Citation,
  notes: string[],
): ResponseScore {
  const criteria = EMPTY_CRITERIA(rubric);
  for (const key of CRITERION_KEYS) {
    criteria[key] = { score: 0, band: bandForScore(rubric, 0), weightPercent: rubric.criteria[key].weightPercent, contribution: 0 };
  }
  return {
    response: input.response,
    rubricId: rubric.id,
    status: "zero",
    criteria,
    weighted: 0,
    deductions: [],
    final: 0,
    points: 0,
    maxPoints: RESPONSE_POINTS,
    zeroReasons: reasons,
    zeroCitation: citation,
    reviewFlags: [...(input.reviewFlags ?? [])],
    notes,
  };
}

function withoutNumber(
  rubric: RubricVersion,
  input: ResponseInput,
  status: "not_assessed" | "needs_review",
  flags: string[],
  criteria?: Record<CriterionKey, CriterionResult>,
): ResponseScore {
  return {
    response: input.response,
    rubricId: rubric.id,
    status,
    criteria: criteria ?? EMPTY_CRITERIA(rubric),
    weighted: null,
    deductions: [],
    final: null,
    points: null,
    maxPoints: RESPONSE_POINTS,
    zeroReasons: [],
    zeroCitation: null,
    reviewFlags: [...new Set([...flags, ...(input.reviewFlags ?? [])])],
    notes: [],
  };
}

export function scoreResponse(rubric: RubricVersion, input: ResponseInput): ResponseScore {
  const rules = rubric.deductions;
  const part = PART_OF_RESPONSE[input.response];

  // 1. Nothing to assess, and not because of the student: never a zero.
  if (input.availability === "technical_failure" || input.availability === "content_unavailable") {
    return withoutNumber(rubric, input, "not_assessed", [input.availability]);
  }

  // 2. No answer at all: the official "empty file" zero.
  if (input.availability === "missing") {
    return zeroScore(rubric, input, ["empty_file"], rules.citations.zeroConditions, []);
  }

  // 3. A model suspects a zero condition: a person decides, no number meanwhile.
  const proposed = (input.proposedZeroConditions ?? []).filter((c) => !(input.confirmedZeroConditions ?? []).includes(c));
  if (proposed.length > 0) {
    return withoutNumber(
      rubric,
      input,
      "needs_review",
      proposed.map((c) => `proposed_zero:${c}`),
    );
  }

  // 4. Confirmed zero conditions.
  const confirmed = [...new Set(input.confirmedZeroConditions ?? [])];
  for (const condition of confirmed) {
    if (!rules.zeroConditions.includes(condition)) throw new Error(`rubric ${rubric.id} has no zero condition ${condition}`);
  }
  if (confirmed.length > 0) {
    return zeroScore(rubric, input, confirmed, rules.citations.zeroConditions, []);
  }

  // 5. Length. Unknown length means the 20-second rule cannot be applied: review.
  if (input.lengthSeconds === null) {
    return withoutNumber(rubric, input, "needs_review", ["length_unknown"]);
  }
  const seconds = wholeSeconds(input.lengthSeconds);
  const notes: string[] = [];
  const flags: string[] = [];
  const uncertainty = Math.max(0, input.lengthUncertaintySeconds ?? 0);
  if (uncertainty > 0) {
    const low = input.lengthSeconds - uncertainty;
    const high = input.lengthSeconds + uncertainty;
    if (lengthThresholds(rubric, input.response).some((t) => low < t && high >= t)) flags.push("length_near_threshold");
  }
  if (seconds < rules.minimumResponseSeconds) {
    const zero = zeroScore(rubric, input, ["under_minimum_length"], rules.citations.minimumResponse, [`length ${seconds}s`]);
    zero.reviewFlags = [...new Set([...zero.reviewFlags, ...flags])];
    return zero;
  }

  // 6. Grades and coverage. A missing fact means no number.
  const criteria = EMPTY_CRITERIA(rubric);
  const missing: string[] = [];
  for (const key of CRITERION_KEYS) {
    const score = input.criteria[key];
    if (score === null || score === undefined) {
      missing.push(`criterion_not_assessed:${key}`);
      continue;
    }
    assertGrade(key, score);
    criteria[key] = { score, band: bandForScore(rubric, score), weightPercent: rubric.criteria[key].weightPercent, contribution: null };
  }
  if (input.questionsAnswered === null) {
    missing.push("coverage_unknown");
  } else if (!Number.isInteger(input.questionsAnswered) || input.questionsAnswered < 0 || input.questionsAnswered > QUESTIONS_PER_SET) {
    throw new Error(`questionsAnswered must be 0..${QUESTIONS_PER_SET}, got ${input.questionsAnswered}`);
  }
  if (missing.length > 0) {
    return withoutNumber(rubric, input, "needs_review", [...missing, ...flags], criteria);
  }

  // 7. The arithmetic. Everything is carried over the denominator 200 x 100.
  const deductions: AppliedDeduction[] = [];
  const oneQuestion = input.questionsAnswered === 1;
  const tdKeepPercent = oneQuestion ? 100 - rules.oneQuestionAnsweredTopicDevelopmentPercent : 100;
  if (oneQuestion) {
    deductions.push({
      rule: "one_question_answered",
      scope: "topic_development",
      percent: rules.oneQuestionAnsweredTopicDevelopmentPercent,
      detail: `1 of ${QUESTIONS_PER_SET} questions answered`,
      citation: rules.citations.questionsAnswered,
    });
  }
  // numerator over 10_000: weight% x grade x keep%
  let weightedNumerator = 0; // over 100 (weight% x grade)
  let afterCriterionNumerator = 0; // over 10_000
  for (const key of CRITERION_KEYS) {
    const result = criteria[key];
    const grade = result.score as number;
    const keep = key === "topic_development" ? tdKeepPercent : 100;
    weightedNumerator += result.weightPercent * grade;
    const part10k = result.weightPercent * grade * keep;
    afterCriterionNumerator += part10k;
    result.contribution = part10k / 10_000;
  }
  let lengthPercent = 0;
  if (part === "B") {
    lengthPercent = partBLengthDeduction(rubric, seconds);
    if (lengthPercent > 0) {
      deductions.push({
        rule: "part_b_length",
        scope: "all_criteria",
        percent: lengthPercent,
        detail: `Part B answer of ${seconds}s`,
        citation: rules.citations.partBLength,
      });
    }
    if (seconds > 120) notes.push("part_b_over_two_minutes_no_deduction");
  }
  const finalNumerator = afterCriterionNumerator * (100 - lengthPercent); // over 1_000_000
  const final = finalNumerator / 1_000_000;

  return {
    response: input.response,
    rubricId: rubric.id,
    status: "scored",
    criteria,
    weighted: weightedNumerator / 100,
    deductions,
    final,
    points: (finalNumerator * RESPONSE_POINTS) / 100_000_000,
    maxPoints: RESPONSE_POINTS,
    zeroReasons: [],
    zeroCitation: null,
    reviewFlags: [...new Set([...flags, ...(input.reviewFlags ?? [])])],
    notes,
  };
}

/* ------------------------------------------------------------------ */
/* The exam                                                            */
/* ------------------------------------------------------------------ */

export type ExamResultKind =
  /** All four responses have a number: the result has the shape of a COBE grade. */
  | "full"
  /** Some responses have no number (not attempted in this session, not assessed, in review). */
  | "partial"
  /** Part C was not answered at all: the official rule gives no grade for the exam. */
  | "not_eligible";

export interface ExamScore {
  rubricId: string;
  kind: ExamResultKind;
  responses: Partial<Record<ResponseKey, ResponseScore>>;
  /** Mean of the four responses, 0..100, only when `kind` is "full". */
  total: number | null;
  /** Points of the responses that have a number, and the points they were out of. */
  assessedPoints: number;
  assessedOutOf: number;
  /** Responses of the form that still have no number, with the reason. */
  pending: Array<{ response: ResponseKey; status: ResponseStatus | "not_in_session"; reasons: string[] }>;
  eligibilityCitation: Citation | null;
}

function isEmptyAnswer(score: ResponseScore): boolean {
  return score.status === "zero" && score.zeroReasons.includes("empty_file");
}

/**
 * Scores an exam form. `inputs` holds the responses the session included;
 * a response that is absent was not part of the session (a practice of one
 * part, for example) and keeps the result partial.
 */
export function scoreExam(rubric: RubricVersion, inputs: readonly ResponseInput[]): ExamScore {
  const responses: Partial<Record<ResponseKey, ResponseScore>> = {};
  for (const input of inputs) {
    if (responses[input.response]) throw new Error(`response ${input.response} given twice`);
    responses[input.response] = scoreResponse(rubric, input);
  }
  return combineExam(rubric, responses);
}

/**
 * Assembles the exam result from response scores that already exist (the
 * engine's own, or a teacher's adjusted ones). The exam total is never
 * stored: it is always this function over the four responses in force.
 */
export function combineExam(rubric: RubricVersion, responses: Partial<Record<ResponseKey, ResponseScore>>): ExamScore {
  const pending: ExamScore["pending"] = [];
  let numerator = 0; // sum of finals, each over 100
  let assessedPoints = 0;
  let assessedOutOf = 0;
  for (const key of RESPONSE_KEYS) {
    const score = responses[key];
    if (!score) {
      pending.push({ response: key, status: "not_in_session", reasons: [] });
      continue;
    }
    if (score.final === null) {
      pending.push({ response: key, status: score.status, reasons: score.reviewFlags });
      continue;
    }
    numerator += score.final;
    assessedPoints += score.points as number;
    assessedOutOf += RESPONSE_POINTS;
  }

  // S1 p.3: with no answer to either Part C question there is no grade for the exam.
  const c1 = responses.C1;
  const c2 = responses.C2;
  if (c1 && c2 && isEmptyAnswer(c1) && isEmptyAnswer(c2)) {
    return {
      rubricId: rubric.id,
      kind: "not_eligible",
      responses,
      total: null,
      assessedPoints,
      assessedOutOf,
      pending,
      eligibilityCitation: rubric.deductions.citations.partCEligibility,
    };
  }

  const full = pending.length === 0;
  return {
    rubricId: rubric.id,
    kind: full ? "full" : "partial",
    responses,
    total: full ? numerator / RESPONSE_KEYS.length : null,
    assessedPoints,
    assessedOutOf,
    pending,
    eligibilityCitation: null,
  };
}

/** Whole number for display (product decision `no_rounding_in_engine`): half rounds up. */
export function displayScore(value: number): number {
  return Math.floor(value + 0.5 + 1e-9);
}

/** Up to two decimals, for a teacher's view of the precise value ("88.38", "75", "62.5"). */
export function displayPrecise(value: number): string {
  return Number(value.toFixed(2)).toString();
}
