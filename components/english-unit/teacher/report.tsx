"use client";

/**
 * The report on one student that her teacher prints or keeps as a PDF
 * (spec §20: "a tidy report in Hebrew").
 *
 * Two parts. The bar above it is in the interface's language: back to her
 * page, and print. The report itself is always in Hebrew: its page wraps it
 * in a Hebrew message provider, and it carries its own lang and dir, so a
 * teacher who reads the unit in English still files a Hebrew report.
 *
 * Every number is the server's (`teacher.student_report`), read the way the
 * session page reads it; nothing is computed here but the words around the
 * numbers, and each number says where it comes from. What the report never
 * holds, the server leaves out: recordings, transcripts, quotes, the
 * questions' text, anyone's reasons.
 */
import { useEffect, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/lib/i18n/navigation";
import { useEuQuery, type EuPrefetched } from "@/lib/english-unit/client/provider";
import { euRoutes } from "@/lib/english-unit/client/routes";
import type { ReportAnswerView, ReportSessionView, TeacherStudentReport } from "@/lib/english-unit/types";
import { BackIcon } from "@/components/podtask/icons";
import { TabLabel } from "@/components/english-unit/shell/shell-parts";
import { ProblemState, StateScreen } from "@/components/english-unit/shell/states";
import { Button, ButtonLink, Eyebrow, Pill, flipInRtl } from "@/components/english-unit/ui/ui";
import { useClassWords, useDay, useMoment } from "./parts";
import { useReviewWords } from "./review-words";
import { useSessionWords } from "./session-words";
import { TeacherReportSkeleton } from "./skeletons";
import styles from "./teacher.module.css";

type Initial = Promise<EuPrefetched<"teacher.student_report">>;

/**
 * The page around the report: its states (loading, not found, a failure) and
 * the bar. `children` is the report itself, inside the Hebrew provider the
 * page put around it; it is shown only once the report is there.
 */
export function TeacherReportScreen({ id, initial, children }: { id: string; initial: Initial; children: ReactNode }) {
  const t = useTranslations("euTeacher.student");
  const view = useEuQuery("teacher.student_report", { student_id: id }, { initial });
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
  if (!view.data) return <TeacherReportSkeleton />;
  return (
    <div className={styles.page}>
      <ReportBar report={view.data} />
      {children}
    </div>
  );
}

function ReportBar({ report }: { report: TeacherStudentReport }) {
  const t = useTranslations("euTeacher.report.bar");
  const names = useClassWords();
  const day = useDay();
  const name = names.name(report.student.name);
  const title = t("documentTitle", { name, date: day(report.produced.at) });

  // A PDF is saved under the page's title: hers and the day's, for as long as the report is open.
  useEffect(() => {
    const before = document.title;
    document.title = title;
    return () => {
      document.title = before;
    };
  }, [title]);

  return (
    <div className={styles.reportBar}>
      <Link href={euRoutes.teacherStudent(report.student.id)} className={styles.back}>
        <BackIcon className={flipInRtl} aria-hidden />
        <TabLabel>{t("back", { name })}</TabLabel>
      </Link>
      <div className={styles.reportBarActions}>
        <Button onClick={() => window.print()}>{t("print")}</Button>
        <p className={styles.hint}>{t("hint")}</p>
      </div>
    </div>
  );
}

/** The report, in Hebrew: rendered inside the page's Hebrew provider. */
export function TeacherReportDocument({ id, initial }: { id: string; initial: Initial }) {
  const view = useEuQuery("teacher.student_report", { student_id: id }, { initial });
  // The screen around it says why there is nothing to show.
  if (!view.data) return null;
  return <ReportBody report={view.data} />;
}

function ReportBody({ report }: { report: TeacherStudentReport }) {
  const t = useTranslations("euTeacher.report");
  const names = useClassWords();
  const moment = useMoment();
  const name = names.name(report.student.name);
  return (
    <article className={styles.report} lang="he" dir="rtl" aria-labelledby="eu-report-title">
      <header className={styles.reportHead}>
        <Eyebrow>{t("eyebrow")}</Eyebrow>
        <h1 className={styles.title} id="eu-report-title" dir="auto">
          {name}
        </h1>
        <dl className={styles.reportFacts}>
          <div>
            <dt>{t("facts.level")}</dt>
            <dd>{names.level(report.student.unit_level)}</dd>
          </div>
          <div>
            <dt>{t("facts.class")}</dt>
            <dd dir="auto">{report.class.name}</dd>
          </div>
          <div>
            <dt>{t("facts.by")}</dt>
            <dd dir="auto">{report.produced.by ?? t("facts.nobody")}</dd>
          </div>
          <div>
            <dt>{t("facts.at")}</dt>
            <dd>{moment(report.produced.at)}</dd>
          </div>
        </dl>
        <p className={styles.reportNotice}>{t("notice")}</p>
      </header>

      <Skills report={report} />
      <History report={report} />
      <School report={report} />

      <footer className={styles.reportFoot}>
        <p>{t("foot.private")}</p>
        {report.cut ? <p>{t("foot.cut", { count: report.sessions.length })}</p> : null}
      </footer>
    </article>
  );
}

/** Her progress skill by skill and the goal her screen shows her, as her teacher's page shows them. */
function Skills({ report }: { report: TeacherStudentReport }) {
  const t = useTranslations("euTeacher.student.progress");
  const r = useTranslations("euTeacher.report");
  const review = useReviewWords();
  const known = report.skills.some((skill) => skill.level !== null);
  return (
    <section className={styles.reportSection} aria-labelledby="eu-report-skills">
      <h2 className={styles.panelTitle} id="eu-report-skills">
        {t("title")}
      </h2>
      <div>
        <h3 className={styles.subTitle}>{t("goal")}</h3>
        {report.goal ? (
          <p className={styles.quote} dir="auto">
            {report.goal.statement.he}
          </p>
        ) : (
          <p className={styles.muted}>{t("noGoal")}</p>
        )}
      </div>
      {!known ? (
        <p className={styles.muted}>{t("noEvidence")}</p>
      ) : (
        <div className={styles.tableRegion} role="region" aria-labelledby="eu-report-skills" tabIndex={0}>
          <table className={styles.table}>
            <caption>{r("skillsCaption")}</caption>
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
              {report.skills.map((skill) => (
                <tr key={skill.skill}>
                  <th scope="row">{skill.label.he}</th>
                  <td>{review.criterion(skill.criterion)}</td>
                  <td>{skill.level ? t(`levelWord.${skill.level}`) : <span className={styles.muted}>{t("unknown")}</span>}</td>
                  <td className={styles.num}>{skill.sessions}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function History({ report }: { report: TeacherStudentReport }) {
  const t = useTranslations("euTeacher.report.history");
  return (
    <section className={styles.reportSection} aria-labelledby="eu-report-history">
      <h2 className={styles.panelTitle} id="eu-report-history">
        {t("title")}
      </h2>
      {report.sessions.length === 0 ? (
        <p className={styles.muted}>{t("empty")}</p>
      ) : (
        <>
          <p className={styles.hint}>{t("lead", { count: report.sessions.length })}</p>
          {report.sessions.map((session) => (
            <Session key={session.session_id} session={session} />
          ))}
        </>
      )}
    </section>
  );
}

/** One session: what it was, its result with its standing, and each answer with where its score comes from. */
function Session({ session }: { session: ReportSessionView }) {
  const t = useTranslations("euTeacher.report.history");
  const result = useTranslations("euTeacher.session.result");
  const list = useTranslations("euTeacher.sessions.result");
  const words = useSessionWords();
  const moment = useMoment();
  const what = words.what(session);
  const date = moment(session.at);
  const status = words.status(session.status);
  const headingId = `eu-report-session-${session.session_id}`;
  const outcome = session.result;
  return (
    <section className={styles.reportSession} aria-labelledby={headingId}>
      <h3 className={styles.subTitle} id={headingId}>
        {t("session", { what, date })}
        {status ? <span className={styles.nameMeta}> · {status}</span> : null}
      </h3>
      {outcome === null ? (
        <p>{list("learning")}</p>
      ) : outcome.kind === "not_eligible" ? (
        <p>{result("notEligible")}</p>
      ) : (
        <>
          {outcome.total_display !== null && outcome.total !== null ? (
            <p>
              <strong className={styles.reportTotal}>{outcome.total_display}</strong> {result("outOf100")}
              <span className={styles.hint}> · {result("precise", { total: words.precise(outcome.total) })}</span>
            </p>
          ) : outcome.kind === "practice" ? (
            <p>{result("practice")}</p>
          ) : null}
          {outcome.withheld.length > 0 ? (
            <ul className={styles.plainList}>
              {outcome.withheld.map((code) => (
                <li key={code}>{words.withheld(code)}</li>
              ))}
            </ul>
          ) : null}
          {outcome.kind !== "practice" ? (
            outcome.standing === "teacher_reviewed" ? (
              <p>{result("reviewed")}</p>
            ) : (
              <p>
                <Pill tone="sand">{result("draftPill")}</Pill> {result("draft")}
              </p>
            )
          ) : null}
          {session.answers.length > 0 ? <Answers session={session} caption={t("answersCaption", { what, date })} labelledBy={headingId} /> : null}
        </>
      )}
    </section>
  );
}

function Answers({ session, caption, labelledBy }: { session: ReportSessionView; caption: string; labelledBy: string }) {
  const t = useTranslations("euTeacher.report.history");
  const review = useReviewWords();
  const words = useSessionWords();
  return (
    <div className={styles.tableRegion} role="region" aria-labelledby={labelledBy} tabIndex={0}>
      <table className={styles.table}>
        <caption>{caption}</caption>
        <thead>
          <tr>
            <th scope="col">{t("answer")}</th>
            <th scope="col">{t("score")}</th>
            <th scope="col">{t("standing")}</th>
            <th scope="col">{t("criteria")}</th>
            <th scope="col">{t("notes")}</th>
          </tr>
        </thead>
        <tbody>
          {session.answers.map((answer) => (
            <tr key={answer.response}>
              <th scope="row">{review.response(answer.response)}</th>
              <td>
                <Score answer={answer} />
              </td>
              <td>{words.answerSource(answer.status === null ? null : answer)}</td>
              <td>
                {answer.criteria ? (
                  <ul className={styles.lineList}>
                    {answer.criteria.map((criterion) => (
                      <li key={criterion.key}>
                        {t("criterionLine", { name: review.criterion(criterion.key), score: criterion.score === null ? "–" : words.precise(criterion.score) })}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <span className={styles.muted}>{t("noCriteria")}</span>
                )}
              </td>
              <td>
                <Notes answer={answer} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The score in force with its exam points, or the answer's state when none is in force. */
function Score({ answer }: { answer: ReportAnswerView }) {
  const t = useTranslations("euTeacher.report.history");
  const words = useSessionWords();
  if (answer.status === "zero" || answer.display === null) return <>{words.answerState(answer.status)}</>;
  return (
    <span className={styles.cellList}>
      <strong>{t("outOf100", { display: answer.display })}</strong>
      {answer.points !== null ? <span className={styles.nameMeta}>{t("points", { points: words.precise(answer.points), max: answer.max_points })}</span> : null}
    </span>
  );
}

function Notes({ answer }: { answer: ReportAnswerView }) {
  const t = useTranslations("euTeacher.report");
  const review = useReviewWords();
  const lines = [
    ...answer.zero_reasons.map((reason) => t("history.zero", { condition: review.zero(reason) })),
    ...answer.deductions.map((deduction) => (t.has(`deduction.${deduction.rule}`) ? t(`deduction.${deduction.rule}`, { percent: deduction.percent }) : t("deduction.other", { percent: deduction.percent, rule: deduction.rule }))),
  ];
  if (lines.length === 0) return <span className={styles.muted}>{t("history.noNotes")}</span>;
  return (
    <ul className={styles.lineList}>
      {lines.map((line) => (
        <li key={line}>{line}</li>
      ))}
    </ul>
  );
}

/** The school's own assessments: on its own scale, apart from the rubric's result, and never a COBE score. */
function School({ report }: { report: TeacherStudentReport }) {
  const t = useTranslations("euTeacher.school");
  const r = useTranslations("euTeacher.report.school");
  const student = useTranslations("euTeacher.student.school");
  const words = useSessionWords();
  const moment = useMoment();
  const day = useDay();
  const sessions = new Map(report.sessions.map((session) => [session.session_id, session]));
  return (
    <section className={styles.reportSection} aria-labelledby="eu-report-school">
      <h2 className={styles.panelTitle} id="eu-report-school">
        {student("title")}
      </h2>
      <p className={styles.hint}>{student("lead")}</p>
      {report.school_assessments.length === 0 ? (
        <p className={styles.muted}>{r("empty")}</p>
      ) : (
        <div className={styles.tableRegion} role="region" aria-labelledby="eu-report-school" tabIndex={0}>
          <table className={styles.table}>
            <caption>{t("caption", { count: report.school_assessments.length })}</caption>
            <thead>
              <tr>
                <th scope="col">{t("name")}</th>
                <th scope="col">{t("score")}</th>
                <th scope="col">{t("session")}</th>
                <th scope="col">{t("written")}</th>
                <th scope="col">{t("comment")}</th>
              </tr>
            </thead>
            <tbody>
              {report.school_assessments.map((row) => {
                const session = sessions.get(row.session_id);
                return (
                  <tr key={row.id}>
                    <th scope="row" dir="auto">
                      {row.title}
                    </th>
                    <td>{t("scoreOf", { score: words.precise(row.score), max: words.precise(row.max_score) })}</td>
                    <td>{session ? r("session", { what: words.what(session), date: moment(session.at) }) : <span className={styles.muted}>{r("olderSession")}</span>}</td>
                    <td className={styles.when}>{day(row.created_at)}</td>
                    <td dir="auto">{row.comment ?? <span className={styles.muted}>{t("noComment")}</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
