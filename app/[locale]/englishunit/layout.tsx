import type { ReactNode } from "react";
import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";
import type { Locale } from "@/lib/i18n/config";
import { euTranslator } from "@/lib/english-unit/i18n";
import { EuProvider } from "@/lib/english-unit/client/provider";
import { euBackendKind } from "@/lib/english-unit/server/backend";
import { EuRoot } from "@/components/english-unit/shell/eu-root";

/**
 * The English Unit: an environment of its own inside Podtask. Everything
 * below this layout uses the unit's design tokens (`EuRoot`), its own
 * messages (each section's layout) and its own data layer (`EuProvider`),
 * so nothing here changes any other screen of the product.
 */
interface Props {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}

export async function generateMetadata({ params }: Pick<Props, "params">): Promise<Metadata> {
  const { locale } = await params;
  const t = await euTranslator(locale as Locale, "shell", "meta");
  return { title: { default: t("title"), template: `%s · ${t("title")}` }, description: t("description") };
}

export default async function EnglishUnitLayout({ children, params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <EuRoot>
      <EuProvider backend={euBackendKind()}>{children}</EuProvider>
    </EuRoot>
  );
}
