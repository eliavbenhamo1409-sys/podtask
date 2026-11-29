/**
 * The Ocean skin (DESIGN.md): the new Podtask identity, layered over the
 * "forest" layouts. It is an opt-in, like the GPT-Live engine:
 *
 *   - a browser that opens /test gets it (cookie `pt_skin=ocean`), and
 *     `/test?off` takes it away again (`pt_skin=off`);
 *   - non-production deployments (test.podtask.org, local dev) show it to
 *     everyone who has not switched it off;
 *   - everyone else on podtask.org keeps the current look.
 *
 * `<html data-skin="ocean">` scopes its CSS (`styles/themes/ocean/*.css`);
 * components read it from `useSkin()` (client) or `getSkin()` (server).
 * An Ocean browser always runs the forest layouts underneath.
 */
export const SKINS = ["default", "ocean"] as const;
export type SkinId = (typeof SKINS)[number];

export const SKIN_COOKIE = "pt_skin";
/** One year: the opt-in is a preference, not a session. */
export const SKIN_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

/**
 * Server only: whether a visitor without a skin cookie gets Ocean. Vercel
 * sets VERCEL_ENV to "production" on podtask.org and "preview" on
 * test.podtask.org; local dev has none.
 */
export function oceanByDefault(): boolean {
  return process.env.VERCEL_ENV !== "production";
}

export function resolveSkin(cookie: string | undefined): SkinId {
  if (cookie === "ocean") return "ocean";
  if (cookie === "off") return "default";
  return oceanByDefault() ? "ocean" : "default";
}

/** Written by /test (`on`) and /test?off (`off`), client side. */
export function writeSkinCookie(on: boolean): void {
  document.cookie = `${SKIN_COOKIE}=${on ? "ocean" : "off"}; path=/; max-age=${SKIN_COOKIE_MAX_AGE}; SameSite=Lax`;
}

/** Browser chrome colour (mobile address bar) for Ocean. */
export const OCEAN_THEME_COLOR = "#F6F5F1";
