import { setRequestLocale } from "next-intl/server";
import { euPrefetch } from "@/lib/english-unit/server/call";
import { HomeScreen } from "@/components/english-unit/student/home";

/** The student's home. The view starts loading during the server's render and streams into the page. */
export default async function EnglishUnitHomePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <HomeScreen initial={euPrefetch("student.home", {})} />;
}
