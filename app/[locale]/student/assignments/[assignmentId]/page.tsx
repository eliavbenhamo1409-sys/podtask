import { setRequestLocale, getTranslations } from "next-intl/server";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { StudentAppShell } from "@/components/student/student-app-shell";
import { AssignmentDetailsCard } from "@/components/student/assignment-details-card";
import { WhatHappensNextCard } from "@/components/student/what-happens-next-card";
import { Link } from "@/lib/i18n/navigation";
import { BackIcon } from "@/components/podtask/icons";
import { getAssignmentById } from "@/lib/student/student-service-server";
import { getSkin, getTheme } from "@/lib/theme/server";
import { AssessmentInfoCard } from "@/components/student/platform/assessment-info-card";

interface AssignmentDetailsPageProps {
  params: Promise<{ locale: string; assignmentId: string }>;
}

export async function generateMetadata({
  params,
}: AssignmentDetailsPageProps): Promise<Metadata> {
  const { locale, assignmentId } = await params;
  const t = await getTranslations({ locale });
  const assignment = await getAssignmentById(assignmentId);
  return { title: assignment?.title ?? t("screens.details") };
}

export default async function AssignmentDetailsPage({
  params,
}: AssignmentDetailsPageProps) {
  const { locale, assignmentId } = await params;
  setRequestLocale(locale);
  const t = await getTranslations();

  const assignment = await getAssignmentById(assignmentId);
  if (!assignment) notFound();

  const uploadHref = `/student/assignments/${assignment.id}/upload`;

  if ((await getTheme()) === "forest") {
    // Ocean (DESIGN.md) repeats the upload action under the header on phones.
    const ocean = (await getSkin()) === "ocean";
    return (
      <StudentAppShell>
        <div className="page jr-page jr-details">
          <Link href="/student" className="jr-back">
            <span className="icon-flip">
              <BackIcon />
            </span>
            {t("forestJourney.back.dashboard")}
          </Link>
          <div className="jr-details-grid">
            <AssignmentDetailsCard
              assignment={assignment}
              uploadHref={ocean ? uploadHref : undefined}
            />
            <WhatHappensNextCard
              uploadHref={uploadHref}
              minutes={assignment.estimatedInterviewMinutes}
            />
          </div>
          <AssessmentInfoCard assignmentId={assignment.id} />
        </div>
      </StudentAppShell>
    );
  }

  return (
    <StudentAppShell>
      <div className="page">
        <Link href="/student" className="btn btn-ghost row" style={{ padding: "8px 0", marginBottom: 8, gap: 8 }}>
            <span className="icon-flip">
              <BackIcon />
            </span>
            {t("common.back")}
          </Link>

        <div className="grid-split">
          <AssignmentDetailsCard assignment={assignment} />
          <WhatHappensNextCard uploadHref={uploadHref} />
        </div>
      </div>
    </StudentAppShell>
  );
}
