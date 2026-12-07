/**
 * When content may reach a student. One place, used by the server when it
 * builds a session and by the content screens when they show a status.
 *
 * - Anything that describes a video (the clip itself and its question
 *   sets) reaches students only after a person approved it AND it was
 *   published. An AI analysis is a draft; it is never self-approved.
 * - Part A and Part B question sets reach learning and practice once
 *   published. In a simulation they may be used too, but the result counts
 *   as a full simulation only when every piece of content behind it was
 *   approved by a person.
 * - The confidential bank never reaches learning or practice, and no voice
 *   model in those modes is ever given its questions or answers.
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

export function videoUsable(video: Pick<EuVideoRow, "bank" | "review_status" | "publication_status" | "rights_status">, mode: SessionMode): boolean {
  if (video.publication_status !== "published" || !isApproved(video)) return false;
  if (video.rights_status !== "embed_only" && video.rights_status !== "licensed") return false;
  if (video.bank === "confidential") return mode === "exam";
  return true;
}

export function questionSetUsable(set: Pick<EuQuestionSetRow, "part" | "bank" | "review_status" | "publication_status">, mode: SessionMode): boolean {
  if (set.publication_status !== "published") return false;
  if (set.bank === "confidential") return mode === "exam" && isApproved(set);
  // Part C sets describe a video: approval first, in every mode.
  if (set.part === "C") return isApproved(set);
  return true;
}

/** What may be published. Returns the reasons it may not; empty means it may. */
export function publicationBlockers(
  content: { kind: "video"; row: Pick<EuVideoRow, "review_status" | "rights_status" | "availability" | "main_idea" | "key_facts"> } | { kind: "set"; row: Pick<EuQuestionSetRow, "part" | "review_status" | "questions" | "answer_key"> },
): string[] {
  const blockers: string[] = [];
  if (content.kind === "video") {
    const v = content.row;
    if (!isApproved(v)) blockers.push("not_approved_by_a_person");
    if (v.rights_status === "unverified") blockers.push("rights_not_established");
    if (v.rights_status === "not_permitted") blockers.push("use_not_permitted");
    if (!v.availability || !v.availability.embeddable) blockers.push("playback_not_verified");
    if (!v.main_idea.trim() || v.key_facts.length === 0) blockers.push("analysis_incomplete");
  } else {
    const s = content.row;
    if (s.questions.length !== 2 || s.questions.some((q) => !q.trim())) blockers.push("a_set_has_exactly_two_questions");
    if (s.part === "C") {
      if (!isApproved(s)) blockers.push("not_approved_by_a_person");
      if (!s.answer_key || s.answer_key.questions.length !== 2) blockers.push("answer_key_missing");
    }
  }
  return blockers;
}
