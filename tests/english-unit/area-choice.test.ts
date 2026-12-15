/**
 * Which area the unit's address opens (lib/english-unit/area-choice.ts).
 *
 * A teacher's account also holds the student role, so one username and
 * password can teach or practise. The unit's address used to take every
 * teacher to her area, whatever tab she signed in with; it now follows the
 * tab, or the last link between the areas she followed, and with nothing
 * recorded it keeps the old way.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { AREA_KEY, areaForLoginTab, asArea, localStore, opensTeacherArea, otherAreas, readArea, writeArea, type AreaStore } from "../../lib/english-unit/area-choice.ts";

const TEACHER = ["teacher", "student"];
const ADMIN = ["teacher", "student", "content_admin", "eu_admin"];
const STUDENT = ["student"];
const EDITOR = ["content_admin"];

function memoryStore(initial: Record<string, string> = {}): AreaStore & { items: Map<string, string> } {
  const items = new Map(Object.entries(initial));
  return {
    items,
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, String(value)),
    removeItem: (key) => void items.delete(key),
  };
}

const refusingStore: AreaStore = {
  getItem: () => {
    throw new Error("SecurityError");
  },
  setItem: () => {
    throw new Error("QuotaExceededError");
  },
  removeItem: () => {
    throw new Error("SecurityError");
  },
};

test("the login page's tabs pick the areas", () => {
  assert.equal(areaForLoginTab("student"), "student");
  assert.equal(areaForLoginTab("lecturer"), "teacher");
});

test("a teacher goes on to her area unless she chose to practise", () => {
  assert.equal(opensTeacherArea(TEACHER, null), true, "nothing recorded: the old way");
  assert.equal(opensTeacherArea(TEACHER, "teacher"), true);
  assert.equal(opensTeacherArea(TEACHER, "student"), false);
  assert.equal(opensTeacherArea(ADMIN, "student"), false);
  assert.equal(opensTeacherArea(ADMIN, null), true);
});

test("an account with one area is never moved by a choice", () => {
  for (const chosen of [null, "student", "teacher"] as const) {
    assert.equal(opensTeacherArea(STUDENT, chosen), false, String(chosen));
    assert.equal(opensTeacherArea(EDITOR, chosen), false, String(chosen));
    assert.equal(opensTeacherArea([], chosen), false, String(chosen));
  }
});

test("only the two areas are read back; anything else counts as no choice", () => {
  assert.equal(asArea("student"), "student");
  assert.equal(asArea("teacher"), "teacher");
  for (const value of ["content", "Student", " teacher", "", null, undefined, 1, {}]) {
    assert.equal(asArea(value), null, String(value));
  }
});

test("a choice is recorded, read back and cleared", () => {
  const store = memoryStore();
  assert.equal(readArea(store), null);
  writeArea(store, "student");
  assert.equal(store.items.get(AREA_KEY), "student");
  assert.equal(readArea(store), "student");
  writeArea(store, "teacher");
  assert.equal(readArea(store), "teacher");
  writeArea(store, null);
  assert.equal(store.items.has(AREA_KEY), false);
  assert.equal(readArea(store), null);
  assert.equal(readArea(memoryStore({ [AREA_KEY]: "admin" })), null, "a stray value is no choice");
});

test("storage that is missing or refuses never breaks a page", () => {
  assert.equal(localStore(), null, "no window here, as in the server's render");
  assert.equal(readArea(null), null);
  assert.doesNotThrow(() => writeArea(null, "student"));
  assert.equal(readArea(refusingStore), null);
  assert.doesNotThrow(() => writeArea(refusingStore, "teacher"));
  assert.doesNotThrow(() => writeArea(refusingStore, null));
});

test("practice and the teacher's area link to each other; editors reach the library", () => {
  assert.deepEqual(otherAreas("student", TEACHER), ["teacher"]);
  assert.deepEqual(otherAreas("teacher", TEACHER), ["student"]);
  assert.deepEqual(otherAreas("student", ADMIN), ["teacher"]);
  assert.deepEqual(otherAreas("teacher", ADMIN), ["student", "content"]);
  assert.deepEqual(otherAreas("content", ADMIN), ["teacher"]);
  assert.deepEqual(otherAreas("content", EDITOR), []);
  assert.deepEqual(otherAreas("student", ["student", "content_admin"]), ["content"]);
});

test("a student's bar has no link to an area she does not hold", () => {
  assert.deepEqual(otherAreas("student", STUDENT), []);
  assert.deepEqual(otherAreas("student", []), []);
  assert.deepEqual(otherAreas("teacher", ["teacher"]), [], "no practice link without the student role");
});
