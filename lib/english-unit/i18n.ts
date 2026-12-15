/**
 * Messages of the English Unit.
 *
 * They live apart from the app's main catalogue on purpose: the root layout
 * sends its whole catalogue to every page, so adding the unit's strings there
 * would make every existing screen heavier. Instead each section of the unit
 * loads only its own areas, in its own layout, and provides them to its
 * client components.
 *
 * One file per area and locale: `lib/i18n/messages/english-unit/<area>.<locale>.json`.
 * Each file owns exactly one top-level namespace:
 *   shell    euShell     header, navigation, footer, shared states
 *   device   euDevice    microphone, speaker and clip checks, recording errors
 *   student  eu          home, onboarding, practice, progress, project, results
 *   session  euSession   the session and simulation screens
 *   teacher  euTeacher   the teacher's screens
 *   content  euContent   the content library
 *   legal    euLegal     the notice a student reads, the guardian's page, privacy, the accessibility statement
 */
import { createTranslator } from "next-intl";
import type { Locale } from "@/lib/i18n/config";

export const EU_AREAS = ["shell", "device", "student", "session", "teacher", "content", "legal"] as const;
export type EuArea = (typeof EU_AREAS)[number];

export const EU_NAMESPACE: Record<EuArea, string> = {
  shell: "euShell",
  device: "euDevice",
  student: "eu",
  session: "euSession",
  teacher: "euTeacher",
  content: "euContent",
  legal: "euLegal",
};

type Messages = Record<string, unknown>;

/** The messages of the given areas, merged (each area contributes its one namespace). */
export async function loadEuMessages(locale: Locale, areas: readonly EuArea[]): Promise<Messages> {
  const parts = await Promise.all(
    areas.map(async (area) => (await import(`@/lib/i18n/messages/english-unit/${area}.${locale}.json`)).default as Messages),
  );
  return Object.assign({}, ...parts);
}

/**
 * A translator for server components: `const t = await euTranslator(locale, "student", "home")`
 * reads keys under `eu.home`. Client components use `useTranslations("eu.home")`
 * below the section's provider.
 */
export async function euTranslator(locale: Locale, area: EuArea, path?: string) {
  const messages = await loadEuMessages(locale, [area]);
  const namespace = path ? `${EU_NAMESPACE[area]}.${path}` : EU_NAMESPACE[area];
  return createTranslator({ locale, messages, namespace } as Parameters<typeof createTranslator>[0]);
}
