"use client";

/**
 * Browser-side writes of the lecturer workspace, all through the platform
 * RPCs (which check approval, ownership, links and weights themselves) or
 * owner-scoped RLS (saved rubrics). In mock mode they succeed without
 * touching anything; the screens say so.
 */
import { createClient } from "@/lib/supabase/client";
import { MOCK_MODE } from "@/lib/env";
import { callRpc, type RpcError } from "@/lib/platform/rpc";
import type { Weights } from "@/lib/pedagogy";
import type { AssignmentDraft, RubricDetails } from "./platform-types";

export type Result<T> = { ok: true; data: T } | { ok: false; error: RpcError };

function ok<T>(data: T): Result<T> {
  return { ok: true, data };
}

function client(): unknown {
  return createClient();
}

export function draftToPayload(d: AssignmentDraft, publish: boolean, customized: boolean): Record<string, unknown> {
  return {
    title: d.title.trim(),
    description: d.description.trim(),
    instructions: d.instructions.trim(),
    subject: d.subject.trim(),
    level: d.level.trim(),
    product_type: d.productType.trim(),
    language: d.language,
    due_at: d.dueAt,
    preset_key: d.presetKey,
    weights: d.weights,
    customized,
    details: d.details,
    duration_minutes: d.durationMinutes,
    question_count: d.questionCount,
    complexity: d.complexity,
    allow_document_reference: d.allowDocumentReference,
    external_knowledge: { allowed: d.externalAllowed, scope: d.externalAllowed ? d.externalScope.trim() : "" },
    approved_materials: d.approvedMaterials.trim(),
    mandatory_questions: d.mandatoryQuestions.map((q) => q.trim()).filter(Boolean),
    excluded_topics: d.excludedTopics.map((q) => q.trim()).filter(Boolean),
    accessibility: { extra_time: d.extraTime, notes: d.accessibilityNotes.trim() },
    audience: d.audience,
    recipient_ids: d.audience === "recipients" ? d.recipientIds : [],
    results_visibility: d.resultsVisibility,
    integrity: { camera: d.camera },
    publish,
  };
}

export interface SaveResult {
  assignmentId: string;
  status: string;
  rubricVersion: number | null;
  warnings: string[];
}

export async function saveAssignment(assignmentId: string | null, draft: AssignmentDraft, publish: boolean, customized: boolean): Promise<Result<SaveResult>> {
  if (MOCK_MODE) return ok({ assignmentId: assignmentId ?? "mock-new", status: publish ? "published" : "draft", rubricVersion: publish ? 1 : null, warnings: [] });
  const r = await callRpc<{ assignment_id: string; status: string; rubric_version: number | null; warnings: string[] }>(client(), "lecturer_save_assignment", {
    p_assignment_id: assignmentId,
    p_payload: draftToPayload(draft, publish, customized),
  });
  if (r.error || !r.data) return { ok: false, error: r.error ?? { code: "unexpected_error", message: "", missing: false } };
  return ok({ assignmentId: r.data.assignment_id, status: r.data.status, rubricVersion: r.data.rubric_version, warnings: r.data.warnings ?? [] });
}

export async function createInvitation(input: { email: string; days: number; maxUses: number; note: string }): Promise<Result<{ id: string; token: string; expiresAt: string }>> {
  if (MOCK_MODE) return ok({ id: "mock-inv", token: "demo-token-not-valid", expiresAt: new Date(Date.now() + input.days * 86400000).toISOString() });
  const r = await callRpc<{ id: string; token: string; expires_at: string }>(client(), "lecturer_create_invitation", {
    p_email: input.email.trim() || null,
    p_days: input.days,
    p_max_uses: input.maxUses,
    p_note: input.note.trim() || null,
  });
  if (r.error || !r.data) return { ok: false, error: r.error ?? { code: "unexpected_error", message: "", missing: false } };
  return ok({ id: r.data.id, token: r.data.token, expiresAt: r.data.expires_at });
}

export async function revokeInvitation(id: string): Promise<Result<null>> {
  if (MOCK_MODE) return ok(null);
  const r = await callRpc<null>(client(), "lecturer_revoke_invitation", { p_id: id });
  return r.error ? { ok: false, error: r.error } : ok(null);
}

export async function endLink(linkId: string, reason: string): Promise<Result<null>> {
  if (MOCK_MODE) return ok(null);
  const r = await callRpc<null>(client(), "lecturer_end_link", { p_link_id: linkId, p_reason: reason.trim() || null });
  return r.error ? { ok: false, error: r.error } : ok(null);
}

interface RubricWriter {
  from(t: string): {
    insert(v: Record<string, unknown>): { select(c: string): { single(): PromiseLike<{ data: { id: string } | null; error: { message: string } | null }> } };
    update(v: Record<string, unknown>): { eq(c: string, v: unknown): PromiseLike<{ error: { message: string } | null }> };
  };
  auth: { getSession(): Promise<{ data: { session: { user: { id: string } } | null } }> };
}

export async function saveRubric(input: { id: string | null; name: string; presetKey: string | null; weights: Weights; details: RubricDetails }): Promise<Result<{ id: string }>> {
  if (MOCK_MODE) return ok({ id: input.id ?? "mock-rubric" });
  const sb = client() as RubricWriter;
  const values = { name: input.name.trim(), preset_key: input.presetKey, weights: input.weights, details: input.details, updated_at: new Date().toISOString() };
  if (input.id) {
    const { error } = await sb.from("saved_rubrics").update(values).eq("id", input.id);
    return error ? { ok: false, error: { code: "save_failed", message: error.message, missing: false } } : ok({ id: input.id });
  }
  const { data: s } = await sb.auth.getSession();
  const owner = s.session?.user.id;
  if (!owner) return { ok: false, error: { code: "not_authenticated", message: "", missing: false } };
  const { data, error } = await sb.from("saved_rubrics").insert({ ...values, owner_id: owner }).select("id").single();
  if (error || !data) return { ok: false, error: { code: /relation|does not exist/i.test(error?.message ?? "") ? "platform_not_enabled" : "save_failed", message: error?.message ?? "", missing: false } };
  return ok({ id: data.id });
}

export async function archiveRubric(id: string): Promise<Result<null>> {
  if (MOCK_MODE) return ok(null);
  const sb = client() as RubricWriter;
  const { error } = await sb.from("saved_rubrics").update({ archived: true }).eq("id", id);
  return error ? { ok: false, error: { code: "save_failed", message: error.message, missing: false } } : ok(null);
}

export async function reviewAssessment(input: {
  interviewId: string;
  decision: "approved" | "adjusted" | "returned";
  finalScore: number | null;
  criteria: Record<string, { score?: number | null; note?: string }>;
  reason: string;
}): Promise<Result<{ decision: string; proposed: number | null; final: number | null }>> {
  if (MOCK_MODE) return ok({ decision: input.decision, proposed: null, final: input.finalScore });
  const r = await callRpc<{ decision: string; proposed_score: number | null; final_score: number | null }>(client(), "lecturer_review_assessment", {
    p_interview_id: input.interviewId,
    p_decision: input.decision,
    p_final_score: input.decision === "adjusted" ? input.finalScore : null,
    p_criteria: input.criteria,
    p_reason: input.reason.trim() || null,
  });
  if (r.error || !r.data) return { ok: false, error: r.error ?? { code: "unexpected_error", message: "", missing: false } };
  return ok({ decision: r.data.decision, proposed: r.data.proposed_score, final: r.data.final_score });
}
