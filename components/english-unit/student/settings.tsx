"use client";

/**
 * Her settings, on one page: her details (her level, her grade, the
 * languages of the interface and of written feedback, and, to read, the
 * accommodations her teacher set), her class (join with a code, leave),
 * what she agreed to (the notice, the use of AI, a link for a parent) and
 * her data (delete the recordings, or everything).
 *
 * A change that cannot be undone says what it will do before it is made.
 * Every change says what it did after, in a status line a screen reader
 * announces, and the page shows the server's answer, never a guess. When a
 * change takes away the control that made it, focus goes to the heading of
 * its card, so the keyboard and a screen reader stay where the change is.
 */
import { useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Link, usePathname, useRouter } from "@/lib/i18n/navigation";
import { useEu, useEuAction, useEuQuery, type EuPrefetched } from "@/lib/english-unit/client/provider";
import { euRoutes } from "@/lib/english-unit/client/routes";
import type { SettingsView, UiLocale, UnitLevel } from "@/lib/english-unit/types";
import { BackIcon } from "@/components/podtask/icons";
import { ProblemState } from "@/components/english-unit/shell/states";
import { Button, Card, Choices, Field, Notice, TextInput, flipInRtl, focusInView } from "@/components/english-unit/ui/ui";
import { AskFirst, DataCard, Erased, PrivacyCard, Told, focusAfterDialog } from "./settings-privacy";
import { SettingsSkeleton } from "./skeletons";
import styles from "./student.module.css";

type SchoolGrade = 10 | 11 | 12;

/** Views that show her level, her languages or her class. */
const DETAIL_VIEWS = ["account.whoami", "student.home", "student.practice_view", "student.simulation_view", "student.progress_view"] as const;

/** Each language's name in its own language, marked as such for a screen reader. */
const LANGUAGES: ReadonlyArray<{ value: UiLocale; label: ReactNode }> = [
  { value: "he", label: <span lang="he">עברית</span> },
  { value: "en", label: <span lang="en">English</span> },
];

/* ------------------------------ her details ------------------------------ */

function DetailsCard({ view, onView }: { view: SettingsView; onView(view: SettingsView): void }) {
  const t = useTranslations("eu.settings.details");
  const onboard = useTranslations("eu.home.onboard");
  const locale = useLocale() as UiLocale;
  const router = useRouter();
  const pathname = usePathname();
  const id = useId();
  const [level, setLevel] = useState<UnitLevel>(view.student.unit_level);
  const [grade, setGrade] = useState<SchoolGrade | null>(view.student.grade);
  // The interface language is the address's: what she sees now, whatever was stored before.
  const [ui, setUi] = useState<UiLocale>(locale);
  const [feedback, setFeedback] = useState<UiLocale>(view.student.feedback_language);
  const [saved, setSaved] = useState(false);
  const save = useEuAction("student.settings_save", { invalidates: DETAIL_VIEWS });
  const student = view.student;
  const accommodations = student.extra_time_percent !== null || student.question_text || student.clip_captions;

  function changed<T>(set: (value: T) => void): (value: T) => void {
    return (value) => {
      set(value);
      setSaved(false);
    };
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (save.pending) return;
    setSaved(false);
    const out = await save.run({ unit_level: level, ...(grade !== null ? { grade } : {}), ui_language: ui, feedback_language: feedback });
    if (!out) return;
    onView(out);
    // A new interface language is the same page at the other language's address.
    if (ui !== locale) router.replace(pathname, { locale: ui });
    else setSaved(true);
  }

  return (
    <Card as="section" className={styles.panel} aria-labelledby={`${id}-title`}>
      <h2 className={styles.panelTitle} id={`${id}-title`}>
        {t("title")}
      </h2>
      <form className={styles.settingsForm} onSubmit={submit} noValidate>
        <div className={styles.group}>
          <Choices<UnitLevel>
            legend={onboard("level")}
            value={level}
            onChange={changed(setLevel)}
            describedBy={`${id}-level`}
            options={[
              { value: 4, label: onboard("level4") },
              { value: 5, label: onboard("level5") },
            ]}
          />
          <p className={styles.hint} id={`${id}-level`}>
            {t("levelHint")}
          </p>
        </div>
        <Choices<SchoolGrade>
          legend={onboard("grade")}
          value={grade}
          onChange={changed(setGrade)}
          options={[
            { value: 10, label: onboard("grade10") },
            { value: 11, label: onboard("grade11") },
            { value: 12, label: onboard("grade12") },
          ]}
        />
        <Choices<UiLocale> legend={t("ui")} value={ui} onChange={changed(setUi)} options={LANGUAGES} />
        <div className={styles.group}>
          <Choices<UiLocale> legend={t("feedback")} value={feedback} onChange={changed(setFeedback)} describedBy={`${id}-feedback`} options={LANGUAGES} />
          <p className={styles.hint} id={`${id}-feedback`}>
            {t("feedbackHint")}
          </p>
        </div>

        {accommodations ? (
          <div className={styles.accommodations}>
            <h3 className={styles.blockTitle}>{t("accommodations.title")}</h3>
            <ul className={styles.facts}>
              {student.extra_time_percent !== null ? <li>{t("accommodations.extra", { percent: student.extra_time_percent })}</li> : null}
              {student.question_text ? <li>{t("accommodations.questionText")}</li> : null}
              {student.clip_captions ? <li>{t("accommodations.captions")}</li> : null}
            </ul>
            <p className={styles.hint}>{t("accommodations.note")}</p>
          </div>
        ) : null}

        {save.error ? (
          <Notice tone="error" live>
            {t("failed")}
          </Notice>
        ) : null}
        <div className={styles.actions}>
          <Button type="submit" pending={save.pending}>
            {t("save")}
          </Button>
          <Told text={saved ? t("saved") : null} />
        </div>
      </form>
    </Card>
  );
}

/* ------------------------------ her class ------------------------------ */

function ClassCard({ view, onView }: { view: SettingsView; onView(view: SettingsView): void }) {
  const t = useTranslations("eu.settings.class");
  const id = useId();
  const codeId = `${id}-code`;
  const titleRef = useRef<HTMLHeadingElement>(null);
  const [code, setCode] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [told, setTold] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const join = useEuAction("student.class_join", { invalidates: ["student.home"] });
  const leave = useEuAction("student.class_leave", { invalidates: ["student.home"] });
  const klass = view.class;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (join.pending) return;
    setTold(null);
    if (code.trim() === "") {
      setProblem(t("codeMissing"));
      focusInView(document.getElementById(codeId));
      return;
    }
    setProblem(null);
    const out = await join.run({ code: code.trim() });
    if (!out) return;
    if (!out.joined || !out.class) {
      setProblem(t(`problem.${out.problem ?? "not_found"}`));
      focusInView(document.getElementById(codeId));
      return;
    }
    setCode("");
    onView({ ...view, class: out.class });
    setTold(t("joined", { name: out.class.name }));
    focusAfterDialog(titleRef);
  }

  async function confirmLeave() {
    if (!klass) return;
    const out = await leave.run({});
    if (!out) return;
    setAsking(false);
    onView({ ...view, class: null });
    setTold(t("left", { name: klass.name }));
    focusAfterDialog(titleRef);
  }

  return (
    <Card as="section" className={styles.panel} aria-labelledby={`${id}-title`}>
      <h2 className={styles.panelTitle} id={`${id}-title`} ref={titleRef} tabIndex={-1}>
        {t("title")}
      </h2>
      {klass ? (
        <>
          <div className={styles.group}>
            <p className={styles.strong}>{t("in", { name: klass.name })}</p>
            <p className={styles.body}>{t("inBody")}</p>
          </div>
          <div className={styles.actions}>
            <Button
              tone="quiet"
              onClick={() => {
                leave.reset();
                setAsking(true);
              }}
            >
              {t("leave")}
            </Button>
            <Told text={told} />
          </div>
        </>
      ) : (
        <form className={styles.settingsForm} onSubmit={submit} noValidate>
          <p className={styles.body}>{t("none")}</p>
          <div className={styles.codeRow}>
            <Field label={t("code")} hint={t("codeHint")} error={problem} htmlFor={codeId}>
              <TextInput
                id={codeId}
                value={code}
                onChange={(event) => {
                  setCode(event.target.value);
                  setProblem(null);
                }}
                maxLength={40}
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                dir="ltr"
                aria-invalid={problem ? true : undefined}
                aria-describedby={[`${codeId}-hint`, problem ? `${codeId}-error` : null].filter(Boolean).join(" ")}
              />
            </Field>
          </div>
          {join.error ? (
            <Notice tone="error" live>
              {t("failed")}
            </Notice>
          ) : null}
          <div className={styles.actions}>
            <Button type="submit" tone="secondary" pending={join.pending}>
              {t("join")}
            </Button>
            <Told text={told} />
          </div>
        </form>
      )}
      <AskFirst
        open={asking && klass !== null}
        title={klass ? t("leaveTitle", { name: klass.name }) : ""}
        confirm={t("leaveConfirm")}
        pending={leave.pending}
        error={leave.error ? t("failed") : null}
        onConfirm={() => void confirmLeave()}
        onClose={() => setAsking(false)}
      >
        <p>{t("leaveBody")}</p>
      </AskFirst>
    </Card>
  );
}

/* ------------------------------ the page ------------------------------ */

function Settings({ view, onView, onErased }: { view: SettingsView; onView(view: SettingsView): void; onErased(): void }) {
  const t = useTranslations("eu.settings");
  return (
    <div className={styles.page}>
      <div className={styles.pageHead}>
        <Link href={euRoutes.home()} className={styles.back}>
          <BackIcon className={flipInRtl} aria-hidden />
          {t("back")}
        </Link>
        <h1 className={styles.pageTitle}>{t("title")}</h1>
        <p className={styles.pageLead}>{t("lead")}</p>
      </div>
      <div className={styles.settings}>
        <div className={styles.settingsCol}>
          <DetailsCard view={view} onView={onView} />
          <ClassCard view={view} onView={onView} />
        </div>
        <div className={styles.settingsCol}>
          <PrivacyCard view={view} onView={onView} />
          <DataCard onErased={onErased} />
        </div>
      </div>
    </div>
  );
}

export function SettingsScreen({ initial }: { initial: Promise<EuPrefetched<"student.settings_view">> }) {
  const { cache } = useEu();
  const settings = useEuQuery("student.settings_view", {}, { initial });
  const [erased, setErased] = useState(false);
  // After "delete everything" there is no student to show settings for: the page says what happened, in place.
  if (erased) return <Erased />;
  if (settings.error) return <ProblemState error={settings.error} onRetry={() => void settings.refresh()} retrying={settings.fetching} />;
  if (!settings.data) return <SettingsSkeleton />;
  return (
    <Settings
      view={settings.data}
      onView={settings.set}
      onErased={() => {
        setErased(true);
        // Her old views (this page's, home's, her history) must never be shown again, not even for a moment.
        cache.forget((action) => action.startsWith("student."));
      }}
    />
  );
}
