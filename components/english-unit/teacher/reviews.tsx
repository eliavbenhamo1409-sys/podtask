"use client";

/**
 * Assessments and reports (spec §20): every answer of her students that
 * waits for a teacher, newest first, and why (`review/queue.ts`): no score
 * in force yet, the student asked for a teacher, a finished simulation
 * awaits approval, or the assessment never ran. Each opens on its own page,
 * where she listens and decides.
 *
 * The list holds no recording, transcript or grade: opening an answer is
 * what hands those over, and that is logged.
 */
import { useTranslations } from "next-intl";
import { Link } from "@/lib/i18n/navigation";
import { useEuQuery, type EuPrefetched } from "@/lib/english-unit/client/provider";
import { euRoutes } from "@/lib/english-unit/client/routes";
import type { ReviewQueueView } from "@/lib/english-unit/types";
import { ProblemState } from "@/components/english-unit/shell/states";
import { ButtonLink, Card, Eyebrow } from "@/components/english-unit/ui/ui";
import { useClassWords, useDay } from "./parts";
import { useReviewWords } from "./review-words";
import { TeacherReviewsSkeleton } from "./skeletons";
import styles from "./teacher.module.css";

export function TeacherReviewsScreen({ initial }: { initial: Promise<EuPrefetched<"teacher.review_queue">> }) {
  const view = useEuQuery("teacher.review_queue", {}, { initial });
  if (view.error) return <ProblemState error={view.error} onRetry={() => void view.refresh()} retrying={view.fetching} />;
  if (!view.data) return <TeacherReviewsSkeleton />;
  return <Queue view={view.data} />;
}

function Queue({ view }: { view: ReviewQueueView }) {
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
    </div>
  );
}
