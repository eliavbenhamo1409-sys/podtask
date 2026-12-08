"use client";

/**
 * A teacher's home, "My classes" (spec §20): her classes with how many
 * students each has and how many of their answers wait for her, her
 * archived classes, and the form that opens a class. A teacher whose account
 * no school has been linked to yet is told so, in words, instead of a form
 * the server would refuse.
 *
 * Opening a class gives its join code once; her class's page shows it.
 */
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { Link, useRouter } from "@/lib/i18n/navigation";
import { useEuAction, useEuQuery, type EuPrefetched } from "@/lib/english-unit/client/provider";
import { euRoutes } from "@/lib/english-unit/client/routes";
import type { TeacherHomeView, UnitLevel } from "@/lib/english-unit/types";
import { ArrowIcon } from "@/components/podtask/icons";
import { TabLabel } from "@/components/english-unit/shell/shell-parts";
import { ProblemState } from "@/components/english-unit/shell/states";
import { Button, Card, Choices, Eyebrow, Field, Notice, Pill, TextInput, flipInRtl, focusInView } from "@/components/english-unit/ui/ui";
import { handJoinCode, TEACHER_VIEWS, TeacherError, useClassWords, useRefusalText } from "./parts";
import { TeacherHomeSkeleton } from "./skeletons";
import styles from "./teacher.module.css";

type HomeClass = TeacherHomeView["classes"][number];

export function TeacherHomeScreen({ initial }: { initial: Promise<EuPrefetched<"teacher.home">> }) {
  const home = useEuQuery("teacher.home", {}, { initial });
  if (home.error) return <ProblemState error={home.error} onRetry={() => void home.refresh()} retrying={home.fetching} />;
  if (!home.data) return <TeacherHomeSkeleton />;
  return <TeacherHome view={home.data} onStale={home.refresh} />;
}

function TeacherHome({ view, onStale }: { view: TeacherHomeView; onStale(): Promise<void> }) {
  const t = useTranslations("euTeacher.home");
  const active = view.classes.filter((klass) => klass.status === "active");
  const archived = view.classes.filter((klass) => klass.status === "archived");
  const school = view.teacher.has_school;
  return (
    <div className={styles.page}>
      <div className={styles.head}>
        <Eyebrow>{t("eyebrow")}</Eyebrow>
        <h1 className={styles.title}>{t("title")}</h1>
        <p className={styles.lead}>{t("lead")}</p>
      </div>

      {school ? null : (
        <Notice tone="warn" title={t("noSchool.title")}>
          {t("noSchool.body")}
        </Notice>
      )}

      <div className={styles.homeLayout}>
        <section className={styles.group} aria-labelledby="eu-classes-title">
          <h2 className={styles.groupTitle} id="eu-classes-title">
            {t("activeTitle")}
          </h2>
          {view.awaiting_review > 0 ? (
            <Link href={euRoutes.teacherReviews()} className={styles.waitingLink}>
              <TabLabel>{t("waiting", { count: view.awaiting_review })}</TabLabel>
            </Link>
          ) : null}
          {active.length > 0 ? <ClassList classes={active} /> : <p className={styles.muted}>{school ? t("empty") : t("emptyNoSchool")}</p>}
          {archived.length > 0 ? (
            <details className={styles.archived}>
              <summary>{t("archived", { count: archived.length })}</summary>
              <ClassList classes={archived} />
            </details>
          ) : null}
        </section>
        {school ? <CreateClass onStale={onStale} /> : null}
      </div>
    </div>
  );
}

function ClassList({ classes }: { classes: readonly HomeClass[] }) {
  const t = useTranslations("euTeacher.home");
  const words = useClassWords();
  return (
    <ul className={styles.classList}>
      {classes.map((klass) => {
        const grade = words.grade(klass.grade);
        return (
          <li key={klass.id}>
            <Link href={euRoutes.teacherClass(klass.id)} className={styles.classLink}>
              <span className={styles.classMain}>
                <span className={styles.className} dir="auto">
                  <TabLabel>{klass.name}</TabLabel>
                </span>
                <span className={styles.classMeta}>{grade ? `${words.level(klass.unit_level)} · ${grade}` : words.level(klass.unit_level)}</span>
              </span>
              <span className={styles.classCounts}>
                {klass.status === "archived" ? <Pill>{t("archivedPill")}</Pill> : <span>{t("students", { count: klass.students })}</span>}
                {klass.awaiting_review > 0 ? <span className={styles.waiting}>{t("awaiting", { count: klass.awaiting_review })}</span> : null}
              </span>
              <ArrowIcon className={flipInRtl} aria-hidden />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

type GradeChoice = "none" | 10 | 11 | 12;

function CreateClass({ onStale }: { onStale(): Promise<void> }) {
  const t = useTranslations("euTeacher.create");
  const words = useClassWords();
  const refusal = useRefusalText();
  const router = useRouter();
  const create = useEuAction("teacher.class_create", {
    invalidates: TEACHER_VIEWS,
  });
  // Her account lost its school since the page was read: the page reads her home again and says so above.
  useEffect(() => {
    if (create.error?.code === "teacher_has_no_school") void onStale();
  }, [create.error, onStale]);
  const [name, setName] = useState("");
  const [level, setLevel] = useState<UnitLevel | null>(null);
  const [grade, setGrade] = useState<GradeChoice>("none");
  const [problems, setProblems] = useState<{ name?: string; level?: string }>({});
  const levelsRef = useRef<HTMLDivElement>(null);
  const id = useId();
  const nameId = `${id}-name`;
  const levelErrorId = `${id}-level-error`;

  // A refusal about the name is said under the name; any other under the button.
  const nameRefused = create.error && create.error.code.startsWith("name_") ? refusal(create.error) : undefined;
  const nameProblem = problems.name ?? nameRefused;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (create.pending) return;
    const found: { name?: string; level?: string } = {};
    if (!name.trim()) found.name = t("nameMissing");
    if (level === null) found.level = t("levelMissing");
    setProblems(found);
    if (found.name) {
      focusInView(document.getElementById(nameId));
      return;
    }
    if (found.level || level === null) {
      focusInView(levelsRef.current?.querySelector<HTMLInputElement>("input"));
      return;
    }
    const out = await create.run({
      name: name.trim(),
      unit_level: level,
      grade: grade === "none" ? null : grade,
    });
    if (!out) return;
    handJoinCode(out.class_id, out.join_code);
    router.push(euRoutes.teacherClass(out.class_id));
  }

  return (
    <Card as="section" className={styles.panel} aria-labelledby={`${id}-title`}>
      <h2 className={styles.panelTitle} id={`${id}-title`}>
        {t("title")}
      </h2>
      <p className={styles.hint}>{t("lead")}</p>
      <form className={styles.form} onSubmit={(event) => void submit(event)} noValidate>
        <Field label={t("name")} hint={t("nameHint")} error={nameProblem} htmlFor={nameId}>
          <TextInput
            id={nameId}
            name="name"
            value={name}
            maxLength={80}
            autoComplete="off"
            dir="auto"
            aria-invalid={nameProblem ? true : undefined}
            aria-describedby={nameProblem ? `${nameId}-hint ${nameId}-error` : `${nameId}-hint`}
            onChange={(event) => {
              if (nameRefused) create.reset();
              setName(event.target.value);
            }}
          />
        </Field>
        <div ref={levelsRef}>
          <Choices<UnitLevel>
            legend={t("level")}
            describedBy={problems.level ? levelErrorId : undefined}
            options={[
              { value: 4, label: words.level(4) },
              { value: 5, label: words.level(5) },
            ]}
            value={level}
            onChange={(next) => {
              setLevel(next);
              setProblems((current) => ({ ...current, level: undefined }));
            }}
          />
          {problems.level ? (
            <p className={styles.choiceError} id={levelErrorId} role="alert">
              {problems.level}
            </p>
          ) : null}
        </div>
        <Choices<GradeChoice>
          legend={t("grade")}
          options={[
            { value: 10, label: words.grade(10) },
            { value: 11, label: words.grade(11) },
            { value: 12, label: words.grade(12) },
            { value: "none", label: t("gradeNone") },
          ]}
          value={grade}
          onChange={setGrade}
        />
        {create.error && !nameRefused ? <TeacherError error={create.error} /> : null}
        <div className={styles.actions}>
          <Button type="submit" size="large" pending={create.pending}>
            {t("submit")}
          </Button>
        </div>
      </form>
    </Card>
  );
}
