import { setRequestLocale } from "next-intl/server";
import { getSkin } from "@/lib/theme/server";
import { redirect } from "@/lib/i18n/navigation";
import { notFound } from "next/navigation";
import { getSubmissionLobby } from "@/lib/student/student-service-server";
import { MicTestClient } from "./mic-test-client";

interface MicTestPageProps {
  params: Promise<{ locale: string; submissionId: string }>;
}

export default async function MicTestPage({ params }: MicTestPageProps) {
  const { locale, submissionId } = await params;
  setRequestLocale(locale);
  // Ocean: this step is part of the one-screen prep page.
  if ((await getSkin()) === "ocean") {
    redirect({ href: `/student/submissions/${submissionId}/prepare`, locale });
  }

  const lobby = await getSubmissionLobby(submissionId);
  if (!lobby) notFound();

  return (
    <MicTestClient
      submissionId={submissionId}
      interviewId={lobby.interview.id}
      cameraMode={lobby.assignment.integrity?.camera ?? "on"}
      questionCount={lobby.interview.questions.length}
      estimatedMinutes={lobby.assignment.estimatedInterviewMinutes}
      language={lobby.interview.id ? lobby.interview.language : undefined}
    />
  );
}
