import { setRequestLocale, getTranslations } from "next-intl/server";
import { getSkin } from "@/lib/theme/server";
import { redirect } from "@/lib/i18n/navigation";
import type { Metadata } from "next";
import { ProcessingClient } from "./processing-client";

interface ProcessingPageProps {
  params: Promise<{ locale: string; submissionId: string }>;
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string; submissionId: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale });
  return { title: t("screens.processing") };
}

export default async function ProcessingPage({ params }: ProcessingPageProps) {
  const { locale, submissionId } = await params;
  setRequestLocale(locale);
  // Ocean: this step is part of the one-screen prep page.
  if ((await getSkin()) === "ocean") {
    redirect({ href: `/student/submissions/${submissionId}/prepare`, locale });
  }
  return <ProcessingClient submissionId={submissionId} />;
}
