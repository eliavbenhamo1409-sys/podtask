"use client";

/**
 * Pieces the activity list, a student's page and a session's page share: a
 * result as one table cell, and the school's own assessments.
 *
 * A school assessment is the school's score on the school's own scale. It
 * is shown in its own table, as "score of maximum" beside its title, never
 * as a percent, never beside a rubric score and never in the large figures
 * of an assessment, so it cannot be read as a COBE score.
 */
import { useTranslations } from "next-intl";
import { Link } from "@/lib/i18n/navigation";
import { euRoutes } from "@/lib/english-unit/client/routes";
import type { SchoolAssessmentView } from "@/lib/english-unit/types";
import { Pill } from "@/components/english-unit/ui/ui";
import { useDay } from "./parts";
import { useSessionWords, type ResultTone } from "./session-words";
import styles from "./teacher.module.css";

export function ResultCell({ result }: { result: { score: string | null; label: string; tone: ResultTone } }) {
  return (
    <span className={styles.cellList}>
      {result.score ? <strong>{result.score}</strong> : null}
      {result.tone === "draft" ? <Pill tone="sand">{result.label}</Pill> : <span className={result.tone === "none" ? styles.muted : undefined}>{result.label}</span>}
    </span>
  );
}

/** The school's assessments, newest or oldest first as given. `withSession`: a column that opens the session each one is about. */
export function SchoolAssessmentTable({ assessments, captionId, withSession = false }: { assessments: readonly SchoolAssessmentView[]; captionId: string; withSession?: boolean }) {
  const t = useTranslations("euTeacher.school");
  const words = useSessionWords();
  const day = useDay();
  return (
    <div className={styles.tableRegion} role="region" aria-labelledby={captionId} tabIndex={0}>
      <table className={styles.table}>
        <caption>{t("caption", { count: assessments.length })}</caption>
        <thead>
          <tr>
            <th scope="col">{t("name")}</th>
            <th scope="col">{t("score")}</th>
            {withSession ? <th scope="col">{t("session")}</th> : null}
            <th scope="col">{t("written")}</th>
            <th scope="col">{t("comment")}</th>
          </tr>
        </thead>
        <tbody>
          {assessments.map((row) => (
            <tr key={row.id}>
              <th scope="row" dir="auto">
                {row.title}
              </th>
              <td>{t("scoreOf", { score: words.precise(row.score), max: words.precise(row.max_score) })}</td>
              {withSession ? (
                <td>
                  <Link href={euRoutes.teacherSession(row.session_id)} className={styles.inlineLink} aria-label={t("openSessionFor", { title: row.title })}>
                    {t("openSession")}
                  </Link>
                </td>
              ) : null}
              <td className={styles.when}>{day(row.created_at)}</td>
              <td dir="auto">{row.comment ?? <span className={styles.muted}>{t("noComment")}</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
