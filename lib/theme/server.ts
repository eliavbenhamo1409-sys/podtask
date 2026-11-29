import { cookies } from "next/headers";
import { THEME_COOKIE, resolveTheme, type ThemeId } from "./config";
import { SKIN_COOKIE, resolveSkin, type SkinId } from "./skin";

/** The visitor's skin (Ocean opt-in), for server components and the layout. */
export async function getSkin(): Promise<SkinId> {
  const store = await cookies();
  return resolveSkin(store.get(SKIN_COOKIE)?.value);
}

/**
 * The visitor's theme, for server components and the root layout. Ocean is
 * built on the forest layouts, so an Ocean browser always gets "forest".
 */
export async function getTheme(): Promise<ThemeId> {
  const store = await cookies();
  if (resolveSkin(store.get(SKIN_COOKIE)?.value) === "ocean") return "forest";
  return resolveTheme(store.get(THEME_COOKIE)?.value);
}
