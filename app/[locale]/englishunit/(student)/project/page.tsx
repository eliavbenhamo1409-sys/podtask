import { setRequestLocale } from "next-intl/server";
import { euPrefetch } from "@/lib/english-unit/server/call";
import { ProjectScreen } from "@/components/english-unit/student/project";

/** Her project for Part B: what she writes about it, and its document when one can be read. The view starts loading during the server's render. */
export default async function ProjectPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <ProjectScreen initial={euPrefetch("student.project_view", {})} />;
}
