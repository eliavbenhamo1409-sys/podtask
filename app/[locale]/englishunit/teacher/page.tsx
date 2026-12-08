import { setRequestLocale } from "next-intl/server";
import { euPrefetch } from "@/lib/english-unit/server/call";
import { TeacherHomeScreen } from "@/components/english-unit/teacher/home";

/** A teacher's home: her classes, and the form that opens one. */
export default async function TeacherHomePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <TeacherHomeScreen initial={euPrefetch("teacher.home", {})} />;
}
