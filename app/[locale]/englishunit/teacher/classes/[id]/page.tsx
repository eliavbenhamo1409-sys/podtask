import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { isUuid } from "@/lib/english-unit/client/routes";
import { euPrefetch } from "@/lib/english-unit/server/call";
import { TeacherClassScreen } from "@/components/english-unit/teacher/class";

/** One of a teacher's classes: its students, its picture, and its settings. */
export default async function TeacherClassPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  if (!isUuid(id)) notFound();
  return <TeacherClassScreen id={id} initial={euPrefetch("teacher.class_view", { class_id: id })} />;
}
