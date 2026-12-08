"use client";

/**
 * One session of a student, for her teacher (spec §20): its result as the
 * student's results page reads it, each answer's score in force and where
 * it comes from, and the school's own assessment of it.
 *
 * Recordings, transcripts and evidence are not here: each answer's page
 * hands them over and logs the access, so this page only links to it.
 * A school assessment is on the school's own scale and rubric: it is kept
 * apart, never changes the rubric's result, and is never shown as a COBE
 * score (spec §20). It is written once and kept as written.
 */
import { useId, useState, type ChangeEvent, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/lib/i18n/navigation";
import { useEuAction, useEuQuery, type EuPrefetched } from "@/lib/english-unit/client/provider";
import { euRoutes } from "@/lib/english-unit/client/routes";
import type { ResponseResult, SessionResult, TeacherSessionView } from "@/lib/english-unit/types";
import { BackIcon } from "@/components/podtask/icons";
import { TabLabel } from "@/components/english-unit/shell/shell-parts";
import { ProblemState, StateScreen } from "@/components/english-unit/shell/states";
import { Button, ButtonLink, Card, Eyebrow, Field, Notice, Pill, TextArea, TextInput, flipInRtl, focusInView } from "@/components/english-unit/ui/ui";
import { TEACHER_VIEWS, TeacherError, useClassWords, useMoment } from "./parts";
import { useReviewWords } from "./review-words";
import { SchoolAssessmentTable } from "./session-parts";
import { useSessionWords } from "./session-words";
import { TeacherSessionSkeleton } from "./skeletons";
import styles from "./teacher.module.css";

/** The server's limits on a school assessment (`SCHOOL_ASSESSMENT_RULES`), checked here first so a mistake is said beside its field. */
const SCHOOL = { titleMax: 120, commentMax: 1000, maxMin: 1, maxMax: 1000 } as const;

export function TeacherSessionScreen({ id, initial }: { id: string; initial: Promise<EuPrefetched<"teacher.session_view">> }) {
  const t = useTranslations("euTeacher.session");
  const view = useEuQuery("teacher.session_view", { session_id: id }, { initial });
  if (view.error) {
    if (view.error.status === 404) {
      return (
        <StateScreen
          title={t("notFound.title")}
          body={t("notFound.body")}
          action={
            <ButtonLink tone="quiet" href={euRoutes.teacherActivity()}>
              {t("notFound.action")}
            </ButtonLink>
          }
        />
      );
    }
    return <ProblemState error={view.error} onRetry={() => void view.refresh()} retrying={view.fetching} />;
  }
  if (!view.data) return <TeacherSessionSkeleton />;
  return <TeacherSession view={view.data} />;
}

function TeacherSession({ view }: { view: TeacherSessionView }) {
  const t = useTranslations("euTeacher.session");
  const words = useSessionWords();
  const names = useClassWords();
  const moment = useMoment();
  const name = names.name(view.student.name);
  const session = view.session;
  const status = words.status(session.status);

  return (
    <div className={styles.page}>
      <div className={styles.head}>
        <Link href={euRoutes.teacherStudent(view.student.id)} className={styles.back}>
          <BackIcon className={flipInRtl} aria-hidden />
          <TabLabel>{t("back", { name })}</TabLabel>
        </Link>
        <Eyebrow>
          <span dir="auto">{t("eyebrow", { name })}</span>
        </Eyebrow>
        <h1 className={styles.title}>{words.what(session)}</h1>
        <span className={styles.pills}>
          <Pill tone="teal">{names.level(session.unit_level)}</Pill>
          {status ? <Pill>{status}</Pill> : null}
        </span>
        <p className={styles.hint}>
          {session.started_at ? t("started", { date: moment(session.started_at) }) : null}
          {session.started_at && session.ended_at ? " · " : null}
          {session.ended_at ? t("ended", { date: moment(session.ended_at) }) : null}
        </p>
      </div>

      <ResultPanel result={view.result} />
      <Answers view={view} />
      <SchoolPanel view={view} />
    </div>
  );
}

/** The session's result as the student's results page reads it: a total only for a full simulation, and why there is none otherwise. */
function ResultPanel({ result }: { result: SessionResult | null }) {
  const t = useTranslations("euTeacher.session.result");
  const words = useSessionWords();
  const withheld = result ? result.withheld.filter((code) => code !== "not_a_simulation") : [];
  return (
    <Card as="section" className={styles.panel} aria-labelledby="eu-session-result">
      <h2 className={styles.panelTitle} id="eu-session-result">
        {t("title")}
      </h2>
      {!result ? (
        <p>{t("learning")}</p>
      ) : result.kind === "not_eligible" ? (
        <p>{t("notEligible")}</p>
      ) : (
        <>
          {/* A practice is never a simulation: one sentence says so, not the list of reasons a total is withheld. */}
          {result.withheld.includes("not_a_simulation") ? <p>{t("practice")}</p> : null}
          {result.totalDisplay !== null && result.total !== null ? (
            <p className={styles.standingScore}>
              <span className={styles.standingNumber}>{result.totalDisplay}</span> {t("outOf100")}
              <span className={styles.hint}> {t("precise", { total: words.precise(result.total) })}</span>
            </p>
          ) : null}
          {result.standing === "teacher_reviewed" ? (
            <p>{t("reviewed")}</p>
          ) : (
            <p>
              <Pill tone="sand">{t("draftPill")}</Pill> {t("draft")}
            </p>
          )}
          {/* With a total the points are the total itself: the line is for several answers with none. */}
          {result.total === null && result.responses.length > 1 ? (
            <p className={styles.hint}>{t("assessed", { points: words.precise(result.assessedPoints), outOf: words.precise(result.assessedOutOf) })}</p>
          ) : null}
          {withheld.length > 0 ? (
            <ul className={styles.plainList}>
              {withheld.map((code) => (
                <li key={code}>{words.withheld(code)}</li>
              ))}
            </ul>
          ) : null}
        </>
      )}
    </Card>
  );
}

function Answers({ view }: { view: TeacherSessionView }) {
  const t = useTranslations("euTeacher.session.answers");
  const words = useSessionWords();
  const review = useReviewWords();
  const byResponse = new Map<string, ResponseResult>((view.result?.responses ?? []).map((r) => [r.responseId, r]));
  return (
    <Card as="section" className={styles.panel} aria-labelledby="eu-session-answers">
      <h2 className={styles.panelTitle} id="eu-session-answers">
        {t("title")}
      </h2>
      <div className={styles.tableRegion} role="region" aria-labelledby="eu-session-answers" tabIndex={0}>
        <table className={styles.table}>
          <caption>{t("caption", { count: view.responses.length })}</caption>
          <thead>
            <tr>
              <th scope="col">{t("answer")}</th>
              <th scope="col">{t("state")}</th>
              <th scope="col">{t("score")}</th>
              <th scope="col">{t("source")}</th>
              <th scope="col">{t("action")}</th>
            </tr>
          </thead>
          <tbody>
            {view.responses.map((row) => {
              const result = byResponse.get(row.response_id) ?? null;
              const score = result?.score ?? null;
              const answer = review.response(row.response);
              return (
                <tr key={row.response_id}>
                  <th scope="row">{answer}</th>
                  <td>{words.answerState(row.status)}</td>
                  <td>
                    {result && score && result.display !== null && score.points !== null ? (
                      <span className={styles.cellList}>
                        <strong>{t("scoreDisplay", { display: result.display })}</strong>
                        <span className={styles.nameMeta}>{t("scorePoints", { points: words.precise(score.points), max: score.maxPoints })}</span>
                      </span>
                    ) : (
                      <span className={styles.muted}>{t("none")}</span>
                    )}
                  </td>
                  <td>{view.result ? words.answerSource(result) : <span className={styles.muted}>{t("none")}</span>}</td>
                  <td>
                    <ButtonLink size="small" tone="secondary" href={euRoutes.teacherReview(row.response_id)} aria-label={t("openFor", { answer })}>
                      {t("open")}
                    </ButtonLink>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

/* ------------------------------ the school's own assessment ------------------------------ */

function SchoolPanel({ view }: { view: TeacherSessionView }) {
  const t = useTranslations("euTeacher.school");
  const assessed = view.result !== null;
  return (
    <Card as="section" className={styles.panel} aria-labelledby="eu-session-school">
      <h2 className={styles.panelTitle} id="eu-session-school">
        {t("title")}
      </h2>
      <p className={styles.hint}>{t("lead")}</p>
      {view.school_assessments.length > 0 ? (
        <SchoolAssessmentTable assessments={view.school_assessments} captionId="eu-session-school" />
      ) : assessed ? (
        // A learning session never gets one: the line below says so, and "none yet" would promise one.
        <p className={styles.muted}>{t("empty")}</p>
      ) : null}
      {view.can_assess ? <SchoolForm sessionId={view.session.id} /> : <p className={styles.muted}>{assessed ? t("notEnded") : t("learning")}</p>}
    </Card>
  );
}

type SchoolField = "title" | "max" | "score" | "comment";

/** A number as a teacher types it: "7.5" or "7,5". Null when it is not one. */
function typedNumber(text: string): number | null {
  const trimmed = text.trim().replace(",", ".");
  if (trimmed === "" || !/^\d+(\.\d+)?$/.test(trimmed)) return null;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : null;
}

/**
 * Writing one. The form stays where it is after saving: the new row appears
 * in the table above it, and a polite message says so without moving focus.
 */
function SchoolForm({ sessionId }: { sessionId: string }) {
  const t = useTranslations("euTeacher.school.form");
  const id = useId();
  const ids: Record<SchoolField, string> = { title: `${id}-title`, max: `${id}-max`, score: `${id}-score`, comment: `${id}-comment` };
  const [title, setTitle] = useState("");
  const [max, setMax] = useState("");
  const [score, setScore] = useState("");
  const [comment, setComment] = useState("");
  const [problems, setProblems] = useState<Partial<Record<SchoolField, string>>>({});
  const [saved, setSaved] = useState(0);
  const save = useEuAction("teacher.school_assessment_create", {
    invalidates: TEACHER_VIEWS,
    onDone: () => {
      setTitle("");
      setMax("");
      setScore("");
      setComment("");
      setSaved((n) => n + 1);
    },
  });

  // Every field has a hint; its error joins it, and the field says it is invalid.
  const described = (field: SchoolField) => ({
    "aria-invalid": problems[field] ? true : undefined,
    "aria-describedby": problems[field] ? `${ids[field]}-hint ${ids[field]}-error` : `${ids[field]}-hint`,
  });
  // A field's error goes once she changes it; the others stay until she saves again.
  const edit = (field: SchoolField, set: (value: string) => void) => (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    set(event.target.value);
    if (problems[field]) setProblems((now) => ({ ...now, [field]: undefined }));
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setSaved(0);
    const found: Partial<Record<SchoolField, string>> = {};
    const name = title.trim();
    if (name.length === 0) found.title = t("titleNeeded");
    const maxValue = typedNumber(max);
    const maxOk = maxValue !== null && maxValue >= SCHOOL.maxMin && maxValue <= SCHOOL.maxMax;
    if (!maxOk) found.max = t("maxNeeded", { min: SCHOOL.maxMin, max: SCHOOL.maxMax });
    const scoreValue = typedNumber(score);
    if (!maxOk) {
      if (scoreValue === null) found.score = t("scoreNeedsMax");
    } else if (scoreValue === null || scoreValue < 0 || scoreValue > maxValue) found.score = t("scoreNeeded", { max: maxValue });
    setProblems(found);
    // The order of the fields on the screen.
    const first = (["title", "score", "max", "comment"] as const).find((field) => found[field]);
    if (first) {
      focusInView(document.getElementById(ids[first]));
      return;
    }
    if (maxValue === null || scoreValue === null) return;
    void save.run({ session_id: sessionId, title: name, score: scoreValue, max_score: maxValue, comment: comment.trim() === "" ? null : comment.trim() });
  };

  const titleId = `${id}-form-title`;
  return (
    <form className={styles.form} onSubmit={submit} noValidate aria-labelledby={titleId}>
      <h3 className={styles.subTitle} id={titleId}>
        {t("title")}
      </h3>
      <Field label={t("name")} hint={t("nameHint")} error={problems.title} htmlFor={ids.title} alert={false}>
        <TextInput id={ids.title} value={title} maxLength={SCHOOL.titleMax} onChange={edit("title", setTitle)} autoComplete="off" dir="auto" {...described("title")} />
      </Field>
      <div className={styles.twoFields}>
        <Field label={t("score")} hint={t("scoreHint")} error={problems.score} htmlFor={ids.score} alert={false}>
          <TextInput id={ids.score} value={score} inputMode="decimal" onChange={edit("score", setScore)} autoComplete="off" className={styles.gradeInput} {...described("score")} />
        </Field>
        <Field label={t("max")} hint={t("maxHint", { min: SCHOOL.maxMin, max: SCHOOL.maxMax })} error={problems.max} htmlFor={ids.max} alert={false}>
          <TextInput id={ids.max} value={max} inputMode="decimal" onChange={edit("max", setMax)} autoComplete="off" className={styles.gradeInput} {...described("max")} />
        </Field>
      </div>
      <Field label={t("comment")} hint={t("commentHint", { max: SCHOOL.commentMax })} error={problems.comment} htmlFor={ids.comment} alert={false}>
        <TextArea id={ids.comment} value={comment} maxLength={SCHOOL.commentMax} rows={3} onChange={edit("comment", setComment)} dir="auto" {...described("comment")} />
      </Field>
      <p className={styles.note}>{t("kept")}</p>
      <TeacherError error={save.error} />
      <div>
        <Button type="submit" pending={save.pending}>
          {t("submit")}
        </Button>
      </div>
      {saved > 0 ? (
        <Notice key={saved} live>
          {t("saved")}
        </Notice>
      ) : null}
    </form>
  );
}
