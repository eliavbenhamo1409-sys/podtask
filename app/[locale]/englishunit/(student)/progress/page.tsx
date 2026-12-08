import { setRequestLocale } from "next-intl/server";
import { euPrefetch } from "@/lib/english-unit/server/call";
import { ProgressScreen } from "@/components/english-unit/student/progress";

/** Her progress: the goal of her next practice, where she stands part by part and skill by skill, and her sessions. The view starts loading during the server's render. */
export default async function ProgressPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <ProgressScreen initial={euPrefetch("student.progress_view", {})} />;
}
