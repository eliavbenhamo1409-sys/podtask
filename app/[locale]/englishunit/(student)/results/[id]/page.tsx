import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { isUuid } from "@/lib/english-unit/client/routes";
import { euPrefetch } from "@/lib/english-unit/server/call";
import { ResultsScreen } from "@/components/english-unit/student/results";

export default async function ResultsPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  if (!isUuid(id)) notFound();
  return <ResultsScreen sessionId={id} initial={euPrefetch("student.results_view", { session_id: id })} />;
}
