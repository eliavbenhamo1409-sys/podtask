import "server-only";
import type { ReactNode } from "react";
import { NextIntlClientProvider } from "next-intl";
import type { Locale } from "@/lib/i18n/config";
import { loadEuMessages, type EuArea } from "@/lib/english-unit/i18n";

/**
 * Provides the unit's messages for one section. Only the areas named here
 * are sent to the browser for that section, and none of the app's main
 * catalogue is repeated: below this provider, components use the unit's own
 * namespaces (euShell, eu, euSession, ...) and nothing else.
 */
export async function EuMessages({ locale, areas, children }: { locale: string; areas: readonly EuArea[]; children: ReactNode }) {
  const messages = await loadEuMessages(locale as Locale, areas);
  return (
    <NextIntlClientProvider locale={locale} messages={messages}>
      {children}
    </NextIntlClientProvider>
  );
}
