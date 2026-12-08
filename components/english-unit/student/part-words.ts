/**
 * Small rules about an exam part's card that several student pages share.
 * Kept apart from the pages themselves, so that a page using one does not
 * load another page's code.
 */

/** Why a part cannot be practised now, in words. Only content can make a part unavailable. */
export function unavailableKey(blockers: readonly string[]): "no_published_sets" | "no_published_clip" | "other" {
  if (blockers.includes("no_published_clip")) return "no_published_clip";
  if (blockers.includes("no_published_sets")) return "no_published_sets";
  return "other";
}
