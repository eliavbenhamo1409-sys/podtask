import { setRequestLocale } from "next-intl/server";
import { activityFilter } from "@/lib/english-unit/client/routes";
import { euPrefetch } from "@/lib/english-unit/server/call";
import { TeacherActivityScreen } from "@/components/english-unit/teacher/activity";

/** Practices and simulations: her students' latest sessions, of one class or kind when the address says so. */
export default async function TeacherActivityPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ class?: string | string[]; kind?: string | string[] }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const filter = activityFilter(await searchParams);
  return <TeacherActivityScreen filter={filter} initial={euPrefetch("teacher.activity_view", filter)} />;
}
