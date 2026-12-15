import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { isUuid } from "@/lib/english-unit/client/routes";
import { TeacherReviewScreen } from "@/components/english-unit/teacher/review";

/**
 * One answer to review. Nothing is read here on the server: the answer's
 * view hands over a recording and is logged, so the page reads it in the
 * browser, once, when it opens (`review.tsx`).
 */
export default async function TeacherReviewPage({ params }: { params: Promise<{ locale: string; responseId: string }> }) {
  const { locale, responseId } = await params;
  setRequestLocale(locale);
  if (!isUuid(responseId)) notFound();
  return <TeacherReviewScreen responseId={responseId} />;
}
