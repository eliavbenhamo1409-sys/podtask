"use client";

/**
 * Assessments and reports (spec §20): every answer of her students that
 * waits for a teacher, newest first, and why (`review/queue.ts`): no score
 * in force yet, the student asked for a teacher, a finished simulation
 * awaits approval, or the assessment never ran. Each opens on its own page,
 * where she listens and decides.
 *
 * The list holds no recording, transcript or grade: opening an answer is
 * what hands those over, and that is logged. Below it, the reports: one per
 * student, to print or keep as a PDF.
 */
import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/lib/i18n/navigation";
import { useEuQuery, type EuPrefetched } from "@/lib/english-unit/client/provider";
import { euRoutes } from "@/lib/english-unit/client/routes";
import type { ReviewQueueView } from "@/lib/english-unit/types";
import { ProblemState } from "@/components/english-unit/shell/states";
import { ButtonLink, Card, Eyebrow, Skeleton } from "@/components/english-unit/ui/ui";
import { TeacherError, useClassWords, useDay } from "./parts";
import { useReviewWords } from "./review-words";
import { TeacherReviewsSkeleton } from "./skeletons";
import styles from "./teacher.module.css";

export function TeacherReviewsScreen({ initial, reports }: { initial: Promise<EuPrefetched<"teacher.review_queue">>; reports: Promise<EuPrefetched<"teacher.report_index">> }) {
  const view = useEuQuery("teacher.review_queue", {}, { initial });
  if (view.error) return <ProblemState error={view.error} onRetry={() => void view.refresh()} retrying={view.fetching} />;
  if (!view.data) return <TeacherReviewsSkeleton />;
  return <Queue view={view.data} after={<Reports initial={reports} />} />;
}

function Queue({ view, after }: { view: ReviewQueueView; after: ReactNode }) {
  const t = useTranslations("euTeacher.review.queue");
  const words = useReviewWords();
  const names = useClassWords();
  const day = useDay();
  return (
    <div className={styles.page}>
      <div className={styles.head}>
        <Eyebrow>{t("eyebrow")}</Eyebrow>
        <h1 className={styles.title}>{t("title")}</h1>
        <p className={styles.lead}>{t("lead")}</p>
      </div>
      <Card as="section" className={styles.panel} aria-labelledby="eu-review-queue">
        <h2 className={styles.panelTitle} id="eu-review-queue">
          {t("listTitle")}
        </h2>
        {view.items.length === 0 ? (
          <p className={styles.muted}>{t("empty")}</p>
        ) : (
          <div className={styles.tableRegion} role="region" aria-labelledby="eu-review-queue" tabIndex={0}>
            <table className={styles.table}>
              <caption>{t("caption", { count: view.items.length })}</caption>
              <thead>
                <tr>
                  <th scope="col">{t("student")}</th>
                  <th scope="col">{t("answer")}</th>
                  <th scope="col">{t("why")}</th>
                  <th scope="col">{t("submitted")}</th>
                  <th scope="col">{t("action")}</th>
                </tr>
              </thead>
              <tbody>
                {view.items.map((item) => {
                  const name = names.name(item.student_name);
                  const answer = `${words.response(item.response)} · ${words.kind(item.session_kind)}`;
                  return (
                    <tr key={item.response_id}>
                      <th scope="row">
                        <span className={styles.nameCell}>
                          <Link href={euRoutes.teacherStudent(item.student_id)} className={styles.inlineLink} dir="auto">
                            {name}
                          </Link>
                          <span className={styles.nameMeta} dir="auto">
                            {item.class_name ?? t("noClass")}
                          </span>
                        </span>
                      </th>
                      <td>{answer}</td>
                      <td>
                        <span className={styles.cellList}>
                          {item.reasons.map((code) => (
                            <span key={code}>{words.reason(code)}</span>
                          ))}
                        </span>
                      </td>
                      <td className={styles.when}>{item.submitted_at ? day(item.submitted_at) : t("notSubmitted")}</td>
                      <td>
                        <ButtonLink size="small" tone="secondary" href={euRoutes.teacherReview(item.response_id)} aria-label={t("openFor", { name, answer })}>
                          {t("open")}
                        </ButtonLink>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {after}
    </div>
  );
}

/**
 * The reports: one for each student she teaches now, by class. A report is
 * in Hebrew and holds no recording, transcript or quote (`report.tsx`).
 */
function Reports({ initial }: { initial: Promise<EuPrefetched<"teacher.report_index">> }) {
  const t = useTranslations("euTeacher.review.reports");
  const names = useClassWords();
  const view = useEuQuery("teacher.report_index", {}, { initial });
  return (
    <Card as="section" className={styles.panel} aria-labelledby="eu-review-reports">
      <h2 className={styles.panelTitle} id="eu-review-reports">
        {t("title")}
      </h2>
      <p className={styles.hint}>{t("lead")}</p>
      {view.error ? (
        <TeacherError error={view.error} />
      ) : !view.data ? (
        <Skeleton height={64} radius={12} />
      ) : view.data.classes.length === 0 ? (
        <p className={styles.muted}>{t("empty")}</p>
      ) : (
        <div className={styles.reportIndex}>
          {view.data.classes.map((klass) => (
            <div key={klass.id} className={styles.reportSection}>
              <h3 className={styles.subTitle}>
                <span dir="auto">{klass.name}</span> · {names.level(klass.unit_level)}
              </h3>
              {klass.students.length === 0 ? (
                <p className={styles.muted}>{t("noStudents")}</p>
              ) : (
                <ul className={styles.reportLinks}>
                  {klass.students.map((student) => {
                    const name = names.name(student.name);
                    return (
                      <li key={student.id}>
                        <Link href={euRoutes.teacherStudentReport(student.id)} className={styles.inlineLink} aria-label={t("openFor", { name })} dir="auto">
                          {name}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
