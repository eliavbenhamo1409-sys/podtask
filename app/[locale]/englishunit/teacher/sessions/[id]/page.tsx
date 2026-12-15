import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { isUuid } from "@/lib/english-unit/client/routes";
import { euPrefetch } from "@/lib/english-unit/server/call";
import { TeacherSessionScreen } from "@/components/english-unit/teacher/session";

/**
 * One session of a student: its result, its answers, and the school's own
 * assessment. Nothing here hands over a recording: each answer's own page
 * does that, and logs it.
 */
export default async function TeacherSessionPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  if (!isUuid(id)) notFound();
  return <TeacherSessionScreen id={id} initial={euPrefetch("teacher.session_view", { session_id: id })} />;
}
