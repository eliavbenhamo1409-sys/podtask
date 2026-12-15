/**
 * Consent: what a student has to have on record before the unit records
 * her, and before her voice is sent to an AI service.
 *
 * Two separate things:
 *   notice         The student read what is recorded, who can listen, what
 *                  her teacher sees, how AI is used, what is remembered about
 *                  her practice, what happens to her project, how long things
 *                  are kept and how to delete them. Needed before the first
 *                  recording. Her own act.
 *   ai_processing  Her voice may be sent to AI services (Aria's live voice,
 *                  the automatic assessment). Students here are 15 to 18, so
 *                  her own click is not enough: a guardian (through a link
 *                  she passes on) or her school (a teacher records that the
 *                  school holds the guardians' consent) stands behind it.
 *
 * Without AI consent the unit still works: questions are read by the
 * device's own voice, answers are recorded and measured by code, and a
 * teacher assesses them. Nothing is sent to an AI service.
 *
 * These rules are a product decision that awaits legal confirmation
 * (PRIVACY-AND-SECURITY.md); they are kept in this one file so that a
 * stricter or different rule is a change in one place.
 */
import type { EuStore } from "./store.ts";
import type { ConsentBasis, ConsentScope, EuConsentRow } from "./tables.ts";

/**
 * The notice text is versioned. A changed notice has to be read again.
 * 2026.12.2 added what a teacher sees, what Aria remembers, what happens to
 * her project, and what each kind of deletion leaves behind. 2026.12.3 added
 * Aria's live conversation and the natural reading voice (item "voice"),
 * and names their provider, OpenAI. 2026.12.4 says how a simulation is read:
 * from recordings made in advance in that voice, the same for every student
 * with or without approval for AI, with nothing of hers sent while they play.
 */
export const CONSENT_NOTICE_VERSION = "2026.12.4";

export const CONSENT_POLICY = {
  /** Who can stand behind AI processing of a student's voice. Never the student alone. */
  aiProcessingBases: ["guardian", "school", "staff"] as readonly ConsentBasis[],
  /** How long a guardian link stays valid. */
  guardianLinkDays: 14,
  /** Anyone may withdraw: the student, a guardian, the school. Withdrawal takes effect at once. */
  needsConfirmation: true,
} as const;

export interface ConsentState {
  /** The current notice was read. */
  notice: boolean;
  ai: "granted" | "missing" | "withdrawn";
  aiBasis: ConsentBasis | null;
  /** Who said no, when `ai` is "withdrawn": the student, a guardian through a link, or the school. It decides who can say yes again. */
  aiNoBy: ConsentBasis | null;
  noticeVersion: string;
}

function latest(rows: readonly EuConsentRow[], scope: ConsentScope): EuConsentRow | null {
  let found: EuConsentRow | null = null;
  for (const row of rows) {
    if (row.scope !== scope) continue;
    if (!found || row.created_at > found.created_at) found = row;
  }
  return found;
}

/** The consent in force, from all of a student's consent rows (append-only; the latest row per scope decides). */
export function consentState(rows: readonly EuConsentRow[]): ConsentState {
  const notice = latest(rows, "notice");
  const ai = latest(rows, "ai_processing");
  const aiGranted = ai !== null && ai.decision === "granted" && CONSENT_POLICY.aiProcessingBases.includes(ai.basis);
  return {
    notice: notice !== null && notice.decision === "granted" && notice.notice_version === CONSENT_NOTICE_VERSION,
    ai: ai === null ? "missing" : aiGranted ? "granted" : ai.decision === "withdrawn" ? "withdrawn" : "missing",
    aiBasis: aiGranted && ai ? ai.basis : null,
    aiNoBy: ai !== null && ai.decision === "withdrawn" ? ai.basis : null,
    noticeVersion: CONSENT_NOTICE_VERSION,
  };
}

export async function loadConsent(store: EuStore, studentId: string): Promise<ConsentState> {
  return consentState(await store.find("eu_consents", { where: { student_id: studentId } }));
}

/**
 * Whether the school may record AI consent for a student now, from all of
 * her consent rows. The school never turns a "no" into a "yes": a
 * withdrawal by the student or by a guardian stands until a guardian says
 * yes through a new link. Only the school's own withdrawal can be undone by
 * the school. A "yes" already in force needs nothing more.
 */
export function schoolMayRecordAi(rows: readonly EuConsentRow[]): boolean {
  const ai = latest(rows, "ai_processing");
  if (ai === null) return true;
  if (ai.decision === "withdrawn") return ai.basis === "school";
  return !CONSENT_POLICY.aiProcessingBases.includes(ai.basis);
}

/** A recording may be made. */
export function mayRecord(state: ConsentState): boolean {
  return state.notice;
}

/** The student's voice may be sent to an AI service. */
export function mayUseAi(state: ConsentState): boolean {
  return state.notice && state.ai === "granted";
}
