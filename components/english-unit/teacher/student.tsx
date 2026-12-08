"use client";

/**
 * One student, for her teacher (spec §20): her numbers, her progress skill
 * by skill with the goal her own screen shows her, the history of her
 * practices and simulations, and the school's own assessments of her.
 *
 * Every figure comes from the builders her own screens use, so the two can
 * never disagree. What the page does not hold: recordings, transcripts and
 * evidence (each answer's own page hands those over, and logs it), her
 * project, and any advice the server did not write.
 */
import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/lib/i18n/navigation";
import { useEuQuery, type EuPrefetched } from "@/lib/english-unit/client/provider";
import { euRoutes } from "@/lib/english-unit/client/routes";
import type { TeacherStudentView, UiLocale } from "@/lib/english-unit/types";
import { BackIcon } from "@/components/podtask/icons";
import { TabLabel } from "@/components/english-unit/shell/shell-parts";
import { ProblemState, StateScreen } from "@/components/english-unit/shell/states";
import { ButtonLink, Card, Eyebrow, Pill, flipInRtl } from "@/components/english-unit/ui/ui";
import { useClassWords, useDay, useMoment } from "./parts";
import { useReviewWords } from "./review-words";
import { ResultCell, SchoolAssessmentTable } from "./session-parts";
import { useSessionWords } from "./session-words";
import { TeacherStudentSkeleton } from "./skeletons";
import styles from "./teacher.module.css";

export function TeacherStudentScreen({ id, initial }: { id: string; initial: Promise<EuPrefetched<"teacher.student_view">> }) {
  const t = useTranslations("euTeacher.student");
  const view = useEuQuery("teacher.student_view", { student_id: id }, { initial });
  if (view.error) {
    if (view.error.status === 404) {
      return (
        <StateScreen
          title={t("notFound.title")}
          body={t("notFound.body")}
          action={
            <ButtonLink tone="quiet" href={euRoutes.teacher()}>
              {t("notFound.action")}
            </ButtonLink>
          }
        />
      );
    }
    return <ProblemState error={view.error} onRetry={() => void view.refresh()} retrying={view.fetching} />;
  }
  if (!view.data) return <TeacherStudentSkeleton />;
  return <TeacherStudent view={view.data} />;
}

function TeacherStudent({ view }: { view: TeacherStudentView }) {
  const t = useTranslations("euTeacher.student");
  const names = useClassWords();
  const day = useDay();
  const row = view.student;
  const name = names.name(row.name);

  return (
    <div className={styles.page}>
      <div className={styles.head}>
        {view.class ? (
          <Link href={euRoutes.teacherClass(view.class.id)} className={styles.back}>
            <BackIcon className={flipInRtl} aria-hidden />
            <TabLabel>{t("back", { name: view.class.name })}</TabLabel>
          </Link>
        ) : (
          <Link href={euRoutes.teacher()} className={styles.back}>
            <BackIcon className={flipInRtl} aria-hidden />
            <TabLabel>{t("backHome")}</TabLabel>
          </Link>
        )}
        <Eyebrow>{t("eyebrow")}</Eyebrow>
        <h1 className={styles.title} dir="auto">
          {name}
        </h1>
        <span className={styles.pills}>
          <Pill tone="teal">{names.level(row.unit_level)}</Pill>
          {view.class ? (
            <Pill>
              <span dir="auto">{view.class.name}</span>
            </Pill>
          ) : null}
        </span>
        <ButtonLink size="small" tone="secondary" href={euRoutes.teacherStudentReport(row.student_id)}>
          {t("report")}
        </ButtonLink>
      </div>

      <section className={styles.group} aria-labelledby="eu-student-stats">
        <h2 className={styles.groupTitle} id="eu-student-stats">
          {t("stats.label")}
        </h2>
        <dl className={styles.stats}>
          <div className={styles.stat}>
            <dt className={styles.statLabel}>{t("stats.sessions")}</dt>
            <dd className={styles.statValue}>{row.sessions}</dd>
          </div>
          <div className={styles.stat}>
            <dt className={styles.statLabel}>{t("stats.simulations")}</dt>
            <dd className={styles.statValue}>{row.simulations}</dd>
          </div>
          <div className={styles.stat}>
            <dt className={styles.statLabel}>{t("stats.awaiting")}</dt>
            <dd className={styles.statValue}>{row.awaiting_review}</dd>
          </div>
        </dl>
        <p className={styles.hint}>{row.last_activity_at ? t("stats.last", { date: day(row.last_activity_at) }) : t("stats.never")}</p>
        {row.awaiting_review > 0 ? (
          <Link href={euRoutes.teacherReviews()} className={styles.waitingLink}>
            <TabLabel>{t("toQueue")}</TabLabel>
          </Link>
        ) : null}
      </section>

      <Progress view={view} />
      <History view={view} />

      <Card as="section" className={styles.panel} aria-labelledby="eu-student-school">
        <h2 className={styles.panelTitle} id="eu-student-school">
          {t("school.title")}
        </h2>
        <p className={styles.hint}>{t("school.lead")}</p>
        {view.school_assessments.length === 0 ? (
          <p className={styles.muted}>{t("school.empty")}</p>
        ) : (
          <SchoolAssessmentTable assessments={view.school_assessments} captionId="eu-student-school" withSession />
        )}
      </Card>
    </div>
  );
}

/**
 * Her progress skill by skill, as her own screen counts it, and the goal it
 * shows her. The goal's sentence is written to her, so it is quoted as what
 * she sees; no advice is composed here.
 */
function Progress({ view }: { view: TeacherStudentView }) {
  const t = useTranslations("euTeacher.student.progress");
  const locale = useLocale() as UiLocale;
  const review = useReviewWords();
  const known = view.skills.some((skill) => skill.level !== null);
  return (
    <Card as="section" className={styles.panel} aria-labelledby="eu-student-progress">
      <h2 className={styles.panelTitle} id="eu-student-progress">
        {t("title")}
      </h2>
      {view.goal ? (
        <div>
          <h3 className={styles.subTitle}>{t("goal")}</h3>
          <p className={styles.quote} dir="auto">
            {view.goal.statement[locale]}
          </p>
        </div>
      ) : (
        <p className={styles.muted}>{t("noGoal")}</p>
      )}
      {!known ? (
        <p className={styles.muted}>{t("noEvidence")}</p>
      ) : (
        <div className={styles.tableRegion} role="region" aria-labelledby="eu-student-progress" tabIndex={0}>
          <table className={styles.table}>
            <caption>{t("caption")}</caption>
            <thead>
              <tr>
                <th scope="col">{t("skill")}</th>
                <th scope="col">{t("criterion")}</th>
                <th scope="col">{t("level")}</th>
                <th scope="col" className={styles.num}>
                  {t("sessions")}
                </th>
              </tr>
            </thead>
            <tbody>
              {view.skills.map((skill) => (
                <tr key={skill.skill}>
                  <th scope="row">{skill.label[locale]}</th>
                  <td>{review.criterion(skill.criterion)}</td>
                  <td>{skill.level ? t(`levelWord.${skill.level}`) : <span className={styles.muted}>{t("unknown")}</span>}</td>
                  <td className={styles.num}>{skill.sessions}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function History({ view }: { view: TeacherStudentView }) {
  const t = useTranslations("euTeacher.student.history");
  const words = useSessionWords();
  const moment = useMoment();
  return (
    <Card as="section" className={styles.panel} aria-labelledby="eu-student-history">
      <h2 className={styles.panelTitle} id="eu-student-history">
        {t("title")}
      </h2>
      {view.sessions.length === 0 ? (
        <p className={styles.muted}>{t("empty")}</p>
      ) : (
        <div className={styles.tableRegion} role="region" aria-labelledby="eu-student-history" tabIndex={0}>
          <table className={styles.table}>
            <caption>{t("caption", { count: view.sessions.length })}</caption>
            <thead>
              <tr>
                <th scope="col">{t("when")}</th>
                <th scope="col">{t("what")}</th>
                <th scope="col">{t("result")}</th>
                <th scope="col">{t("action")}</th>
              </tr>
            </thead>
            <tbody>
              {view.sessions.map((session) => {
                const what = words.what(session);
                const status = words.status(session.status);
                const date = moment(session.at);
                return (
                  <tr key={session.session_id}>
                    <th scope="row" className={styles.when}>
                      {date}
                    </th>
                    <td>
                      <span className={styles.cellList}>
                        <span>{what}</span>
                        {status ? <span className={styles.nameMeta}>{status}</span> : null}
                      </span>
                    </td>
                    <td>
                      <ResultCell result={words.result(session)} />
                    </td>
                    <td>
                      <ButtonLink size="small" tone="secondary" href={euRoutes.teacherSession(session.session_id)} aria-label={t("openFor", { what, date })}>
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
  );
}
