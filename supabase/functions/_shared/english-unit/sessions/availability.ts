/**
 * What an answer is, at the moment it is submitted.
 *
 * Decided from positive evidence only: what the server itself saw happen
 * (`EuResponseRow.log`) and the files it holds. The absence of a file is
 * never evidence of anything. An answer is "missing", which the exam scores
 * as zero, only when nothing was recorded, no recording was ever under way,
 * and the student skipped it or its time ran out.
 *
 * The table, first row that matches:
 *
 *   1  at least one committed file                              recorded
 *   2  no file, the clip could not be played                    content_unavailable
 *   3  no file, a recording was started or an upload failed
 *      after the last deleted answer (or with none deleted)     technical_failure
 *   4  no file, no recording under way, skipped or out of time  missing
 *   5  no file, no evidence, the student says she is done       refused: nothing_recorded
 *
 * Rows 2 and 3 are never counted against the student (`scoring.ts`).
 */
import type { SubmitReason } from "../api/types.ts";
import type { ResponseAvailability } from "../scoring.ts";
import type { ResponseEvent } from "../tables.ts";

type LoggedEvent = Pick<ResponseEvent, "type">;

export type AvailabilityDecision =
  | {
      ok: true;
      row: 1 | 2 | 3 | 4;
      availability: ResponseAvailability;
      /** The event to add to the answer's log: only a row 4 decision is itself something that happened. */
      event: "skipped" | "time_expired" | null;
    }
  | { ok: false; row: 5; code: "nothing_recorded" };

/**
 * A recording was started, or an upload failed, and no answer was deleted
 * since: something was under way that never became a file.
 */
export function recordingUnderWay(log: readonly LoggedEvent[]): boolean {
  let underWay = false;
  for (const event of log) {
    if (event.type === "discarded") underWay = false;
    else if (event.type === "recording_started" || event.type === "upload_failed") underWay = true;
  }
  return underWay;
}

export function decideAvailability(input: { files: number; log: readonly LoggedEvent[]; reason: SubmitReason }): AvailabilityDecision {
  if (input.files >= 1) return { ok: true, row: 1, availability: "recorded", event: null };
  if (input.log.some((event) => event.type === "clip_failed")) return { ok: true, row: 2, availability: "content_unavailable", event: null };
  if (recordingUnderWay(input.log)) return { ok: true, row: 3, availability: "technical_failure", event: null };
  if (input.reason === "skipped" || input.reason === "time_expired") return { ok: true, row: 4, availability: "missing", event: input.reason };
  return { ok: false, row: 5, code: "nothing_recorded" };
}
