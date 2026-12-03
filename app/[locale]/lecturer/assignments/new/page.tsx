import { setRequestLocale, getTranslations } from "next-intl/server";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LecturerShell } from "@/components/lecturer/lecturer-shell";
import { AssignmentWizard } from "@/components/lecturer/platform/assignment-wizard";
import { ApprovalBanner } from "@/components/lecturer/platform/approval-banner";
import { canDraft, getWizardInitial } from "@/lib/lecturer/platform-server";

interface PageProps {
  params: Promise<{ locale: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "platformLecturer.wizard" });
  return { title: t("eyebrowNew") };
}

export default async function NewAssignmentPage({ params }: PageProps) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations();
  const initial = await getWizardInitial(null);
  if (!initial || !canDraft(initial.access)) notFound();
  return (
    <LecturerShell crumbs={[{ label: t("forestLecturer.navOverview"), href: "/lecturer" }, { label: t("platformLecturer.wizard.eyebrowNew") }]}>
      <div style={{ maxWidth: 1120, margin: "0 auto 16px" }}>
        <ApprovalBanner access={initial.access} />
      </div>
      <AssignmentWizard initial={initial} />
    </LecturerShell>
  );
}
