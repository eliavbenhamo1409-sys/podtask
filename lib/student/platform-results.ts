/**
 * What the student may see after an interview on a rubric-based (new-style)
 * assignment (spec §15, §19): nothing but "submitted" until the lecturer
 * approves (default), the approved grade with its per-criterion breakdown
 * afterwards, or the proposed assessment when the lecturer chose immediate
 * results. Legacy assignments return `legacy` and keep today's report screen.
 * Every read is RLS-filtered (student_can_see_result).
 */
import "server-only";

import { cache } from "react";
import { createClient as createServerSb } from "@/lib/supabase/server";
import { MOCK_MODE } from "@/lib/env";
import { isUuidLike } from "@/lib/utils";

interface Q {
  from(t: string): {
    select(c: string): { eq(c: string, v: unknown): { maybeSingle(): PromiseLike<{ data: Record<string, unknown> | null }> } };
  };
}

export type StudentResult =
  | { kind: "legacy" }
  | { kind: "awaiting"; lecturerName: string | null }
  | { kind: "hidden"; lecturerName: string | null }
  | { kind: "approved"; finalScore: number | null; decision: "approved" | "adjusted"; block: Record<string, unknown> | null; lecturerName: string | null }
  | { kind: "proposed"; block: Record<string, unknown> | null; lecturerName: string | null };

export const getStudentResult = cache(async function getStudentResult(interviewId: string): Promise<StudentResult> {
  if (MOCK_MODE || !isUuidLike(interviewId)) return { kind: "legacy" };
  const sb = (await createServerSb()) as unknown as Q;
  const { data: interview } = await sb.from("interviews").select("assignment_id").eq("id", interviewId).maybeSingle();
  if (!interview) return { kind: "legacy" };
  const { data: a } = await sb.from("assignments").select("owner_id, settings, course:courses ( lecturer_name )").eq("id", String(interview.assignment_id)).maybeSingle();
  if (!a || typeof a.owner_id !== "string") return { kind: "legacy" };
  const settings = (a.settings ?? {}) as { pedagogy?: { results_visibility?: string } };
  const visibility = settings.pedagogy?.results_visibility;
  if (!visibility) return { kind: "legacy" };
  const course = (Array.isArray(a.course) ? a.course[0] : a.course) as { lecturer_name?: string | null } | null;
  const lecturerName = course?.lecturer_name ?? null;
  if (visibility === "hidden") return { kind: "hidden", lecturerName };

  const [{ data: review }, { data: report }] = await Promise.all([
    sb.from("assessment_reviews").select("decision, final_score").eq("interview_id", interviewId).maybeSingle(),
    sb.from("reports").select("rubric_result").eq("interview_id", interviewId).maybeSingle(),
  ]);
  const block = ((report?.rubric_result as Record<string, unknown> | undefined)?.pedagogy ?? null) as Record<string, unknown> | null;
  if (review && (review.decision === "approved" || review.decision === "adjusted")) {
    return {
      kind: "approved",
      decision: review.decision,
      finalScore: review.final_score === null || review.final_score === undefined ? null : Number(review.final_score),
      block,
      lecturerName,
    };
  }
  if (visibility === "immediate" && report) return { kind: "proposed", block, lecturerName };
  return { kind: "awaiting", lecturerName };
});

export interface StudentAssessmentInfo {
  lecturerName: string | null;
  presetKey: string | null;
  weights: Record<string, number> | null;
  durationMinutes: number | null;
  questionCount: number | null;
  allowDocumentReference: boolean;
  externalAllowed: boolean;
  externalScope: string | null;
  resultsVisibility: "after_approval" | "immediate" | "hidden";
}

/** "How you'll be assessed" for a rubric-based assignment; null for legacy ones. */
export const getStudentAssessmentInfo = cache(async function getStudentAssessmentInfo(assignmentId: string): Promise<StudentAssessmentInfo | null> {
  if (MOCK_MODE || !isUuidLike(assignmentId)) return null;
  const sb = (await createServerSb()) as unknown as Q;
  const { data: a } = await sb
    .from("assignments")
    .select("owner_id, settings, rubric_version, interview_duration_minutes, course:courses ( lecturer_name )")
    .eq("id", assignmentId)
    .maybeSingle();
  if (!a || typeof a.owner_id !== "string") return null;
  const s = (a.settings ?? {}) as { interview?: Record<string, unknown>; pedagogy?: Record<string, unknown> };
  const interview = s.interview ?? {};
  const pedagogy = s.pedagogy ?? {};
  const ext = (interview.external_knowledge ?? {}) as Record<string, unknown>;
  let weights: Record<string, number> | null = null;
  if (typeof a.rubric_version === "number") {
    const { data: v } = await (sb as unknown as {
      from(t: string): { select(c: string): { eq(c: string, v: unknown): { eq(c: string, v: unknown): { maybeSingle(): PromiseLike<{ data: Record<string, unknown> | null }> } } } };
    })
      .from("assignment_rubric_versions")
      .select("weights")
      .eq("assignment_id", assignmentId)
      .eq("version", a.rubric_version)
      .maybeSingle();
    weights = (v?.weights as Record<string, number> | undefined) ?? null;
  }
  const course = (Array.isArray(a.course) ? a.course[0] : a.course) as { lecturer_name?: string | null } | null;
  const vis = pedagogy.results_visibility;
  return {
    lecturerName: course?.lecturer_name ?? null,
    presetKey: typeof pedagogy.preset_key === "string" ? pedagogy.preset_key : null,
    weights,
    durationMinutes: typeof a.interview_duration_minutes === "number" ? a.interview_duration_minutes : null,
    questionCount: typeof interview.question_count === "number" ? interview.question_count : null,
    allowDocumentReference: interview.allow_document_reference === true,
    externalAllowed: ext.allowed === true,
    externalScope: typeof ext.scope === "string" ? ext.scope : null,
    resultsVisibility: vis === "immediate" || vis === "hidden" ? vis : "after_approval",
  };
});
