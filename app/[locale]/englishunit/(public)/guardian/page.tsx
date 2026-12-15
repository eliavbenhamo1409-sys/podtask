import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";
import type { Locale } from "@/lib/i18n/config";
import { euTranslator } from "@/lib/english-unit/i18n";
import { GuardianScreen } from "@/components/english-unit/legal/guardian";

/**
 * The page a guardian opens from a student's link. Nothing on it is for a
 * search engine, and it names no other address: it is kept out of indexes
 * and sends no referrer.
 */
export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await euTranslator(locale as Locale, "legal", "guardian");
  return { title: t("metaTitle"), robots: { index: false, follow: false }, referrer: "no-referrer" };
}

export default async function GuardianPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <GuardianScreen />;
}
