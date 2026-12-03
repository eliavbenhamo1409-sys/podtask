/**
 * Server-side reads of the lecturer workspace (platform migration). Runs
 * under the lecturer's own session: RLS and the RPCs' own checks decide what
 * is visible. In mock mode a small fixture lets every screen render, and the
 * screens say they are in demo mode.
 */
import "server-only";

import { cache } from "react";
import { createClient as createServerSb } from "@/lib/supabase/server";
import { MOCK_MODE } from "@/lib/env";
import { callRpc } from "@/lib/platform/rpc";
import { PRESETS, isPresetKey, isValidWeights, presetDefinition, presetWeights, type PresetKey, type Weights } from "@/lib/pedagogy";
import type {
  AssignmentDraft,
  InterviewEngineLimits,
  Invitation,
  LinkedStudent,
  MyAccess,
  RubricDetails,
  SavedRubric,
  WizardInitial,
  WorkspaceAssignment,
} from "./platform-types";

// The generated database types predate the platform tables; reads go through a minimal untyped surface.
interface Query {
  select(cols: string): Query;
  eq(col: string, v: unknown): Query;
  in(col: string, v: unknown[]): Query;
  is(col: string, v: null): Query;
  order(col: string, opts?: { ascending?: boolean }): Query;
  limit(n: number): Query;
  maybeSingle(): PromiseLike<{ data: Record<string, unknown> | null; error: { message: string } | null }>;
  then<R>(onfulfilled: (v: { data: Record<string, unknown>[] | null; error: { message: string } | null }) => R): PromiseLike<R>;
}
interface Untyped {
  from(table: string): Query;
  auth: { getClaims(): Promise<{ data: { claims?: { sub?: string } } | null }> };
}

const getSb = cache(async (): Promise<Untyped> => (await createServerSb()) as unknown as Untyped);

const DEFAULT_LIMITS: InterviewEngineLimits = { defaultQuestionCount: 5, maxQuestionCount: 5, defaultDurationMinutes: 12, maxDurationMinutes: 30 };

export const MOCK_STUDENTS: LinkedStudent[] = [
  { linkId: "mock-l1", studentId: "mock-s1", fullName: "נועה לוי", email: "noa.levi@users.podtask.app", username: "noa.levi", status: "active", source: "invitation", createdAt: "2026-11-20T09:00:00Z", endedAt: null, submissions: 1, completed: 1 },
  { linkId: "mock-l2", studentId: "mock-s2", fullName: "איתי כהן", email: "itai.cohen@users.podtask.app", username: "itai.cohen", status: "active", source: "admin", createdAt: "2026-11-22T09:00:00Z", endedAt: null, submissions: 0, completed: 0 },
  { linkId: "mock-l3", studentId: "mock-s3", fullName: "מאיה אברהם", email: "maya.a@users.podtask.app", username: "maya.a", status: "active", source: "invitation", createdAt: "2026-11-25T09:00:00Z", endedAt: null, submissions: 0, completed: 0 },
];

/** The signed-in user's platform access; null when signed out. */
export const getMyAccess = cache(async function getMyAccess(): Promise<MyAccess | null> {
  if (MOCK_MODE) {
    return { role: "lecturer", status: "active", lecturerApproval: "approved", decisionNote: null, isSuperAdmin: false, platformEnabled: true };
  }
  const sb = await getSb();
  const { data: claims } = await sb.auth.getClaims();
  const uid = claims?.claims?.sub;
  if (!uid) return null;
  const r = await callRpc<Record<string, unknown> | null>(sb, "lecturer_my_status");
  if (r.data) {
    return {
      role: (r.data.role as MyAccess["role"]) ?? "student",
      status: (r.data.status as MyAccess["status"]) ?? "active",
      lecturerApproval: (r.data.lecturer_approval as MyAccess["lecturerApproval"]) ?? "none",
      decisionNote: typeof r.data.decision_note === "string" ? r.data.decision_note : null,
      isSuperAdmin: r.data.is_super_admin === true,
      platformEnabled: true,
    };
  }
  // Database without the platform migration: derive from the legacy role.
  const { data: profile } = await sb.from("profiles").select("role").eq("id", uid).maybeSingle();
  const legacy = profile?.role === "lecturer" || profile?.role === "admin";
  return {
    role: legacy ? "lecturer" : "student",
    status: "active",
    lecturerApproval: legacy ? "approved" : "none",
    decisionNote: null,
    isSuperAdmin: false,
    platformEnabled: false,
  };
});

export function canDraft(access: MyAccess | null): boolean {
  return Boolean(access && access.role === "lecturer" && access.status === "active");
}

export function canPublish(access: MyAccess | null): boolean {
  return Boolean(access && canDraft(access) && access.lecturerApproval === "approved" && access.platformEnabled);
}

export const getPublicSettings = cache(async function getPublicSettings(): Promise<{ presetOverrides: unknown; limits: InterviewEngineLimits }> {
  if (MOCK_MODE) return { presetOverrides: null, limits: DEFAULT_LIMITS };
  const sb = await getSb();
  const r = await callRpc<Record<string, unknown>>(sb, "get_public_settings");
  const engine = (r.data?.interview_engine ?? {}) as Record<string, unknown>;
  const num = (v: unknown, d: number) => (typeof v === "number" && Number.isFinite(v) ? v : d);
  return {
    presetOverrides: r.data?.pedagogy_presets ?? null,
    limits: {
      defaultQuestionCount: num(engine.default_question_count, 5),
      // The interview room asks at most five planned questions today.
      maxQuestionCount: Math.min(5, num(engine.max_question_count, 5)),
      defaultDurationMinutes: num(engine.default_duration_minutes, 12),
      maxDurationMinutes: num(engine.max_duration_minutes, 30),
    },
  };
});

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

function toLinked(row: Record<string, unknown>): LinkedStudent {
  return {
    linkId: str(row.link_id),
    studentId: str(row.student_id),
    fullName: str(row.full_name) || str(row.email),
    email: str(row.email),
    username: typeof row.username === "string" ? row.username : null,
    status: row.status === "ended" ? "ended" : "active",
    source: (row.source as LinkedStudent["source"]) ?? "admin",
    createdAt: str(row.created_at),
    endedAt: typeof row.ended_at === "string" ? row.ended_at : null,
    submissions: Number(row.submissions ?? 0),
    completed: Number(row.completed ?? 0),
  };
}

export const listLinkedStudents = cache(async function listLinkedStudents(): Promise<LinkedStudent[]> {
  if (MOCK_MODE) return MOCK_STUDENTS;
  const sb = await getSb();
  const r = await callRpc<Record<string, unknown>[]>(sb, "lecturer_list_students");
  return (r.data ?? []).map(toLinked);
});

export async function listInvitations(): Promise<Invitation[]> {
  if (MOCK_MODE) return [];
  const sb = await getSb();
  const { data } = await sb
    .from("lecturer_invitations")
    .select("id, email, note, max_uses, use_count, expires_at, revoked_at, created_at")
    .order("created_at", { ascending: false })
    .limit(50)
    .then((x) => x);
  const now = Date.now();
  return (data ?? []).map((r) => ({
    open: !r.revoked_at && Date.parse(str(r.expires_at)) > now && Number(r.use_count ?? 0) < Number(r.max_uses ?? 1),
    id: str(r.id),
    email: typeof r.email === "string" ? r.email : null,
    note: typeof r.note === "string" ? r.note : null,
    maxUses: Number(r.max_uses ?? 1),
    useCount: Number(r.use_count ?? 0),
    expiresAt: str(r.expires_at),
    revokedAt: typeof r.revoked_at === "string" ? r.revoked_at : null,
    createdAt: str(r.created_at),
  }));
}

export async function listSavedRubrics(): Promise<SavedRubric[]> {
  if (MOCK_MODE) {
    return [
      {
        id: "mock-r1",
        name: "עבודת חקר בהיסטוריה",
        presetKey: "learning_process",
        weights: presetDefinition("learning_process").weights,
        details: {},
        updatedAt: "2026-11-28T10:00:00Z",
      },
    ];
  }
  const sb = await getSb();
  const { data } = await sb
    .from("saved_rubrics")
    .select("id, name, preset_key, weights, details, updated_at")
    .eq("archived", false)
    .order("updated_at", { ascending: false })
    .then((x) => x);
  return (data ?? [])
    .filter((r) => isValidWeights(r.weights))
    .map((r) => ({
      id: str(r.id),
      name: str(r.name),
      presetKey: isPresetKey(r.preset_key) ? r.preset_key : null,
      weights: r.weights as Weights,
      details: (r.details ?? {}) as RubricDetails,
      updatedAt: str(r.updated_at),
    }));
}

export async function listWorkspaceAssignments(): Promise<WorkspaceAssignment[]> {
  if (MOCK_MODE) return [];
  const sb = await getSb();
  const { data: claims } = await sb.auth.getClaims();
  const uid = claims?.claims?.sub;
  if (!uid) return [];
  const { data: rows } = await sb
    .from("assignments")
    .select("id, title, status, settings, rubric_version, audience, due_at, updated_at")
    .eq("owner_id", uid)
    .order("updated_at", { ascending: false })
    .then((x) => x);
  const list = rows ?? [];
  if (list.length === 0) return [];
  const ids = list.map((r) => str(r.id));
  const [rec, subs, ints] = await Promise.all([
    sb.from("assignment_recipients").select("assignment_id").in("assignment_id", ids).then((x) => x),
    sb.from("submissions").select("assignment_id").in("assignment_id", ids).then((x) => x),
    sb.from("interviews").select("id, assignment_id, status").in("assignment_id", ids).then((x) => x),
  ]);
  const completedIds = (ints.data ?? []).filter((i) => i.status === "completed").map((i) => str(i.id));
  const reviewed = completedIds.length
    ? new Set(((await sb.from("assessment_reviews").select("interview_id, decision").in("interview_id", completedIds).then((x) => x)).data ?? [])
        .filter((r) => r.decision === "approved" || r.decision === "adjusted")
        .map((r) => str(r.interview_id)))
    : new Set<string>();
  const count = (arr: Record<string, unknown>[] | null, id: string) => (arr ?? []).filter((r) => r.assignment_id === id).length;
  return list.map((r) => {
    const id = str(r.id);
    const settings = (r.settings ?? {}) as { pedagogy?: { preset_key?: unknown } };
    const done = (ints.data ?? []).filter((i) => i.assignment_id === id && i.status === "completed");
    return {
      id,
      title: str(r.title),
      status: (r.status as WorkspaceAssignment["status"]) ?? "draft",
      presetKey: isPresetKey(settings.pedagogy?.preset_key) ? (settings.pedagogy!.preset_key as PresetKey) : null,
      rubricVersion: typeof r.rubric_version === "number" ? r.rubric_version : null,
      audience: r.audience === "all_linked" ? "all_linked" : "recipients",
      recipients: count(rec.data, id),
      submissions: count(subs.data, id),
      completed: done.length,
      awaitingReview: done.filter((i) => !reviewed.has(str(i.id))).length,
      dueAt: typeof r.due_at === "string" ? r.due_at : null,
      updatedAt: str(r.updated_at),
    };
  });
}

export function emptyDraft(limits: InterviewEngineLimits, presetOverrides: unknown): AssignmentDraft {
  return {
    title: "",
    description: "",
    instructions: "",
    subject: "",
    level: "",
    productType: "",
    language: "he",
    dueAt: null,
    presetKey: "knowledge_understanding",
    weights: presetWeights("knowledge_understanding", presetOverrides, isValidWeights),
    details: {},
    durationMinutes: limits.defaultDurationMinutes,
    questionCount: Math.min(limits.defaultQuestionCount, limits.maxQuestionCount),
    complexity: "standard",
    allowDocumentReference: false,
    externalAllowed: false,
    externalScope: "",
    approvedMaterials: "",
    mandatoryQuestions: [],
    excludedTopics: [],
    extraTime: false,
    accessibilityNotes: "",
    audience: "recipients",
    recipientIds: [],
    resultsVisibility: "after_approval",
    camera: "required",
  };
}

/** Initial state of the wizard: a new assignment, or one the caller owns. Null when not found / not owned. */
export async function getWizardInitial(assignmentId: string | null): Promise<WizardInitial | null> {
  const [access, settings, students, rubrics] = await Promise.all([getMyAccess(), getPublicSettings(), listLinkedStudents(), listSavedRubrics()]);
  if (!access) return null;
  const base: WizardInitial = {
    assignmentId: null,
    status: null,
    draft: emptyDraft(settings.limits, settings.presetOverrides),
    rubricVersion: null,
    access,
    students: students.filter((s) => s.status === "active"),
    rubrics,
    presetOverrides: settings.presetOverrides,
    limits: settings.limits,
  };
  if (!assignmentId) return base;
  if (MOCK_MODE) return null;
  const sb = await getSb();
  const { data: a } = await sb
    .from("assignments")
    .select("id, title, description, instructions, due_at, status, language, interview_duration_minutes, settings, owner_id, audience, rubric_version")
    .eq("id", assignmentId)
    .maybeSingle();
  const { data: claims } = await sb.auth.getClaims();
  if (!a || a.owner_id !== claims?.claims?.sub) return null;
  const [recipients, version] = await Promise.all([
    sb.from("assignment_recipients").select("student_id").eq("assignment_id", assignmentId).then((x) => x),
    typeof a.rubric_version === "number"
      ? sb.from("assignment_rubric_versions").select("weights, preset_key, snapshot").eq("assignment_id", assignmentId).eq("version", a.rubric_version).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);
  const s = (a.settings ?? {}) as Record<string, Record<string, unknown> | undefined>;
  const interview = (s.interview ?? {}) as Record<string, unknown>;
  const pedagogy = (s.pedagogy ?? {}) as Record<string, unknown>;
  const integrity = (s.integrity ?? {}) as Record<string, unknown>;
  const ext = (interview.external_knowledge ?? {}) as Record<string, unknown>;
  const access11y = (interview.accessibility ?? {}) as Record<string, unknown>;
  const presetKey = isPresetKey(pedagogy.preset_key) ? (pedagogy.preset_key as PresetKey) : null;
  const weights = isValidWeights(version.data?.weights)
    ? (version.data!.weights as Weights)
    : pedagogy.draft_weights && typeof pedagogy.draft_weights === "object"
      ? (pedagogy.draft_weights as Weights)
      : presetWeights(presetKey ?? "knowledge_understanding", settings.presetOverrides, isValidWeights);
  const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  return {
    ...base,
    assignmentId,
    status: (a.status as WizardInitial["status"]) ?? "draft",
    rubricVersion: typeof a.rubric_version === "number" ? a.rubric_version : null,
    draft: {
      ...base.draft,
      title: str(a.title),
      description: str(a.description),
      instructions: str(a.instructions),
      subject: str(pedagogy.subject),
      level: str(pedagogy.level),
      productType: str(pedagogy.product_type),
      language: a.language === "en" ? "en" : "he",
      dueAt: typeof a.due_at === "string" ? a.due_at : null,
      presetKey,
      weights,
      details: (pedagogy.details ?? {}) as RubricDetails,
      durationMinutes: Number(a.interview_duration_minutes ?? base.draft.durationMinutes),
      questionCount: Math.min(settings.limits.maxQuestionCount, Number(interview.question_count ?? base.draft.questionCount)),
      complexity: interview.complexity === "basic" || interview.complexity === "advanced" ? interview.complexity : "standard",
      allowDocumentReference: interview.allow_document_reference === true,
      externalAllowed: ext.allowed === true,
      externalScope: str(ext.scope),
      approvedMaterials: str(interview.approved_materials),
      mandatoryQuestions: list(interview.mandatory_questions),
      excludedTopics: list(interview.excluded_topics),
      extraTime: access11y.extra_time === true,
      accessibilityNotes: str(access11y.notes),
      audience: a.audience === "all_linked" ? "all_linked" : "recipients",
      recipientIds: (recipients.data ?? []).map((r) => str(r.student_id)),
      resultsVisibility: pedagogy.results_visibility === "immediate" || pedagogy.results_visibility === "hidden" ? pedagogy.results_visibility : "after_approval",
      camera: integrity.camera === "off" || integrity.camera === "on" ? integrity.camera : "required",
    },
  };
}

export const PRESET_KEYS_IN_ORDER: PresetKey[] = PRESETS.map((p) => p.key);

export interface AssessmentReviewData {
  block: Record<string, unknown> | null;
  review: { decision: "approved" | "adjusted" | "returned"; finalScore: number | null; proposedScore: number | null; reason: string | null; decidedAt: string } | null;
  history: Array<{ decision: string; finalScore: number | null; reason: string | null; decidedAt: string }>;
}

/** The pedagogy block of the interview's report and the lecturer's decisions on it (RLS: the assignment's lecturer). */
export async function getAssessmentReview(interviewId: string): Promise<AssessmentReviewData> {
  const empty: AssessmentReviewData = { block: null, review: null, history: [] };
  if (MOCK_MODE) return empty;
  const sb = await getSb();
  const [{ data: report }, { data: review }, history] = await Promise.all([
    sb.from("reports").select("rubric_result").eq("interview_id", interviewId).maybeSingle(),
    sb.from("assessment_reviews").select("decision, final_score, proposed_score, reason, decided_at").eq("interview_id", interviewId).maybeSingle(),
    sb.from("assessment_review_history").select("decision, final_score, reason, decided_at").eq("interview_id", interviewId).order("decided_at", { ascending: false }).then((x) => x),
  ]);
  const rr = (report?.rubric_result ?? null) as Record<string, unknown> | null;
  const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  return {
    block: rr && typeof rr.pedagogy === "object" ? (rr.pedagogy as Record<string, unknown>) : null,
    review: review
      ? {
          decision: review.decision as "approved" | "adjusted" | "returned",
          finalScore: num(review.final_score),
          proposedScore: num(review.proposed_score),
          reason: typeof review.reason === "string" ? review.reason : null,
          decidedAt: str(review.decided_at),
        }
      : null,
    history: (history.data ?? []).map((h) => ({ decision: str(h.decision), finalScore: num(h.final_score), reason: typeof h.reason === "string" ? h.reason : null, decidedAt: str(h.decided_at) })),
  };
}
