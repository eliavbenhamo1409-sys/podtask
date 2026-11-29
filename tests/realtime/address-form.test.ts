// How the host addresses the student (asked on the mic-test screen).
// Run from the repo root:
//   node --experimental-transform-types --import ./tests/integrity/register.mjs --test "tests/realtime/*.test.ts"
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addressFormRule,
  buildAddressFormDirective,
  buildFarewellInstructions,
  buildSilenceNudgeDirective,
  isHostDirective,
  withAddressForm,
} from "../../lib/realtime/host-directives.ts";
import { buildLiveFarewellDirective } from "../../lib/realtime/live-directives.ts";
import { addressFormApplies } from "../../lib/student/address-form.ts";

test("English has no gendered second person: nothing is asked or sent", () => {
  assert.equal(addressFormApplies("en"), false);
  assert.equal(addressFormApplies("he"), true);
  assert.equal(addressFormApplies("ar"), true);
  assert.equal(addressFormApplies(undefined), true);
  assert.equal(addressFormRule("en", "masculine"), "");
  assert.equal(buildAddressFormDirective("en", "masculine", "opening"), "");
  const note = buildSilenceNudgeDirective("en", 1);
  assert.equal(withAddressForm(note, "en", "masculine"), note);
});

test("Hebrew rule names the chosen form", () => {
  assert.match(addressFormRule("he", "masculine"), /לשון זכר/);
  assert.match(addressFormRule("he", "feminine"), /לשון נקבה/);
  assert.match(addressFormRule("ar", "masculine"), /masculine second-person forms in Arabic/);
});

test("the opening note is a directive and asks for the opening; the Live note asks for nothing", () => {
  const opening = buildAddressFormDirective("he", "masculine", "opening");
  const live = buildAddressFormDirective("he", "masculine", "live");
  // Its echo must be recognised, or it would be stored as a student answer.
  assert.ok(isHostDirective(opening));
  assert.ok(isHostDirective(live));
  assert.match(opening, /פתחי עכשיו את הראיון/);
  assert.doesNotMatch(live, /פתחי עכשיו/);
  assert.ok(isHostDirective(buildAddressFormDirective("ar", "feminine", "opening")));
  // Live appends are capped at 500 tokens; stay far below.
  assert.ok(live.length < 600);
});

test("later notes carry a short reminder; without a choice they are unchanged", () => {
  const note = buildSilenceNudgeDirective("he", 2);
  assert.equal(withAddressForm(note, "he", null), note);
  const steered = withAddressForm(note, "he", "masculine");
  assert.ok(steered.startsWith(note));
  assert.match(steered, /לשון זכר/);
  // Every server-side consumer drops echoes by this prefix.
  assert.ok(isHostDirective(steered));
  // A reminder, not the full rule: Live appends are capped at 500 tokens.
  assert.ok(steered.length - note.length < 30);
});

test("farewells drop the feminine default when a form was chosen", () => {
  const plain = buildFarewellInstructions("he", "tool", { studentSpoke: true });
  assert.match(plain, /נקבה כברירת מחדל/);
  const masc = buildFarewellInstructions("he", "tool", { studentSpoke: true, addressForm: "masculine" });
  assert.doesNotMatch(masc, /נקבה כברירת מחדל/);
  assert.match(masc, /לשון זכר/);
  const live = buildLiveFarewellDirective("he", "tool", { studentSpoke: true, addressForm: "masculine" });
  assert.match(live, /לשון זכר/);
  const liveEn = buildLiveFarewellDirective("en", "tool", { studentSpoke: true, addressForm: "masculine" });
  assert.doesNotMatch(liveEn, /masculine/);
});
