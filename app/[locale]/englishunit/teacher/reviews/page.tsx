import { setRequestLocale } from "next-intl/server";
import { euPrefetch } from "@/lib/english-unit/server/call";
import { TeacherReviewsScreen } from "@/components/english-unit/teacher/reviews";

/** Assessments and reports: the answers of her students that wait for a teacher, and a report on each student. */
export default async function TeacherReviewsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <TeacherReviewsScreen initial={euPrefetch("teacher.review_queue", {})} reports={euPrefetch("teacher.report_index", {})} />;
}
