/**
 * How the student asked the host to address them: the grammatical gender of
 * the second person (Hebrew "אתה / את", Arabic "أنتَ / أنتِ"). Asked on the
 * mic-test screen, read by the interview room, which tells the host.
 *
 * Kept in `sessionStorage` per interview, like the preferred camera
 * (`lib/integrity/preferences.ts`): it never outlives the tab, and a shared
 * computer does not hand one student's choice to the next. There is no
 * column for it. It does reach the voice model as a room note, and on the
 * Realtime engine room notes echo back as user items, so the note is stored
 * in `interview_messages` as a `directive_echo` row (hidden from the report
 * screens and dropped by the grader and the integrity analysis, which all
 * filter the `[הודעת מערכת]` / `[SYSTEM NOTE]` prefix).
 *
 * English has no gendered second person, so the question is not asked for
 * English interviews and nothing is sent to the host.
 */

export type AddressForm = "masculine" | "feminine";

export const ADDRESS_FORMS: readonly AddressForm[] = ["masculine", "feminine"];

const KEY_PREFIX = "podtask.addressForm.";

/** Interview languages whose second person is gendered. */
export function addressFormApplies(language: string | null | undefined): boolean {
  return language !== "en";
}

function isAddressForm(value: unknown): value is AddressForm {
  return value === "masculine" || value === "feminine";
}

export function readAddressForm(interviewId: string): AddressForm | null {
  if (typeof window === "undefined" || !interviewId) return null;
  try {
    const value = window.sessionStorage.getItem(KEY_PREFIX + interviewId);
    return isAddressForm(value) ? value : null;
  } catch {
    return null;
  }
}

export function saveAddressForm(interviewId: string, form: AddressForm): void {
  if (typeof window === "undefined" || !interviewId) return;
  try {
    window.sessionStorage.setItem(KEY_PREFIX + interviewId, form);
  } catch {
    /* private mode: the choice lives in page state only */
  }
}
