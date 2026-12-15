import { setRequestLocale } from "next-intl/server";
import { euPrefetch } from "@/lib/english-unit/server/call";
import { ContentLibrary } from "@/components/english-unit/content/library";

/** The content library: what students may get, and what each piece still needs. */
export default async function ContentLibraryPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <ContentLibrary initial={euPrefetch("content.home", {})} />;
}
