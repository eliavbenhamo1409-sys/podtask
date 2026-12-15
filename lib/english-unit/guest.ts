/**
 * Guest accounts and the unit's pages.
 *
 * The `eu` function gives a guest account no role at all, by the platform's
 * own rule (`private.is_guest_email`, applied in `sql-store.ts`): guest
 * sessions (`…@guest.podtask.app`), anonymous sign-ins
 * (`anon-…@guest.podtask.local`), and an account without an address. Every
 * action then answers 403, which the screens showed as "this account has no
 * access … talk to your teacher": a dead end for a visitor who once pressed
 * "continue as guest" on the main site and is still signed in that way (the
 * owner's own browser on podtask.org, 2026-12-15). The pages apply the same
 * rule to the signed-in session to say what happened instead, and offer the
 * sign-in that brings her back. The rule only picks the words: the function
 * still decides, and nothing here opens anything to a guest.
 *
 * No imports: the tests load this file directly.
 */

/** The code a screen gets in place of the function's refusal when the signed-in account is a guest. */
export const GUEST_ACCOUNT = "guest_account";

/** The platform's guest rule, the same as `isGuestEmail` in `sql-store.ts`. */
export function isGuestEmail(email: unknown): boolean {
  if (typeof email !== "string" || email.trim() === "") return true;
  const address = email.trim();
  return /@guest\.podtask\.(app|local)$/i.test(address) || /^anon-/i.test(address);
}

/** A 403 to a guest account is the guest's refusal; every other answer keeps its code. */
export function refusalCode(code: string, status: number, email: unknown): string {
  return status === 403 && isGuestEmail(email) ? GUEST_ACCOUNT : code;
}
