import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { isUuid } from "@/lib/english-unit/client/routes";
import { euPrefetch } from "@/lib/english-unit/server/call";
import { RoomScreen } from "@/components/english-unit/room/room";

export default async function SessionPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  if (!isUuid(id)) notFound();
  return <RoomScreen sessionId={id} initial={euPrefetch("student.session_view", { session_id: id })} />;
}
