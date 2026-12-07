import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { partFromParam } from "@/lib/english-unit/client/routes";
import { euPrefetch } from "@/lib/english-unit/server/call";
import { PracticeScreen } from "@/components/english-unit/student/practice";

/** One exam part's practice page: /englishunit/practice/a, /b or /c. */
export default async function PracticePage({ params }: { params: Promise<{ locale: string; part: string }> }) {
  const { locale, part: raw } = await params;
  setRequestLocale(locale);
  const part = partFromParam(raw);
  if (!part) notFound();
  return <PracticeScreen part={part} initial={euPrefetch("student.practice_view", { part })} />;
}
