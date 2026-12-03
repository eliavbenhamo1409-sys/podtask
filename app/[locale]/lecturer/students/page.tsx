import { setRequestLocale, getTranslations } from "next-intl/server";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LecturerShell } from "@/components/lecturer/lecturer-shell";
import { StudentsManager } from "@/components/lecturer/platform/students-manager";
import { ApprovalBanner } from "@/components/lecturer/platform/approval-banner";
import { canDraft, canPublish, getMyAccess, listInvitations, listLinkedStudents } from "@/lib/lecturer/platform-server";
import { MOCK_MODE } from "@/lib/env";
import s from "@/components/lecturer/platform/workspace.module.css";

interface PageProps {
  params: Promise<{ locale: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "platformLecturer.students" });
  return { title: t("title") };
}

export default async function LecturerStudentsPage({ params }: PageProps) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations();
  const access = await getMyAccess();
  if (!canDraft(access)) notFound();
  const approved = canPublish(access);
  const [students, invitations] = approved ? await Promise.all([listLinkedStudents(), listInvitations()]) : [[], []];
  return (
    <LecturerShell crumbs={[{ label: t("forestLecturer.navOverview"), href: "/lecturer" }, { label: t("platformLecturer.students.title") }]}>
      <div className={s.wrap}>
        <div className={s.head}>
          <div>
            <div className={s.eyebrow}>{t("platformLecturer.nav.workspace")}</div>
            <h1 className={s.title}>{t("platformLecturer.students.title")}</h1>
            <p className={s.subtitle}>{t("platformLecturer.students.subtitle")}</p>
          </div>
        </div>
        {access ? <ApprovalBanner access={access} /> : null}
        {MOCK_MODE ? <div className={s.banner}>{t("platformLecturer.wizard.demoNote")}</div> : null}
        <StudentsManager students={students} invitations={invitations} canInvite={approved} />
      </div>
    </LecturerShell>
  );
}
