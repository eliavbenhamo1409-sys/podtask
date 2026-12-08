/**
 * The unit's addresses, in one place. Paths are without the locale: the
 * app's `Link` and router (lib/i18n/navigation) add it.
 *
 * Only pages that exist are listed. A screen links to nothing else, so no
 * button or tab can lead nowhere.
 */
import type { ExamPart } from "@/lib/english-unit/types";

export const EU_BASE = "/englishunit";

export const euRoutes = {
  home: () => EU_BASE,
  practice: (part: ExamPart) => `${EU_BASE}/practice/${part.toLowerCase()}`,
  simulation: () => `${EU_BASE}/simulation`,
  session: (id: string) => `${EU_BASE}/session/${id}`,
  results: (id: string) => `${EU_BASE}/results/${id}`,
  content: () => `${EU_BASE}/content`,
  contentVideo: (id: string) => `${EU_BASE}/content/videos/${id}`,
  contentVideoNew: () => `${EU_BASE}/content/videos/new`,
  contentSet: (id: string) => `${EU_BASE}/content/sets/${id}`,
  teacher: () => `${EU_BASE}/teacher`,
  teacherClass: (id: string) => `${EU_BASE}/teacher/classes/${id}`,
  /** Practices and simulations, optionally of one class or of one kind (the server filters: the list is capped after it). */
  teacherActivity: (filter: { classId?: string; kind?: ActivityKind } = {}) => {
    const query = new URLSearchParams();
    if (filter.classId) query.set("class", filter.classId);
    if (filter.kind) query.set("kind", filter.kind);
    const rest = query.toString();
    return `${EU_BASE}/teacher/activity${rest ? `?${rest}` : ""}`;
  },
  teacherStudent: (id: string) => `${EU_BASE}/teacher/students/${id}`,
  teacherStudentReport: (id: string) => `${EU_BASE}/teacher/students/${id}/report`,
  teacherSession: (id: string) => `${EU_BASE}/teacher/sessions/${id}`,
  teacherReviews: () => `${EU_BASE}/teacher/reviews`,
  teacherReview: (responseId: string) => `${EU_BASE}/teacher/reviews/${responseId}`,
} as const;

/** The activity list's kinds: practice (one part or one skill) and simulations. */
export type ActivityKind = "practice" | "simulation";

/** The activity filter an address names; anything else is no filter. */
export function activityFilter(params: { class?: string | string[]; kind?: string | string[] }): { class_id?: string; kind?: ActivityKind } {
  const classId = typeof params.class === "string" && isUuid(params.class) ? params.class : undefined;
  const kind = params.kind === "practice" || params.kind === "simulation" ? params.kind : undefined;
  return { ...(classId ? { class_id: classId } : {}), ...(kind ? { kind } : {}) };
}

/** The exam part a `/practice/<part>` address names, or null. */
export function partFromParam(value: string | undefined): ExamPart | null {
  const upper = (value ?? "").toUpperCase();
  return upper === "A" || upper === "B" || upper === "C" ? upper : null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** An id as the server would accept it. A page with any other id shows "not found" without asking the server. */
export function isUuid(value: string | undefined): value is string {
  return typeof value === "string" && UUID.test(value);
}
