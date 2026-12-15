import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { isUuid } from "@/lib/english-unit/client/routes";
import { euPrefetch } from "@/lib/english-unit/server/call";
import { TeacherStudentScreen } from "@/components/english-unit/teacher/student";

/** One of her students: progress by skill, history, and the school's own assessments. */
export default async function TeacherStudentPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  if (!isUuid(id)) notFound();
  return <TeacherStudentScreen id={id} initial={euPrefetch("teacher.student_view", { student_id: id })} />;
}
