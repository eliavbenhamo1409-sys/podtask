import { setRequestLocale, getTranslations } from "next-intl/server";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LecturerShell } from "@/components/lecturer/lecturer-shell";
import { AssignmentWizard } from "@/components/lecturer/platform/assignment-wizard";
import { ApprovalBanner } from "@/components/lecturer/platform/approval-banner";
import { canDraft, getWizardInitial } from "@/lib/lecturer/platform-server";
import { isUuidLike } from "@/lib/utils";

interface PageProps {
  params: Promise<{ locale: string; assignmentId: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "platformLecturer.wizard" });
  return { title: t("eyebrowEdit") };
}

export default async function EditAssignmentPage({ params }: PageProps) {
  const { locale, assignmentId } = await params;
  setRequestLocale(locale);
  if (!isUuidLike(assignmentId)) notFound();
  const t = await getTranslations();
  const initial = await getWizardInitial(assignmentId);
  if (!initial || !canDraft(initial.access)) notFound();
  return (
    <LecturerShell
      crumbs={[
        { label: t("forestLecturer.navOverview"), href: "/lecturer" },
        { label: initial.draft.title || t("platformLecturer.wizard.untitled"), href: initial.status === "published" ? `/lecturer/assignments/${assignmentId}` : undefined },
        { label: t("platformLecturer.wizard.eyebrowEdit") },
      ]}
    >
      <div style={{ maxWidth: 1120, margin: "0 auto 16px" }}>
        <ApprovalBanner access={initial.access} />
      </div>
      <AssignmentWizard initial={initial} />
    </LecturerShell>
  );
}
