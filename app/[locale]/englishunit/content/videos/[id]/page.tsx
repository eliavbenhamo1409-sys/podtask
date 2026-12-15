import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { isUuid } from "@/lib/english-unit/client/routes";
import { euPrefetch } from "@/lib/english-unit/server/call";
import { ContentVideoScreen } from "@/components/english-unit/content/video";

/** One clip of Part C: played, checked, published and approved here. */
export default async function ContentVideoPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  if (!isUuid(id)) notFound();
  return <ContentVideoScreen id={id} initial={euPrefetch("content.video_view", { video_id: id })} />;
}
