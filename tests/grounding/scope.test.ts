/**
 * The voice-layer boundaries (interview-scope.ts): grounded plans add a
 * scope section to both voice engines' prompts; legacy plans get exactly the
 * prompt they had (no section, no purpose lines).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildRealtimeInstructions } from "../../supabase/functions/_shared/realtime-instructions.ts";
import { buildLivePrompts } from "../../supabase/functions/_shared/live-instructions.ts";
import { scopeFromPlan } from "../../supabase/functions/_shared/interview-scope.ts";

const questions = [
  { id: "q1", topic: "פתיחה", question: "ספרי על העבודה.", kind: "opening" },
  { id: "q2", topic: "פרק 3", question: "מה מלמד המכתב לבית הדין?", kind: "evidence", anchor: "דעו אחים יקרים", keyPoints: ["דעת ותבונה"] },
];
const base = { language: "he" as const, planLanguage: "he" as const, assignmentTitle: "ספר", interviewDurationMinutes: 12, analysis: null };

test("legacy plans: no scope section in either engine", () => {
  const rt = buildRealtimeInstructions({ ...base, questions });
  assert.doesNotMatch(rt, /גבולות ההערכה/);
  const live = buildLivePrompts({ ...base, questions, integrity: { silenceNudges: true, ownWords: true, hostFlags: true }, resume: null });
  assert.doesNotMatch(live.director, /Assessment boundaries/);
  assert.doesNotMatch(live.voice, /גבולות ההערכה/);
  assert.equal(scopeFromPlan({ questions: [] }), null);
});

test("grounded plans: boundaries, purpose and the part of the work reach both engines", () => {
  const scope = scopeFromPlan({ scope: { allow_document_reference: false, external_knowledge: { allowed: false }, excluded_topics: ["ביבליוגרפיה"] } })!;
  const grounded = questions.map((q) => ({ ...q, purpose: "הבנת עמדת הרב", section: "פרק 3: המחלוקת" }));
  const rt = buildRealtimeInstructions({ ...base, questions: grounded, scope });
  assert.match(rt, /גבולות ההערכה/);
  assert.match(rt, /באופן כללי/);
  assert.match(rt, /ביבליוגרפיה/);
  assert.match(rt, /מטרת השאלה: הבנת עמדת הרב/);
  assert.match(rt, /החלק בעבודה: פרק 3: המחלוקת/);
  const live = buildLivePrompts({ ...base, questions: grounded, integrity: { silenceNudges: true, ownWords: true, hostFlags: true }, resume: null, scope });
  assert.match(live.director, /Assessment boundaries/);
  assert.match(live.director, /Purpose: הבנת עמדת הרב/);
  assert.match(live.voice, /גבולות ההערכה/);
  // Outside knowledge explicitly allowed: the rule names the lecturer's scope instead.
  const allowed = scopeFromPlan({ scope: { external_knowledge: { allowed: true, scope: "פרק 2 בספר הלימוד" } } })!;
  assert.match(buildRealtimeInstructions({ ...base, language: "en", questions: grounded, scope: allowed }), /only within this scope set by the lecturer: פרק 2 בספר הלימוד/);
});
