import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { isUuid } from "@/lib/english-unit/client/routes";
import { euPrefetch } from "@/lib/english-unit/server/call";
import { EuMessages } from "@/lib/english-unit/server/messages";
import { TeacherReportDocument, TeacherReportScreen } from "@/components/english-unit/teacher/report";

/**
 * A report on one of her students, to print or keep as a PDF. The bar above
 * it speaks the interface's language; the report itself is in Hebrew
 * whatever the interface's language is (spec §20), so it gets the unit's
 * Hebrew messages of its own.
 */
export default async function TeacherStudentReportPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  if (!isUuid(id)) notFound();
  const initial = euPrefetch("teacher.student_report", { student_id: id });
  return (
    <TeacherReportScreen id={id} initial={initial}>
      <EuMessages locale="he" areas={["shell", "teacher"]}>
        <TeacherReportDocument id={id} initial={initial} />
      </EuMessages>
    </TeacherReportScreen>
  );
}
