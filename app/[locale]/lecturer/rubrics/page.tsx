import { setRequestLocale, getTranslations } from "next-intl/server";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LecturerShell } from "@/components/lecturer/lecturer-shell";
import { RubricsManager } from "@/components/lecturer/platform/rubrics-manager";
import { canDraft, getMyAccess, getPublicSettings, listSavedRubrics } from "@/lib/lecturer/platform-server";
import { MOCK_MODE } from "@/lib/env";
import s from "@/components/lecturer/platform/workspace.module.css";

interface PageProps {
  params: Promise<{ locale: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "platformLecturer.rubrics" });
  return { title: t("title") };
}

export default async function LecturerRubricsPage({ params }: PageProps) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations();
  const access = await getMyAccess();
  if (!canDraft(access)) notFound();
  const [rubrics, settings] = await Promise.all([listSavedRubrics(), getPublicSettings()]);
  return (
    <LecturerShell crumbs={[{ label: t("forestLecturer.navOverview"), href: "/lecturer" }, { label: t("platformLecturer.rubrics.title") }]}>
      <div className={s.wrap}>
        <div className={s.head}>
          <div>
            <div className={s.eyebrow}>{t("platformLecturer.nav.workspace")}</div>
            <h1 className={s.title}>{t("platformLecturer.rubrics.title")}</h1>
            <p className={s.subtitle}>{t("platformLecturer.rubrics.subtitle")}</p>
          </div>
        </div>
        {MOCK_MODE ? <div className={s.banner}>{t("platformLecturer.wizard.demoNote")}</div> : null}
        <RubricsManager rubrics={rubrics} presetOverrides={settings.presetOverrides} />
      </div>
    </LecturerShell>
  );
}
