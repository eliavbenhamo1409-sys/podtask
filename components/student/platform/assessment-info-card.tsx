import { getLocale, getTranslations } from "next-intl/server";
import { CRITERIA, PRESETS } from "@/lib/pedagogy";
import { getStudentAssessmentInfo } from "@/lib/student/platform-results";
import s from "@/components/lecturer/platform/workspace.module.css";

/**
 * Before the interview the student knows what it is for, what is allowed
 * and what will be assessed (spec §15). Rubric-based assignments only.
 */
export async function AssessmentInfoCard({ assignmentId }: { assignmentId: string }) {
  const info = await getStudentAssessmentInfo(assignmentId);
  if (!info) return null;
  const t = await getTranslations("platformStudent.info");
  const locale = (await getLocale()) === "en" ? "en" : "he";
  const preset = PRESETS.find((p) => p.key === info.presetKey);
  const active = CRITERIA.filter((c) => (info.weights?.[c.key] ?? 0) > 0);
  return (
    <section className={s.card} aria-labelledby="assess-info" style={{ marginTop: 20 }}>
      <h2 id="assess-info" className={s.cardTitle}>{t("title")}</h2>
      <p className={s.cardHint}>{t("intro")}</p>
      <dl className={s.summary} style={{ marginTop: 16 }}>
        {info.lecturerName ? (
          <>
            <dt>{t("lecturer")}</dt>
            <dd>{info.lecturerName}</dd>
          </>
        ) : null}
        {preset ? (
          <>
            <dt>{t("focus")}</dt>
            <dd>
              {preset.label[locale]} · {preset.description[locale]}
            </dd>
          </>
        ) : null}
        <dt>{t("interview")}</dt>
        <dd>{t("interviewValue", { minutes: info.durationMinutes ?? 12, questions: info.questionCount ?? 5 })}</dd>
        <dt>{t("allowed")}</dt>
        <dd>
          {info.allowDocumentReference ? t("docAllowed") : t("docNotAllowed")}{" "}
          {info.externalAllowed ? t("externalAllowed", { scope: info.externalScope ?? "" }) : t("externalNotRequired")}
        </dd>
        <dt>{t("results")}</dt>
        <dd>{t(`results_${info.resultsVisibility}`)}</dd>
      </dl>
      {active.length ? (
        <div style={{ marginTop: 18 }}>
          <div className={s.label}>{t("criteria")}</div>
          <ul className={s.list} style={{ marginTop: 8 }}>
            {active.map((c) => (
              <li key={c.key} className={s.listItem}>
                <span className={s.listMain}>
                  <span className={s.listName}>{c.label[locale]}</span>
                  <span className={s.hint}>{c.short[locale]}</span>
                </span>
                <span className={s.meta}>{info.weights?.[c.key]}%</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <p className={s.hint} style={{ marginTop: 14 }}>{t("fairness")}</p>
    </section>
  );
}
