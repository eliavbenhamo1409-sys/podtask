import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { isUuid } from "@/lib/english-unit/client/routes";
import { euPrefetch } from "@/lib/english-unit/server/call";
import { ContentSetScreen } from "@/components/english-unit/content/set-page";

/** One question set: reviewed and published here. */
export default async function ContentSetPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  if (!isUuid(id)) notFound();
  return <ContentSetScreen id={id} initial={euPrefetch("content.set_view", { set_id: id })} />;
}
