import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CRITERIA,
  CRITERION_KEYS,
  PRESETS,
  aggregateAssessment,
  buildRubricSnapshot,
  isCustomized,
  matchingPreset,
  normalizeWeights,
  parseRubricSnapshot,
  planQuestionMix,
  presetWeights,
  snapshotWeights,
  sumWeights,
  validateWeights,
  type CriterionJudgment,
  type Weights,
} from "../../supabase/functions/_shared/pedagogy/index.ts";

const KU = PRESETS.find((p) => p.key === "knowledge_understanding")!.weights;
const LP = PRESETS.find((p) => p.key === "learning_process")!.weights;
const HO = PRESETS.find((p) => p.key === "higher_order")!.weights;

test("six criteria, each with four level descriptors in Hebrew and English", () => {
  assert.deepEqual(
    CRITERIA.map((c) => c.key),
    [...CRITERION_KEYS],
  );
  for (const c of CRITERIA) {
    assert.equal(c.levels.length, 4, c.key);
    for (const l of c.levels) {
      assert.ok(l.descriptor.he.length > 10 && l.descriptor.en.length > 10, `${c.key}/${l.level}`);
    }
  }
  // The fairness rules the spec states explicitly are carried by the criteria.
  assert.match(CRITERIA.find((c) => c.key === "presentation")!.fairness!.he, /מבטא/);
  assert.match(CRITERIA.find((c) => c.key === "critical_thinking")!.fairness!.en, /value position/);
});

test("the three presets carry exactly the spec's default weights and each sums to 100", () => {
  assert.deepEqual(KU, { knowledge: 30, understanding: 40, process: 10, critical_thinking: 10, reflection: 5, presentation: 5 });
  assert.deepEqual(LP, { knowledge: 15, understanding: 20, process: 40, critical_thinking: 5, reflection: 20, presentation: 0 });
  assert.deepEqual(HO, { knowledge: 10, understanding: 25, process: 10, critical_thinking: 40, reflection: 15, presentation: 0 });
  for (const p of PRESETS) assert.equal(sumWeights(p.weights), 100, p.key);
});

test("validateWeights: only six integers 0..100 summing to exactly 100 pass", () => {
  assert.equal(validateWeights(KU).ok, true);
  const off = validateWeights({ ...KU, knowledge: 35 });
  assert.equal(off.ok, false);
  assert.equal(off.sum, 105);
  assert.deepEqual(off.issues, [{ code: "sum", sum: 105 }]);
  assert.equal(validateWeights({ ...KU, knowledge: 30.5, understanding: 39.5 }).issues[0].code, "not_integer");
  assert.equal(validateWeights({ ...KU, knowledge: -5, understanding: 75 }).issues[0].code, "out_of_range");
  const missing = validateWeights({ knowledge: 100 });
  assert.equal(missing.ok, false);
  assert.equal(missing.issues.filter((i) => i.code === "missing").length, 5);
  assert.equal(validateWeights({ knowledge: 0, understanding: 0, process: 0, critical_thinking: 0, reflection: 0, presentation: 0 }).issues[0].code, "all_zero");
  assert.equal(validateWeights(null).ok, false);
});

test("normalizeWeights: integers summing to 100, zeros stay zero, deterministic", () => {
  const n = normalizeWeights({ knowledge: 30, understanding: 40, process: 10, critical_thinking: 10, reflection: 5, presentation: 10 });
  assert.equal(sumWeights(n), 100);
  for (const k of CRITERION_KEYS) assert.ok(Number.isInteger(n[k]));
  const z = normalizeWeights({ knowledge: 1, understanding: 1, process: 1, critical_thinking: 0, reflection: 0, presentation: 0 });
  assert.deepEqual(z, { knowledge: 34, understanding: 33, process: 33, critical_thinking: 0, reflection: 0, presentation: 0 });
  assert.deepEqual(normalizeWeights({ knowledge: 1, understanding: 1, process: 1 }), z);
  assert.deepEqual(normalizeWeights(KU), KU);
  const allZero = normalizeWeights({});
  assert.equal(sumWeights(allZero), 0);
});

test("customisation is detected against the chosen preset", () => {
  assert.equal(matchingPreset(KU), "knowledge_understanding");
  assert.equal(matchingPreset({ ...KU, knowledge: 25, understanding: 45 }), null);
  assert.equal(isCustomized("knowledge_understanding", KU), false);
  assert.equal(isCustomized("knowledge_understanding", { ...KU, knowledge: 25, understanding: 45 }), true);
  assert.equal(isCustomized(null, KU), true);
});

test("system-setting overrides of the preset weights are used only when valid", () => {
  const good = { knowledge_understanding: { weights: { ...KU, knowledge: 25, understanding: 45 } } };
  const bad = { knowledge_understanding: { weights: { ...KU, knowledge: 90 } } };
  const ok = (w: unknown) => validateWeights(w).ok;
  assert.equal(presetWeights("knowledge_understanding", good, ok).knowledge, 25);
  assert.deepEqual(presetWeights("knowledge_understanding", bad, ok), KU);
  assert.deepEqual(presetWeights("learning_process", good, ok), LP);
});

test("question mix: knowledge-and-understanding with 10 questions is 7 content / 2 process / 1 critical", () => {
  const mix = planQuestionMix(KU, 10);
  assert.deepEqual(mix.families, { content: 7, process: 2, critical: 1 });
  assert.deepEqual(mix.crossCutting, ["presentation"]);
  assert.deepEqual(mix.mustTarget, ["knowledge", "understanding", "process", "critical_thinking", "reflection"]);
});

test("question mix: the other presets and small interviews", () => {
  const lp = planQuestionMix(LP, 10);
  assert.equal(lp.families.content + lp.families.process + lp.families.critical, 10);
  assert.ok(lp.families.process >= 5, JSON.stringify(lp.families));
  assert.equal(lp.families.critical, 1, "an active family gets at least one question");
  const ho = planQuestionMix(HO, 10);
  assert.ok(ho.families.critical >= 4, JSON.stringify(ho.families));
  const ku5 = planQuestionMix(KU, 5);
  assert.deepEqual(ku5.families, { content: 3, process: 1, critical: 1 });
  // A criterion at 0 % never requires a question.
  const noCritical: Weights = { knowledge: 50, understanding: 50, process: 0, critical_thinking: 0, reflection: 0, presentation: 0 };
  const m = planQuestionMix(noCritical, 5);
  assert.deepEqual(m.families, { content: 5, process: 0, critical: 0 });
  assert.deepEqual(m.mustTarget, ["knowledge", "understanding"]);
  // Only a cross-cutting criterion weighted: the interview is about the work itself.
  const presOnly: Weights = { knowledge: 0, understanding: 0, process: 0, critical_thinking: 0, reflection: 0, presentation: 100 };
  assert.deepEqual(planQuestionMix(presOnly, 5).families, { content: 5, process: 0, critical: 0 });
  // Totals are clamped to the supported range.
  assert.equal(planQuestionMix(KU, 1).total, 3);
  assert.equal(planQuestionMix(KU, 40).total, 10);
});

function j(partial: Partial<CriterionJudgment> & Pick<CriterionJudgment, "questionId" | "criterion">): CriterionJudgment {
  return {
    targeted: true,
    evidence: "present",
    level: 3,
    quotes: [{ text: "the student's words", verified: true }],
    ...partial,
  };
}

test("scoring: a complete assessment is the weight-weighted mean of criterion scores", () => {
  const judgments: CriterionJudgment[] = [
    j({ questionId: "q1", criterion: "knowledge", level: 4 }),
    j({ questionId: "q2", criterion: "understanding", level: 3 }),
    j({ questionId: "q3", criterion: "process", level: 2 }),
    j({ questionId: "q4", criterion: "critical_thinking", level: 3 }),
    j({ questionId: "q5", criterion: "reflection", level: 2 }),
    j({ questionId: "q2", criterion: "presentation", level: 4, targeted: false }),
  ];
  const r = aggregateAssessment(KU, judgments);
  assert.equal(r.overall.status, "complete");
  // 30*100 + 40*75 + 10*50 + 10*75 + 5*50 + 5*100 = 8000 / 100
  assert.equal(r.overall.score, 80);
  assert.equal(r.overall.assessedWeight, 100);
  assert.equal(r.requiresHumanReview, true, "single-judgment high-weight criteria are low confidence");
  assert.ok(r.reviewReasons.includes("low_confidence_criterion"));
});

test("scoring: a missing criterion makes the result partial, never a zero", () => {
  const judgments: CriterionJudgment[] = [
    j({ questionId: "q1", criterion: "knowledge", level: 4 }),
    j({ questionId: "q1b", criterion: "knowledge", level: 4 }),
    j({ questionId: "q2", criterion: "understanding", level: 3 }),
    j({ questionId: "q2b", criterion: "understanding", level: 3 }),
    // process, critical_thinking, reflection, presentation: no evidence at all
    j({ questionId: "q3", criterion: "process", evidence: "absent", level: null, quotes: [] }),
  ];
  const r = aggregateAssessment(KU, judgments);
  assert.equal(r.overall.status, "partial");
  // Mean over knowledge (100) and understanding (75) by weight: (30*100 + 40*75) / 70
  assert.equal(r.overall.score, 86);
  assert.equal(r.overall.assessedWeight, 70);
  assert.deepEqual(r.overall.missing, ["process", "critical_thinking", "reflection", "presentation"]);
  assert.equal(r.requiresHumanReview, true);
  const process = r.criteria.find((c) => c.key === "process")!;
  assert.equal(process.status, "insufficient");
  assert.equal(process.score, null, "insufficient evidence is null, not 0");
});

test("scoring: a wrong answer is evidence of a low level, not missing evidence", () => {
  const r = aggregateAssessment(
    { knowledge: 100, understanding: 0, process: 0, critical_thinking: 0, reflection: 0, presentation: 0 },
    [j({ questionId: "q1", criterion: "knowledge", level: 0 }), j({ questionId: "q2", criterion: "knowledge", level: 1 })],
  );
  const k = r.criteria.find((c) => c.key === "knowledge")!;
  assert.equal(k.status, "sufficient");
  assert.equal(k.score, 13);
  assert.equal(r.overall.status, "complete");
  assert.equal(r.overall.score, 13);
});

test("scoring: unverified quotes leave a criterion limited with a provisional score for the reviewer only", () => {
  const r = aggregateAssessment(KU, [j({ questionId: "q1", criterion: "knowledge", level: 4, quotes: [{ text: "invented", verified: false }] })]);
  const k = r.criteria.find((c) => c.key === "knowledge")!;
  assert.equal(k.status, "limited");
  assert.equal(k.score, null);
  assert.equal(k.provisionalScore, 100);
  assert.equal(r.overall.status, "insufficient");
  assert.equal(r.overall.score, null);
});

test("scoring: answers to off-scope host questions are excluded, and zero-weight criteria never count", () => {
  const w: Weights = { knowledge: 50, understanding: 50, process: 0, critical_thinking: 0, reflection: 0, presentation: 0 };
  const r = aggregateAssessment(w, [
    j({ questionId: "q1", criterion: "knowledge", level: 4 }),
    j({ questionId: "q2", criterion: "understanding", level: 4 }),
    j({ questionId: "offscope", criterion: "understanding", level: 0, excluded: true }),
    j({ questionId: "q3", criterion: "process", level: 0 }),
  ]);
  assert.equal(r.overall.score, 100);
  assert.equal(r.overall.status, "complete");
  assert.ok(r.reviewReasons.includes("off_scope_questions_excluded"));
  const process = r.criteria.find((c) => c.key === "process")!;
  assert.equal(process.active, false);
});

test("scoring: targeted evidence weighs twice incidental evidence", () => {
  const r = aggregateAssessment(
    { knowledge: 100, understanding: 0, process: 0, critical_thinking: 0, reflection: 0, presentation: 0 },
    [j({ questionId: "q1", criterion: "knowledge", level: 4, targeted: true }), j({ questionId: "q2", criterion: "knowledge", level: 1, targeted: false })],
  );
  // (1*4 + 0.5*1) / 1.5 = 3 -> 75
  assert.equal(r.criteria[0].score, 75);
});

test("rubric snapshot: built only from valid weights, round-trips through jsonb, marks customisation", () => {
  assert.throws(() => buildRubricSnapshot({ presetKey: "knowledge_understanding", weights: { ...KU, knowledge: 40 } }), /weights_sum_not_100/);
  const s = buildRubricSnapshot({ presetKey: "knowledge_understanding", weights: KU });
  assert.equal(s.customized, false);
  assert.equal(s.criteria.length, 6);
  const parsed = parseRubricSnapshot(JSON.parse(JSON.stringify(s)));
  assert.ok(parsed);
  assert.deepEqual(snapshotWeights(parsed!), KU);
  const custom = buildRubricSnapshot({
    presetKey: "knowledge_understanding",
    weights: KU,
    details: { knowledge: { notes: "  Names the three sources of chapter 2.  " } },
  });
  assert.equal(custom.customized, true);
  assert.equal(custom.criteria[0].notes, "Names the three sources of chapter 2.");
  assert.equal(parseRubricSnapshot({ schema: "pedagogy-rubric/v1", criteria: [{ key: "knowledge", weight: 50 }] }), null);
});
