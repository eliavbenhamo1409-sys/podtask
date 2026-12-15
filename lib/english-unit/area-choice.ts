/**
 * Which area the unit's address opens for an account that holds two: a
 * teacher's account also holds the student role (`sql-store.ts`), so the
 * same username and password can teach or practise.
 *
 * The person decides. The login page's tab records it at every sign-in (the
 * lecturer tab: her teacher's area; the student tab: practice), and the
 * link to the other area in each bar records the area it leads to. With
 * nothing recorded, the address opens the teacher's area, as it always has.
 *
 * Kept in this browser only (localStorage), as a preference: it grants
 * nothing. The `eu` function still decides by role what every action may
 * do, and an account with one area is never moved.
 *
 * Pure and free of imports, so the rule is tested on its own
 * (tests/english-unit/area-choice.test.ts). Roles are the `eu` function's
 * (`EuRole`): "student", "teacher", "content_admin", "eu_admin".
 */

/** The two areas one account can move between. */
export type EuArea = "student" | "teacher";

/** Every area a bar can link to: the content library is a third, for editors. */
export type EuAreaName = EuArea | "content";

export const AREA_KEY = "pt_eu_area";

/** The area a login tab picks: the lecturer tab, the teacher's; the student tab, practice. */
export function areaForLoginTab(tab: "student" | "lecturer"): EuArea {
  return tab === "lecturer" ? "teacher" : "student";
}

/** A stored value as an area, or null for anything else. */
export function asArea(value: unknown): EuArea | null {
  return value === "student" || value === "teacher" ? value : null;
}

/** Whether the unit's address takes this account on to the teacher's area: a teacher, unless she chose to practise. */
export function opensTeacherArea(roles: readonly string[], chosen: EuArea | null): boolean {
  return roles.includes("teacher") && chosen !== "student";
}

function edits(roles: readonly string[]): boolean {
  return roles.includes("content_admin") || roles.includes("eu_admin");
}

/**
 * The areas a bar links to, from the one it frames: practice and the
 * teacher's area link to each other, and the teacher's area to the content
 * library, which links back to it. A student's bar links to the content
 * library only for an editor who does not teach.
 */
export function otherAreas(current: EuAreaName, roles: readonly string[]): EuAreaName[] {
  if (current === "student") {
    if (roles.includes("teacher")) return ["teacher"];
    return edits(roles) ? ["content"] : [];
  }
  if (current === "teacher") {
    const areas: EuAreaName[] = [];
    if (roles.includes("student")) areas.push("student");
    if (edits(roles)) areas.push("content");
    return areas;
  }
  return roles.includes("teacher") ? ["teacher"] : [];
}

/** The part of the browser's Storage this needs: tests pass their own. */
export type AreaStore = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** This browser's localStorage, or null where there is none or it is refused (a private window, blocked storage). */
export function localStore(): AreaStore | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** The area recorded in this browser, or null when none is (or the storage cannot be read). */
export function readArea(store: AreaStore | null): EuArea | null {
  try {
    return asArea(store?.getItem(AREA_KEY));
  } catch {
    return null;
  }
}

/** Records an area, or clears the record with null. Storage that refuses is left as it is: the person can still choose again. */
export function writeArea(store: AreaStore | null, area: EuArea | null): void {
  try {
    if (area) store?.setItem(AREA_KEY, area);
    else store?.removeItem(AREA_KEY);
  } catch {
    // Storage refused: nothing is recorded, and the address keeps its default.
  }
}
