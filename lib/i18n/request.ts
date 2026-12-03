import { getRequestConfig } from "next-intl/server";
import { defaultLocale, type Locale, locales } from "./config";

/**
 * Messages = the main catalogue (`messages/<locale>.json`) plus one file per
 * platform area (`messages/platform/<area>.<locale>.json`). Each area file
 * owns exactly one top-level namespace (platformAuth, platformAdmin,
 * platformLecturer, platformStudent, pedagogy), so areas can be edited
 * independently without touching the main catalogue.
 */
export const PLATFORM_AREAS = ["auth", "admin", "lecturer", "student", "pedagogy"] as const;

export default getRequestConfig(async ({ requestLocale }) => {
  const requested = (await requestLocale) ?? defaultLocale;
  const locale = (locales as readonly string[]).includes(requested)
    ? (requested as Locale)
    : defaultLocale;

  const base = (await import(`./messages/${locale}.json`)).default as Record<string, unknown>;
  const areas = await Promise.all(
    PLATFORM_AREAS.map(async (area) => (await import(`./messages/platform/${area}.${locale}.json`)).default as Record<string, unknown>),
  );
  return {
    locale,
    messages: Object.assign({}, base, ...areas),
  };
});

export { locales, defaultLocale };
