import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { EU_AREAS } from "@/lib/english-unit/i18n";
import { EuMessages } from "@/lib/english-unit/server/messages";

/**
 * Development only: the component gallery and the hardware harness. Outside
 * `next dev` every page below answers 404.
 */
export default async function DevLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
  if (process.env.NODE_ENV !== "development") notFound();
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <EuMessages locale={locale} areas={EU_AREAS}>
      {children}
    </EuMessages>
  );
}
