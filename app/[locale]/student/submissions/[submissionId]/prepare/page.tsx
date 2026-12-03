import { setRequestLocale, getTranslations } from "next-intl/server";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { redirect } from "@/lib/i18n/navigation";
import { StudentAppShell } from "@/components/student/student-app-shell";
import { getPrepareData } from "@/lib/student/student-service-server";
import { CONSENT_VERSION, resolveIntegritySettings } from "@/lib/integrity/settings";
import { getSkin } from "@/lib/theme/server";
import { PrepareClient } from "./prepare-client";

interface PreparePageProps {
  params: Promise<{ locale: string; submissionId: string }>;
}

export async function generateMetadata({ params }: PreparePageProps): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale });
  return { title: t("ocean.prepare.metaTitle") };
}

/**
 * Ocean (DESIGN.md): the whole way from "file uploaded" to the room on one
 * screen. Aria reading the work (was /processing), the conversation and its
 * language (was /lobby), the integrity notice and its acknowledgement (was
 * /consent) and the mic + camera check (was /mic-test). In Ocean those four
 * routes redirect here; default-skin browsers keep them and never see this.
 */
export default async function PreparePage({ params }: PreparePageProps) {
  const { locale, submissionId } = await params;
  setRequestLocale(locale);

  if ((await getSkin()) !== "ocean") {
    redirect({ href: `/student/submissions/${submissionId}/processing`, locale });
  }

  const data = await getPrepareData(submissionId);
  if (!data) notFound();
  const { submission, assignment, interview } = data;

  // A conversation that already started or ended has nothing to prepare.
  if (interview.id) {
    if (interview.status === "completed") {
      redirect({ href: `/student/interviews/${interview.id}/complete`, locale });
    }
    if (
      interview.status === "starting" ||
      interview.status === "in_progress" ||
      interview.status === "paused"
    ) {
      redirect({ href: `/student/interviews/${interview.id}`, locale });
    }
  }

  // Same defaults as the screens this page replaces: the consent screen
  // resolves the full settings, the mic-test screen falls back to camera "on".
  const settings =
    assignment.integrity ??
    resolveIntegritySettings(null, { personal: false });
  const planTopics = Array.from(
    new Set(interview.questions.map((q) => q.topic).filter(Boolean)),
  );

  return (
    <StudentAppShell blobsVariant="studio">
      <PrepareClient
        locale={locale}
        submission={submission}
        assignment={assignment}
        interview={interview}
        topics={planTopics.length > 0 ? planTopics : assignment.topics}
        cameraMode={assignment.integrity?.camera ?? "on"}
        requireConsent={settings.requireConsent}
        consentVersion={settings.consentVersion || CONSENT_VERSION}
        activityMonitoring={settings.activityMonitoring}
        overlapCheck={settings.overlapCheck}
      />
    </StudentAppShell>
  );
}
