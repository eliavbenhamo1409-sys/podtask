/**
 * Evidence-based pedagogical evaluation (grading/pedagogy.ts) through the
 * real pipeline with the mock provider: legacy interviews are untouched;
 * rubric-backed interviews get per-criterion judgments with verified quotes,
 * a deterministic weighted score, honest partial results and a scope audit.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { gradeInterview } from "../../supabase/functions/_shared/grading/pipeline.ts";
import { createMockProvider, type GradingProvider, type ProviderRequest } from "../../supabase/functions/_shared/grading/provider.ts";
import { pedagogyConfigFromPlan, type PedagogyConfig } from "../../supabase/functions/_shared/grading/pedagogy.ts";
import type { InterviewBundle, TranscriptRow } from "../../supabase/functions/_shared/grading/types.ts";
import { MemoryStore } from "./memory-store.ts";
import { buildBundle, uid } from "./fixtures.ts";

const IID = "11111111-1111-4111-8111-111111111111";
const noQa = { qaSampleRate: 0 };
const KU = { knowledge: 30, understanding: 40, process: 10, critical_thinking: 10, reflection: 5, presentation: 5 };

const CONFIG: PedagogyConfig = {
  weights: KU,
  presetKey: "knowledge_understanding",
  version: 1,
  targets: {
    q1: ["process", "presentation"],
    q2: ["knowledge", "understanding"],
    q3: ["knowledge"],
    q4: ["critical_thinking", "understanding"],
    q5: ["reflection"],
  },
  externalAllowed: false,
  externalScope: null,
  excludedTopics: [],
};

function counting(provider: GradingProvider): GradingProvider & { calls: ProviderRequest[] } {
  const calls: ProviderRequest[] = [];
  return {
    name: provider.name,
    calls,
    call(req) {
      calls.push(req);
      return provider.call(req);
    },
  };
}

function withPedagogy(b: InterviewBundle, config: PedagogyConfig = CONFIG): InterviewBundle {
  return { ...b, pedagogy: config };
}

type Block = {
  overall: { score: number | null; status: string; assessedWeight: number; missing: string[] };
  criteria: Array<{ key: string; status: string; score: number | null; evidence: Array<{ verified: boolean }> }>;
  requiresHumanReview: boolean;
  reviewReasons: string[];
  scopeAudit: { offScope: number; lines: string[] };
  rubric: { weights: typeof KU; version: number | null };
};

test("legacy interviews: no pedagogy calls and no pedagogy block (grading v2 exactly as before)", async () => {
  const store = new MemoryStore([buildBundle()]);
  const provider = counting(createMockProvider());
  const r = await gradeInterview(store, IID, { provider, params: noQa });
  assert.equal(provider.calls.filter((c) => c.operation === "pedagogy").length, 0);
  assert.equal(r.reportRow.rubric_result.pedagogy, undefined);
  assert.equal(r.evaluations.every((e) => e.pedagogy === undefined), true);
});

test("plan parsing: only a published assignment rubric turns the pedagogy step on", () => {
  const questions = [{ id: "q1", question: "?", criteria: ["knowledge", "bogus"] }];
  assert.equal(pedagogyConfigFromPlan({ questions }), null, "no rubric");
  assert.equal(pedagogyConfigFromPlan({ questions, rubric: { source: "default", weights: KU } }), null, "default rubric: legacy grading");
  assert.equal(pedagogyConfigFromPlan({ questions, rubric: { source: "assignment", weights: { ...KU, knowledge: 99 } } }), null, "invalid weights");
  const c = pedagogyConfigFromPlan({ questions, rubric: { source: "assignment", weights: KU, version: 3, preset_key: "knowledge_understanding" }, scope: { excluded_topics: ["x"] } });
  assert.deepEqual(c?.targets, { q1: ["knowledge"] });
  assert.equal(c?.version, 3);
  assert.deepEqual(c?.excludedTopics, ["x"]);
});

test("rubric-backed interview: one judgment call per answered question, verified quotes, a complete weighted score", async () => {
  const store = new MemoryStore([withPedagogy(buildBundle())]);
  const provider = counting(createMockProvider());
  const r = await gradeInterview(store, IID, { provider, params: noQa });
  const calls = provider.calls.filter((c) => c.operation === "pedagogy");
  assert.equal(calls.length, 5);
  // The model never sees the weights.
  for (const c of calls) {
    const text = c.input.map((m) => m.content.map((x) => x.text).join("")).join("");
    assert.doesNotMatch(text, /weight|משקל|30%|40%/i);
  }
  const block = r.reportRow.rubric_result.pedagogy as Block;
  assert.equal(block.overall.status, "complete", JSON.stringify(block.overall));
  assert.equal(block.overall.assessedWeight, 100);
  assert.equal(typeof block.overall.score, "number");
  assert.equal(block.criteria.length, 6);
  for (const c of block.criteria) {
    assert.equal(c.status, "sufficient", c.key);
    assert.ok(c.evidence.some((e) => e.verified), `${c.key} has verified evidence`);
  }
  assert.deepEqual(block.rubric.weights, KU);
  assert.equal(block.scopeAudit.offScope, 0);
  // Legacy fields are still there for every existing reader.
  assert.equal(typeof r.reportRow.rubric_result.overall_score, "number");
  assert.equal(r.reportRow.rubric_result.engine, "v2");
});

test("a skipped question leaves its criterion insufficient: partial result, never a zero, human review", async () => {
  const store = new MemoryStore([withPedagogy(buildBundle({ skipped: ["q4"] }))]);
  const r = await gradeInterview(store, IID, { provider: createMockProvider(), params: noQa });
  const block = r.reportRow.rubric_result.pedagogy as Block;
  assert.equal(block.overall.status, "partial");
  assert.ok(block.overall.missing.includes("critical_thinking"));
  const ct = block.criteria.find((c) => c.key === "critical_thinking")!;
  assert.equal(ct.status, "insufficient");
  assert.equal(ct.score, null);
  assert.equal(block.requiresHumanReview, true);
  assert.ok(block.reviewReasons.includes("insufficient_evidence:critical_thinking"));
  assert.ok(block.reviewReasons.includes("unanswered_questions:4"));
  assert.equal(block.overall.assessedWeight, 90);
});

test("scope audit: a host follow-up asking for outside knowledge is reported and sends the result to review", async () => {
  const base = buildBundle();
  const q2Answer = base.messages.findIndex((m) => m.plan_question_id === "q2" && m.speaker === "student");
  const offScope: TranscriptRow = {
    id: uid("msg"),
    speaker: "ai_host",
    message_type: "question",
    content: "ומה את יודעת באופן כללי על מיסוי פחמן בעולם?",
    plan_question_id: "q2",
    created_at: new Date(Date.parse(base.messages[q2Answer].created_at) + 1000).toISOString(),
    metadata: {},
  };
  const messages = [...base.messages.slice(0, q2Answer + 1), offScope, ...base.messages.slice(q2Answer + 1)];
  const store = new MemoryStore([withPedagogy({ ...base, messages })]);
  const r = await gradeInterview(store, IID, { provider: createMockProvider(), params: noQa });
  const block = r.reportRow.rubric_result.pedagogy as Block;
  assert.equal(block.scopeAudit.offScope, 1);
  assert.match(block.scopeAudit.lines[0], /באופן כללי/);
  assert.equal(block.requiresHumanReview, true);
  assert.ok(block.reviewReasons.includes("off_scope_host_questions"));
});

test("quotes the student never said do not count: the criterion stays limited, not scored", async () => {
  const inner = createMockProvider();
  const lying: GradingProvider = {
    name: "mock",
    async call<T>(req: ProviderRequest) {
      const res = await inner.call<T>(req);
      if (req.operation !== "pedagogy" || !req.meta?.caseId?.includes(":q4:")) return res;
      const parsed = res.parsed as unknown as { criteria: Array<{ quotes: string[] }> };
      for (const c of parsed.criteria) if (c.quotes.length) c.quotes = ["משפט שהתלמידה מעולם לא אמרה על מדיניות אקלים בינלאומית"];
      return res;
    },
  };
  const store = new MemoryStore([withPedagogy(buildBundle())]);
  const r = await gradeInterview(store, IID, { provider: lying, params: noQa });
  const block = r.reportRow.rubric_result.pedagogy as Block;
  const ct = block.criteria.find((c) => c.key === "critical_thinking")!;
  assert.equal(ct.status, "limited");
  assert.equal(ct.score, null);
  assert.equal(block.overall.status, "partial");
});

test("reproducible: the same input reuses the stored run, pedagogy included, with zero model calls", async () => {
  const store = new MemoryStore([withPedagogy(buildBundle())]);
  const first = await gradeInterview(store, IID, { provider: createMockProvider(), params: noQa });
  const provider = counting(createMockProvider());
  const again = await gradeInterview(store, IID, { provider, params: noQa });
  assert.equal(again.reused, true);
  assert.equal(provider.calls.length, 0);
  assert.deepEqual(again.reportRow.rubric_result.pedagogy, first.reportRow.rubric_result.pedagogy);
  // A different rubric is a different input: no reuse.
  const store2 = new MemoryStore([withPedagogy(buildBundle(), { ...CONFIG, weights: { ...KU, knowledge: 40, understanding: 30 } })]);
  store2.runs = store.runs.map((x) => ({ ...x }));
  const p2 = counting(createMockProvider());
  const other = await gradeInterview(store2, IID, { provider: p2, params: noQa });
  assert.equal(other.reused, false);
  assert.ok(p2.calls.some((c) => c.operation === "pedagogy"));
});
