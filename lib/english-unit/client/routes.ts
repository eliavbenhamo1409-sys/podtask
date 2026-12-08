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
  teacherReviews: () => `${EU_BASE}/teacher/reviews`,
  teacherReview: (responseId: string) => `${EU_BASE}/teacher/reviews/${responseId}`,
} as const;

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
