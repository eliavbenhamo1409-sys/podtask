/**
 * A guest account on the unit's pages (lib/english-unit/guest.ts).
 *
 * The `eu` function gives a guest account no role, so every action answers
 * 403. The pages used to show that as "this account has no access … talk to
 * your teacher", a dead end for a visitor still signed in from the main
 * site's "continue as guest". They now tell a guest what happened and offer
 * the sign-in that comes back; any other refusal keeps its code.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { GUEST_ACCOUNT, isGuestEmail, refusalCode } from "../../lib/english-unit/guest.ts";

test("the platform's guest addresses are guests, and an account without an address counts as one", () => {
  for (const email of ["guest-7f4865fd@guest.podtask.app", "GUEST-1@Guest.Podtask.App", " guest-2@guest.podtask.app ", "anon-123@guest.podtask.local", "", "   ", null, undefined]) {
    assert.equal(isGuestEmail(email), true, String(email));
  }
});

test("a real address is not a guest's, whatever its words", () => {
  for (const email of ["teacher@school.org.il", "test.student@users.podtask.app", "someone@gmail.com", "guest@school.org.il", "guest.podtask.app@gmail.com"]) {
    assert.equal(isGuestEmail(email), false, email);
  }
});

test("a refusal to a guest account becomes the guest's refusal", () => {
  assert.equal(refusalCode("forbidden", 403, "guest-7f4865fd@guest.podtask.app"), GUEST_ACCOUNT);
  assert.equal(refusalCode("request_failed", 403, null), GUEST_ACCOUNT);
});

test("every other answer keeps its code: a real account's refusal, and a guest's other answers", () => {
  assert.equal(refusalCode("forbidden", 403, "teacher@school.org.il"), "forbidden");
  assert.equal(refusalCode("not_found", 404, "guest-7f4865fd@guest.podtask.app"), "not_found");
  assert.equal(refusalCode("not_onboarded", 422, "guest-7f4865fd@guest.podtask.app"), "not_onboarded");
  assert.equal(refusalCode("not_signed_in", 401, null), "not_signed_in");
});
