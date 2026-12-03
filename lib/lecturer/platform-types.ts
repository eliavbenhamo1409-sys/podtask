/**
 * UI shapes of the lecturer workspace (new-style assignments, linked
 * students, invitations, saved rubrics, assessment reviews). Rows come from
 * the platform RPCs and RLS-filtered reads, see
 * supabase/migrations/20261203000001_pedagogical_platform.sql.
 */
import type { CriterionKey, PresetKey, Weights } from "@/lib/pedagogy";

export type LecturerApproval = "none" | "pending" | "approved" | "rejected";

export interface MyAccess {
  role: "student" | "lecturer" | "guest";
  status: "active" | "suspended" | "deletion_requested";
  lecturerApproval: LecturerApproval;
  decisionNote: string | null;
  isSuperAdmin: boolean;
  /** False on a database without the platform migration. */
  platformEnabled: boolean;
}

export interface LinkedStudent {
  linkId: string;
  studentId: string;
  fullName: string;
  email: string;
  username: string | null;
  status: "active" | "ended";
  source: "admin" | "invitation" | "legacy";
  createdAt: string;
  endedAt: string | null;
  submissions: number;
  completed: number;
}

export interface Invitation {
  id: string;
  email: string | null;
  note: string | null;
  maxUses: number;
  useCount: number;
  expiresAt: string;
  revokedAt: string | null;
  createdAt: string;
  /** Not revoked, not expired, uses left (computed on the server at request time). */
  open: boolean;
}

export interface SavedRubric {
  id: string;
  name: string;
  presetKey: PresetKey | null;
  weights: Weights;
  details: RubricDetails;
  updatedAt: string;
}

export type RubricDetails = Partial<Record<CriterionKey, { notes?: string; descriptors?: Partial<Record<"1" | "2" | "3" | "4", string>> }>>;

export interface InterviewEngineLimits {
  defaultQuestionCount: number;
  maxQuestionCount: number;
  defaultDurationMinutes: number;
  maxDurationMinutes: number;
}

export type Audience = "recipients" | "all_linked";
export type ResultsVisibility = "after_approval" | "immediate" | "hidden";
export type Complexity = "basic" | "standard" | "advanced";

/** Everything the wizard edits; mirrors the payload of lecturer_save_assignment. */
export interface AssignmentDraft {
  title: string;
  description: string;
  instructions: string;
  subject: string;
  level: string;
  productType: string;
  language: "he" | "en";
  dueAt: string | null;
  presetKey: PresetKey | null;
  weights: Weights;
  details: RubricDetails;
  durationMinutes: number;
  questionCount: number;
  complexity: Complexity;
  allowDocumentReference: boolean;
  externalAllowed: boolean;
  externalScope: string;
  approvedMaterials: string;
  mandatoryQuestions: string[];
  excludedTopics: string[];
  extraTime: boolean;
  accessibilityNotes: string;
  audience: Audience;
  recipientIds: string[];
  resultsVisibility: ResultsVisibility;
  camera: "off" | "on" | "required";
}

export interface WorkspaceAssignment {
  id: string;
  title: string;
  status: "draft" | "published" | "closed" | "archived";
  presetKey: PresetKey | null;
  rubricVersion: number | null;
  audience: Audience;
  recipients: number;
  submissions: number;
  completed: number;
  awaitingReview: number;
  dueAt: string | null;
  updatedAt: string;
}

export interface WizardInitial {
  assignmentId: string | null;
  status: "draft" | "published" | "closed" | "archived" | null;
  draft: AssignmentDraft;
  rubricVersion: number | null;
  access: MyAccess;
  students: LinkedStudent[];
  rubrics: SavedRubric[];
  presetOverrides: unknown;
  limits: InterviewEngineLimits;
}
