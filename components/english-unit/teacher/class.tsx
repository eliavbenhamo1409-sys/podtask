"use client";

/**
 * One class, for its teacher (spec §20): how many students it has and at
 * which level, how many practised, how many answers wait for her, the
 * class's picture skill by skill and its main gaps, and the list of its
 * students with what she may change for each. Then the school's consent to
 * AI processing, and the class's own settings.
 *
 * Every number is a count the server made by the same rules as the
 * students' own screens (`views/teacher.ts`): no averages, no guesses, and a
 * student the evidence says nothing about yet is counted as such. Nothing
 * here is a student's project, feedback, transcript or recording.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/lib/i18n/navigation";
import type { EuClientError } from "@/lib/english-unit/client/errors";
import { useEuQuery, type EuPrefetched } from "@/lib/english-unit/client/provider";
import { euRoutes } from "@/lib/english-unit/client/routes";
import type { TeacherClassView, TeacherStudentRow, UiLocale } from "@/lib/english-unit/types";
import { BackIcon } from "@/components/podtask/icons";
import { TabLabel } from "@/components/english-unit/shell/shell-parts";
import { ProblemState, StateScreen } from "@/components/english-unit/shell/states";
import { Button, ButtonLink, Card, Eyebrow, Notice, Pill, flipInRtl, focusInView } from "@/components/english-unit/ui/ui";
import { AccommodationsDialog, ConsentPanel, RemoveDialog, SettingsPanel, WithdrawDialog, type Tell } from "./class-actions";
import { JoinCodePanel, useClassWords, useDay, useHandedJoinCode, useRefusalText } from "./parts";
import { TeacherClassSkeleton } from "./skeletons";
import styles from "./teacher.module.css";

export function TeacherClassScreen({ id, initial }: { id: string; initial: Promise<EuPrefetched<"teacher.class_view">> }) {
  const t = useTranslations("euTeacher.class");
  const view = useEuQuery("teacher.class_view", { class_id: id }, { initial });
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
  if (!view.data) return <TeacherClassSkeleton />;
  return <TeacherClass view={view.data} refresh={view.refresh} />;
}

interface Said {
  text: string;
  tone: "info" | "error";
  focus: boolean;
  n: number;
}

type StudentDialog = {
  kind: "accommodations" | "remove" | "withdraw";
  student: TeacherStudentRow;
  n: number;
  open: boolean;
};

function TeacherClass({ view, refresh }: { view: TeacherClassView; refresh(): Promise<void> }) {
  const t = useTranslations("euTeacher.class");
  const words = useClassWords();
  const refusal = useRefusalText();
  const klass = view.class;
  const active = klass.status === "active";
  const grade = words.grade(klass.grade);

  // The code made on "My classes" a moment ago, or by "new code" here: shown until she puts it away.
  const handed = useHandedJoinCode(klass.id);
  const [code, setCode] = useState<string | null>(handed);
  const [said, setSaid] = useState<Said | null>(null);
  const [dialog, setDialog] = useState<StudentDialog | null>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const saidRef = useRef<HTMLDivElement>(null);

  const tell: Tell = useCallback((text, options = {}) => {
    setSaid((current) => ({
      text,
      tone: options.tone ?? "info",
      focus: options.focus ?? false,
      n: (current?.n ?? 0) + 1,
    }));
  }, []);
  useEffect(() => {
    if (said?.focus) focusInView(saidRef.current);
  }, [said]);

  const show = (kind: StudentDialog["kind"], student: TeacherStudentRow) =>
    setDialog((current) => ({
      kind,
      student,
      n: (current?.n ?? 0) + 1,
      open: true,
    }));
  const hide = useCallback(() => setDialog((current) => (current ? { ...current, open: false } : current)), []);
  const onGone = useCallback(
    (error: EuClientError) => {
      hide();
      tell(refusal(error), { focus: true });
      void refresh();
    },
    [hide, refresh, refusal, tell],
  );
  const onDone = useCallback(
    (text: string, focus: boolean) => {
      hide();
      tell(text, { focus });
    },
    [hide, tell],
  );

  const dialogProps = dialog
    ? {
        open: dialog.open,
        classId: klass.id,
        student: dialog.student,
        onClose: hide,
        onDone,
        onGone,
        refresh,
      }
    : null;

  return (
    <div className={styles.page}>
      <div className={styles.head}>
        <Link href={euRoutes.teacher()} className={styles.back}>
          <BackIcon className={flipInRtl} aria-hidden />
          <TabLabel>{t("back")}</TabLabel>
        </Link>
        <Eyebrow>{t("eyebrow")}</Eyebrow>
        <h1 className={styles.title} dir="auto" ref={titleRef} tabIndex={-1}>
          {klass.name}
        </h1>
        <span className={styles.pills}>
          <Pill tone="teal">{words.level(klass.unit_level)}</Pill>
          {grade ? <Pill>{grade}</Pill> : null}
          {active ? null : <Pill>{t("archivedPill")}</Pill>}
        </span>
      </div>

      {code ? (
        <JoinCodePanel
          key={code}
          code={code}
          onDone={() => {
            setCode(null);
            focusInView(titleRef.current);
          }}
        />
      ) : null}

      <div ref={saidRef} tabIndex={-1} className={styles.said}>
        {said ? (
          <Notice key={said.n} tone={said.tone} live>
            {said.text}
          </Notice>
        ) : null}
      </div>

      {active ? (
        <>
          <Overview view={view} />
          {view.students.length > 0 ? <Snapshot view={view} /> : null}
          <Roster view={view} onAction={show} />
        </>
      ) : (
        <Notice title={t("archived.title")}>{t("archived.body")}</Notice>
      )}

      <div className={styles.twoCol}>
        {active && view.students.length > 0 ? <ConsentPanel view={view} tell={tell} refresh={refresh} /> : null}
        <SettingsPanel view={view} tell={tell} refresh={refresh} onCode={setCode} />
      </div>

      {dialog && dialogProps ? (
        dialog.kind === "accommodations" ? (
          <AccommodationsDialog key={dialog.n} {...dialogProps} />
        ) : dialog.kind === "remove" ? (
          <RemoveDialog key={dialog.n} {...dialogProps} />
        ) : (
          <WithdrawDialog key={dialog.n} {...dialogProps} />
        )
      ) : null}
    </div>
  );
}

/* ------------------------------ the class in numbers ------------------------------ */

function Overview({ view }: { view: TeacherClassView }) {
  const t = useTranslations("euTeacher.class.stats");
  return (
    <section className={styles.group} aria-labelledby="eu-class-stats">
      <h2 className={styles.groupTitle} id="eu-class-stats">
        {t("label")}
      </h2>
      <dl className={styles.stats}>
        <div className={styles.stat}>
          <dt className={styles.statLabel}>{t("students")}</dt>
          <dd className={styles.statValue}>{view.students.length}</dd>
        </div>
        <div className={styles.stat}>
          <dt className={styles.statLabel}>{t("practised")}</dt>
          <dd className={styles.statValue}>{view.students_with_practice}</dd>
        </div>
        <div className={styles.stat}>
          <dt className={styles.statLabel}>{t("awaiting")}</dt>
          <dd className={styles.statValue}>{view.awaiting_review}</dd>
        </div>
      </dl>
      {view.awaiting_review > 0 ? (
        <Link href={euRoutes.teacherReviews()} className={styles.waitingLink}>
          <TabLabel>{t("toQueue")}</TabLabel>
        </Link>
      ) : null}
    </section>
  );
}

/**
 * The class's picture skill by skill: its main gaps first, in words, then
 * the counts behind them. A gap is named by the server's rule
 * (`CLASS_SNAPSHOT_RULES`), which the page states.
 */
function Snapshot({ view }: { view: TeacherClassView }) {
  const t = useTranslations("euTeacher.class");
  const locale = useLocale() as UiLocale;
  const evidence = view.skills.some((skill) => skill.building + skill.steady + skill.strong > 0);
  const gaps = view.gaps.map((key) => view.skills.find((skill) => skill.skill === key)).filter((skill) => skill !== undefined);
  return (
    <Card as="section" className={styles.panel} aria-labelledby="eu-class-snapshot">
      <h2 className={styles.panelTitle} id="eu-class-snapshot">
        {t("snapshot.title")}
      </h2>
      <h3 className={styles.subTitle}>{t("gaps.title")}</h3>
      {!evidence ? (
        <p className={styles.muted}>{t("gaps.noEvidence")}</p>
      ) : gaps.length === 0 ? (
        <p className={styles.muted}>{t("gaps.none")}</p>
      ) : (
        <ul className={styles.gaps}>
          {gaps.map((skill) => (
            <li key={skill.skill}>
              {t("gaps.item", {
                skill: skill.label[locale],
                building: skill.building,
                known: skill.building + skill.steady + skill.strong,
              })}
            </li>
          ))}
        </ul>
      )}
      <p className={styles.hint}>{t("gaps.rule")}</p>
      {/* A table in which every student is "not enough evidence yet" says nothing the sentence above does not. */}
      {evidence ? (
        <div className={styles.tableRegion} role="region" aria-labelledby="eu-class-snapshot" tabIndex={0}>
          <table className={styles.table}>
            <caption>{t("snapshot.caption")}</caption>
            <thead>
              <tr>
                <th scope="col">{t("snapshot.skill")}</th>
                <th scope="col" className={styles.num}>
                  {t("snapshot.building")}
                </th>
                <th scope="col" className={styles.num}>
                  {t("snapshot.steady")}
                </th>
                <th scope="col" className={styles.num}>
                  {t("snapshot.strong")}
                </th>
                <th scope="col" className={styles.num}>
                  {t("snapshot.unknown")}
                </th>
              </tr>
            </thead>
            <tbody>
              {view.skills.map((skill) => (
                <tr key={skill.skill}>
                  <th scope="row">{skill.label[locale]}</th>
                  <td className={styles.num}>{skill.building}</td>
                  <td className={styles.num}>{skill.steady}</td>
                  <td className={styles.num}>{skill.strong}</td>
                  <td className={styles.num}>{skill.unknown}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </Card>
  );
}

/* ------------------------------ the students ------------------------------ */

function Roster({ view, onAction }: { view: TeacherClassView; onAction(kind: StudentDialog["kind"], student: TeacherStudentRow): void }) {
  const t = useTranslations("euTeacher.class");
  const words = useClassWords();
  const day = useDay();
  const consent = (row: TeacherStudentRow): string => {
    if (row.ai_consent !== "granted") return t(`consentState.${row.ai_consent}`);
    return row.ai_basis && row.ai_basis !== "student" ? t(`consentState.${row.ai_basis}`) : t("consentState.granted");
  };
  return (
    <Card as="section" className={styles.panel} aria-labelledby="eu-class-roster">
      <h2 className={styles.panelTitle} id="eu-class-roster">
        {t("roster.title")}
      </h2>
      {view.students.length === 0 ? (
        <p className={styles.muted}>{t("roster.empty")}</p>
      ) : (
        <div className={styles.tableRegion} role="region" aria-labelledby="eu-class-roster" tabIndex={0}>
          <table className={styles.table}>
            <caption>{t("roster.caption", { count: view.students.length })}</caption>
            <thead>
              <tr>
                <th scope="col">{t("roster.name")}</th>
                <th scope="col" className={styles.num}>
                  {t("roster.level")}
                </th>
                <th scope="col">{t("roster.last")}</th>
                <th scope="col" className={styles.num}>
                  {t("roster.sessions")}
                </th>
                <th scope="col" className={styles.num}>
                  {t("roster.simulations")}
                </th>
                <th scope="col" className={styles.num}>
                  {t("roster.awaiting")}
                </th>
                <th scope="col">{t("roster.consent")}</th>
                <th scope="col">{t("roster.accommodations")}</th>
                <th scope="col">{t("roster.actions")}</th>
              </tr>
            </thead>
            <tbody>
              {view.students.map((row) => {
                const name = words.name(row.name);
                const accommodations = [
                  row.extra_time_percent !== null ? t("acc.extra", { percent: row.extra_time_percent }) : null,
                  row.question_text ? t("acc.text") : null,
                  row.clip_captions ? t("acc.captions") : null,
                ].filter((item) => item !== null);
                return (
                  <tr key={row.student_id}>
                    <th scope="row">
                      <span className={styles.nameCell}>
                        <Link href={euRoutes.teacherStudent(row.student_id)} className={styles.inlineLink} dir="auto">
                          {name}
                        </Link>
                        <span className={styles.nameMeta}>{t("roster.joined", { date: day(row.joined_at) })}</span>
                      </span>
                    </th>
                    <td className={styles.num}>{row.unit_level}</td>
                    <td className={styles.when}>{row.last_activity_at ? day(row.last_activity_at) : t("roster.never")}</td>
                    <td className={styles.num}>{row.sessions}</td>
                    <td className={styles.num}>{row.simulations}</td>
                    <td className={styles.num}>{row.awaiting_review}</td>
                    <td>{consent(row)}</td>
                    <td>
                      <span className={styles.cellList}>
                        {accommodations.length === 0 ? <span className={styles.muted}>{t("acc.none")}</span> : accommodations.map((item) => <span key={item}>{item}</span>)}
                      </span>
                    </td>
                    <td>
                      <span className={styles.rowActions}>
                        <Button size="small" tone="secondary" aria-label={t("actions.accommodationsFor", { name })} onClick={() => onAction("accommodations", row)}>
                          {t("actions.accommodations")}
                        </Button>
                        {row.ai_consent === "granted" ? (
                          <Button size="small" tone="quiet" aria-label={t("actions.withdrawFor", { name })} onClick={() => onAction("withdraw", row)}>
                            {t("actions.withdraw")}
                          </Button>
                        ) : null}
                        <Button size="small" tone="quiet" aria-label={t("actions.removeFor", { name })} onClick={() => onAction("remove", row)}>
                          {t("actions.remove")}
                        </Button>
                      </span>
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
