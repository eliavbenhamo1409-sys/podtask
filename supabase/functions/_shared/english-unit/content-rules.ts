/**
 * When content may reach a student. One place, used by the server when it
 * builds a session and by the content screens when they show a status.
 *
 * Two different acts stand behind a piece of content:
 *   - publishing: a content editor puts it in front of students;
 *   - review: a person with pedagogical authority stands behind it
 *     ("approved"). An AI draft is never self-approved.
 *
 * The rules:
 * - Learning and practice use published content from the practice bank,
 *   reviewed or not, as long as it was not rejected. The screens say that
 *   it is practice material.
 * - A simulation (exam mode) is a scored event. A clip and the sets that
 *   describe it reach a simulation only after a person approved them: an
 *   unverified analysis of a video never decides a simulation score. Part A
 *   and Part B sets may be used once published, but the result counts as a
 *   full simulation only when every piece of content behind it was approved
 *   (`results.ts`).
 * - The confidential bank never reaches learning or practice, and no voice
 *   model in those modes is ever given its questions or answers.
 * - A clip plays only through its provider's own player, and only when the
 *   rights allow at least that.
 */
import type { ContentBank, EuQuestionSetRow, EuVideoRow, PublicationStatus, ReviewStatus } from "./tables.ts";
import type { SessionMode } from "./types.ts";

interface Reviewable {
  bank: ContentBank;
  review_status: ReviewStatus;
  publication_status: PublicationStatus;
}

export function isApproved(content: Pick<Reviewable, "review_status">): boolean {
  return content.review_status === "approved";
}

/** The clip's record claims rights to play it: the provider's own player, or a licence. Anything else is never played, nor sent to a model. */
export function rightsAllowPlayback<V extends Pick<EuVideoRow, "rights_status">>(video: V): video is V & { rights_status: "embed_only" | "licensed" } {
  return video.rights_status === "embed_only" || video.rights_status === "licensed";
}

export function videoUsable(video: Pick<EuVideoRow, "bank" | "review_status" | "publication_status" | "rights_status">, mode: SessionMode): boolean {
  if (video.publication_status !== "published") return false;
  if (!rightsAllowPlayback(video)) return false;
  if (mode === "exam") return isApproved(video);
  return video.bank === "practice" && video.review_status !== "rejected";
}

export function questionSetUsable(set: Pick<EuQuestionSetRow, "part" | "bank" | "review_status" | "publication_status">, mode: SessionMode): boolean {
  if (set.publication_status !== "published") return false;
  if (set.review_status === "rejected") return false;
  if (set.bank === "confidential") return mode === "exam" && isApproved(set);
  // Part C sets describe a video: in a simulation, approval first.
  if (mode === "exam" && set.part === "C") return isApproved(set);
  return true;
}

/** What may be published. Returns the reasons it may not; empty means it may. */
export function publicationBlockers(
  content:
    | { kind: "video"; row: Pick<EuVideoRow, "bank" | "review_status" | "rights_status" | "availability" | "main_idea" | "key_facts"> }
    | { kind: "set"; row: Pick<EuQuestionSetRow, "part" | "bank" | "review_status" | "questions" | "answer_key"> },
): string[] {
  const blockers: string[] = [];
  const row = content.row;
  if (row.review_status === "rejected") blockers.push("rejected_in_review");
  // The confidential bank is exam material: nothing enters it unreviewed.
  if (row.bank === "confidential" && !isApproved(row)) blockers.push("not_approved_by_a_person");
  if (content.kind === "video") {
    const v = content.row;
    if (v.rights_status === "unverified") blockers.push("rights_not_established");
    if (v.rights_status === "not_permitted") blockers.push("use_not_permitted");
    if (!v.availability || !v.availability.embeddable) blockers.push("playback_not_verified");
    if (!v.main_idea.trim() || v.key_facts.length === 0) blockers.push("analysis_incomplete");
  } else {
    const s = content.row;
    if (s.questions.length !== 2 || s.questions.some((q) => !q.trim())) blockers.push("a_set_has_exactly_two_questions");
    if (s.part === "C" && (!s.answer_key || s.answer_key.questions.length !== 2)) blockers.push("answer_key_missing");
  }
  return blockers;
}

/**
 * What still stands between a piece of published content and a scored
 * simulation. Empty means a simulation may use it and count as full.
 */
export function simulationUseBlockers(content: Pick<Reviewable, "review_status" | "publication_status">): string[] {
  const blockers: string[] = [];
  if (content.publication_status !== "published") blockers.push("not_published");
  if (!isApproved(content)) blockers.push("not_approved_by_a_person");
  return blockers;
}
