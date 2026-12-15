"use client";

/**
 * The student's home, the "practice" section of her area: what to do now,
 * in three seconds.
 *
 * One navy panel with Aria, a short greeting, one sentence about the next
 * practice, how long it takes and ONE button. Below it the three parts of
 * the exam, each with what it is, where the student stands and a way in:
 * the whole card opens the part. Nothing of another section is repeated
 * here: the simulation, the project and the progress have their own tabs
 * (decided with the user on 2026-12-08: clear sections, nothing mixed).
 * No graphs, no tables, no numbers that the evidence does not support: a
 * level is a word, and it appears only when the server says there is enough
 * practice behind it.
 *
 * The server decides the next step (`HomeView.next`); this screen only
 * words it.
 */
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useLinkStatus } from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { Link, useRouter } from "@/lib/i18n/navigation";
import { useEuAction, useEuQuery, type EuPrefetched } from "@/lib/english-unit/client/provider";
import { euRoutes } from "@/lib/english-unit/client/routes";
import { useStartSession } from "@/lib/english-unit/client/use-start-session";
import type { EuRole, ExamPart, HomeView, OnboardResult, PartCardView, UiLocale, UnitLevel } from "@/lib/english-unit/types";
import { ArrowIcon } from "@/components/podtask/icons";
import { AriaStage } from "@/components/english-unit/aria/aria-stage";
import { NoticeDialog } from "@/components/english-unit/legal/notice-dialog";
import { opensTeacherArea } from "@/lib/english-unit/area-choice";
import { areaFor, useChosenArea, useWhoAmIPromise } from "@/components/english-unit/shell/shell-parts";
import { ProblemState } from "@/components/english-unit/shell/states";
import { Button, ButtonLink, Card, Choices, En, Notice, Pill, Spinner, TextInput, flipInRtl } from "@/components/english-unit/ui/ui";
import { unavailableKey } from "./part-words";
import { HomeSkeleton } from "./skeletons";
import styles from "./student.module.css";

type SchoolGrade = 10 | 11 | 12;

function firstName(name: string | null): string | null {
  const first = (name ?? "").trim().split(/\s+/)[0];
  return first ? first : null;
}

/* ------------------------------ onboarding ------------------------------ */

function Onboarding({ onDone }: { onDone(result: OnboardResult): void }) {
  const t = useTranslations("eu.home.onboard");
  const locale = useLocale() as UiLocale;
  const codeId = useId();
  const [grade, setGrade] = useState<SchoolGrade | null>(null);
  const [level, setLevel] = useState<UnitLevel | null>(null);
  const [code, setCode] = useState("");
  const [missing, setMissing] = useState(false);
  const onboard = useEuAction("student.onboard", { invalidates: ["account.whoami"] });

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (level === null) {
      setMissing(true);
      return;
    }
    const result = await onboard.run({ grade, unit_level: level, ui_language: locale, class_code: code.trim() === "" ? null : code.trim() });
    if (result) onDone(result);
  }

  return (
    <form className={styles.onboard} onSubmit={submit} noValidate>
      <Choices<UnitLevel>
        legend={t("level")}
        value={level}
        onChange={(value) => {
          setLevel(value);
          setMissing(false);
        }}
        options={[
          { value: 4, label: t("level4") },
          { value: 5, label: t("level5") },
        ]}
      />
      <Choices<SchoolGrade>
        legend={t("grade")}
        value={grade}
        onChange={setGrade}
        options={[
          { value: 10, label: t("grade10") },
          { value: 11, label: t("grade11") },
          { value: 12, label: t("grade12") },
        ]}
      />
      <details className={styles.codeToggle}>
        <summary>{t("code.toggle")}</summary>
        <div className={styles.codeField}>
          <label htmlFor={codeId}>{t("code.label")}</label>
          <TextInput
            id={codeId}
            value={code}
            onChange={(event) => setCode(event.target.value)}
            maxLength={40}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            dir="ltr"
            aria-describedby={`${codeId}-hint`}
          />
          <p id={`${codeId}-hint`}>{t("code.hint")}</p>
        </div>
      </details>
      {missing ? (
        <Notice tone="warn" live>
          {t("levelMissing")}
        </Notice>
      ) : null}
      {onboard.error ? (
        <Notice tone="error" live>
          {t("failed")}
        </Notice>
      ) : null}
      <div className={styles.heroAction}>
        <Button type="submit" tone="onNavy" size="large" pending={onboard.pending}>
          {t("submit")}
        </Button>
      </div>
    </form>
  );
}

/* ------------------------------ the three parts ------------------------------ */

/** The card's way in: its words and an arrow, or a spinner while the part's page is on its way, so a click is answered at once. */
function OpenLabel({ children }: { children: ReactNode }) {
  const { pending } = useLinkStatus();
  return (
    <>
      {children}
      {pending ? <Spinner /> : <ArrowIcon className={flipInRtl} aria-hidden />}
    </>
  );
}

/**
 * One part of the exam: its name, what it is, where she stands, and the way
 * in. The way in is one link whose area covers the card, so the whole card
 * opens the part and there is no button box; the words "to practise" stay in
 * sight so that it is clear what a click does. A part that cannot be
 * practised now says why instead, and is not a link.
 */
function PartCard({ card }: { card: PartCardView }) {
  const t = useTranslations("eu.parts");
  const titleId = useId();
  return (
    <Card as="article" className={card.available ? `${styles.part} ${styles.partOpen}` : styles.part} aria-labelledby={titleId}>
      <div className={styles.partHead}>
        <En>{`Part ${card.part}`}</En>
        <span>{t("points", { points: card.points })}</span>
      </div>
      <h3 className={styles.partTitle} id={titleId}>
        {t(`${card.part}.title`)}
      </h3>
      <p className={styles.partDesc}>{t(`${card.part}.desc`)}</p>
      {card.answers > 0 ? (
        <p className={styles.partState}>
          <span>{t("state.count", { answers: card.answers })}</span>
          {card.level ? <Pill tone="teal">{t(`level.${card.level}`)}</Pill> : <span>{t("state.noLevelYet")}</span>}
        </p>
      ) : card.available ? (
        <p className={styles.partState}>{t("state.none")}</p>
      ) : null}
      {card.available ? (
        <Link href={euRoutes.practice(card.part)} className={styles.partLink} aria-label={t("actionFor", { part: card.part })}>
          <OpenLabel>{t("action")}</OpenLabel>
        </Link>
      ) : (
        <p className={styles.partUnavailable}>{t(`unavailable.${unavailableKey(card.blockers)}`)}</p>
      )}
    </Card>
  );
}

/* ------------------------------ the screen ------------------------------ */

function Home({ view, onView }: { view: HomeView; onView(view: HomeView): void }) {
  const t = useTranslations("eu.home");
  const locale = useLocale() as UiLocale;
  const starter = useStartSession();
  const [noticeOpen, setNoticeOpen] = useState(false);
  const [joined, setJoined] = useState<OnboardResult | null>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const focusTitle = useRef(false);

  const next = view.next;
  const name = firstName(view.student.name);

  // After a step that replaces the panel's one button (joining, reading the notice), focus goes to the
  // panel's title: the keyboard and a screen reader stay where the new step is.
  useEffect(() => {
    if (!focusTitle.current) return;
    focusTitle.current = false;
    titleRef.current?.focus();
  }, [next.kind]);

  // The server leaves the first meeting out while no screen can hold it (`FIRST_MEETING_SCREEN`), and
  // the next practice comes from her evidence. Should a server offer it anyway, it is shown as a first practice.
  const practice: { part: ExamPart; mode: "learning" | "practice"; minutes: number } | null =
    next.kind === "practice"
      ? { part: next.part, mode: next.mode, minutes: next.minutes }
      : next.kind === "meet_aria"
        ? (() => {
            const first = view.parts.find((card) => card.available);
            return first ? { part: first.part, mode: "practice" as const, minutes: next.minutes } : null;
          })()
        : null;
  const practiceCard = practice ? (view.parts.find((card) => card.part === practice.part) ?? null) : null;
  const canPractise = practice !== null && practiceCard !== null && practiceCard.available;

  let title = name ? t("greeting", { name }) : t("greetingNoName");
  let line: string;
  if (next.kind === "onboard") {
    title = name ? t("onboard.title", { name }) : t("onboard.titleNoName");
    line = t("onboard.line");
  } else if (next.kind === "read_notice") {
    line = t("notice.line");
  } else if (next.kind === "resume") {
    line = next.part ? t("resume.line", { part: next.part }) : t("resume.lineSimulation");
  } else if (practice && canPractise) {
    line = view.goal ? t("practice.goal", { goal: view.goal.statement[locale] }) : t(`practice.line.${practice.part}`);
  } else {
    line = t("practice.nothing");
  }

  return (
    <div className={styles.page}>
      <section className={styles.hero} data-eu-navy aria-labelledby="eu-hero-title">
        <div className={styles.heroText}>
          <h1 className={styles.heroTitle} id="eu-hero-title" ref={titleRef} tabIndex={-1}>
            {title}
          </h1>
          <p className={styles.heroLine}>{line}</p>

          {next.kind === "onboard" ? (
            <Onboarding
              onDone={(result) => {
                focusTitle.current = true;
                setJoined(result);
                onView(result.home);
              }}
            />
          ) : null}

          {next.kind === "read_notice" ? (
            <div className={styles.heroAction}>
              <Button tone="onNavy" size="large" onClick={() => setNoticeOpen(true)}>
                {t("notice.action")}
              </Button>
            </div>
          ) : null}

          {next.kind === "resume" ? (
            <>
              <div className={styles.heroMeta}>
                <Pill tone="navy">{t("minutes", { minutes: next.minutes })}</Pill>
              </div>
              <div className={styles.heroAction}>
                <ButtonLink tone="onNavy" size="large" href={euRoutes.session(next.session_id)} icon={<ArrowIcon className={flipInRtl} aria-hidden />}>
                  {t("resume.action")}
                </ButtonLink>
              </div>
            </>
          ) : null}

          {practice && canPractise ? (
            <>
              <div className={styles.heroMeta}>
                <Pill tone="navy">{t("minutes", { minutes: practice.minutes })}</Pill>
                {/* The line names the part, except when it is the goal's sentence: only then does the part need its own chip. */}
                {view.goal ? (
                  <Pill tone="navy">
                    <En>{`Part ${practice.part}`}</En>
                  </Pill>
                ) : null}
              </div>
              <div className={styles.heroAction}>
                <Button tone="onNavy" size="large" pending={starter.pending} onClick={() => void starter.start({ kind: "part", mode: practice.mode, part: practice.part })}>
                  {t("practice.action")}
                </Button>
              </div>
            </>
          ) : null}
        </div>
        <AriaStage className={styles.heroAria} size="clamp(132px, 22vw, 220px)" state="idle" />
      </section>

      {starter.error ? (
        <Notice tone="error" live>
          {t("startFailed")}
        </Notice>
      ) : null}
      {joined && joined.class_joined && view.class ? <Notice live>{t("onboard.joined", { name: view.class.name })}</Notice> : null}
      {joined && joined.class_code_problem ? (
        <Notice tone="warn" live>
          {t(`onboard.codeProblem.${joined.class_code_problem}`)}
        </Notice>
      ) : null}

      <section className={styles.block} aria-labelledby="eu-home-parts">
        <h2 className={styles.panelTitle} id="eu-home-parts">
          {t("partsLabel")}
        </h2>
        <div className={styles.parts}>
          {view.parts.map((card) => (
            <PartCard key={card.part} card={card} />
          ))}
        </div>
      </section>

      <NoticeDialog
        open={noticeOpen}
        onClose={() => setNoticeOpen(false)}
        onAcknowledged={() => {
          focusTitle.current = true;
          setNoticeOpen(false);
        }}
      />
    </div>
  );
}

/**
 * The unit's address is the student's home. A teacher or an editor who opens
 * it is taken to her own area, not refused. A teacher's account also holds
 * the student role, so the account is read first: the answer the layout
 * already started reading, never a second request. A teacher who chose to
 * practise (the login page's student tab, or the link in her bar) stays:
 * this browser's choice is read after hydration, and until then a teacher
 * sees the skeleton, never a flash of the wrong area.
 *
 * The account and the home are read in two components, one prefetched view
 * each: a component that reads two could change the order of its `use()`
 * calls between a suspended render and its retry, and React would then hand
 * the second the first one's answer.
 */
export function HomeScreen({ initial }: { initial: Promise<EuPrefetched<"student.home">> }) {
  const router = useRouter();
  const whoami = useWhoAmIPromise();
  const who = useEuQuery("account.whoami", {}, { initial: whoami ?? undefined, staleMs: 5 * 60_000 });
  const roles = who.data?.roles ?? [];
  const chosen = useChosenArea();
  const deciding = roles.includes("teacher") && chosen === undefined;
  const teacher = !deciding && opensTeacherArea(roles, chosen ?? null) ? areaFor(roles) : null;
  useEffect(() => {
    if (teacher) router.replace(teacher);
  }, [teacher, router]);
  if (teacher || deciding || who.loading) return <HomeSkeleton />;
  return <StudentHome initial={initial} roles={roles} />;
}

function StudentHome({ initial, roles }: { initial: Promise<EuPrefetched<"student.home">>; roles: readonly EuRole[] }) {
  const home = useEuQuery("student.home", {}, { initial });
  const router = useRouter();
  // An account the home refuses (an editor) is taken to the area it has, if any.
  const elsewhere = home.error?.status === 403 ? areaFor(roles) : null;
  useEffect(() => {
    if (elsewhere) router.replace(elsewhere);
  }, [elsewhere, router]);
  if (elsewhere) return <HomeSkeleton />;
  if (home.error) return <ProblemState error={home.error} onRetry={() => void home.refresh()} retrying={home.fetching} />;
  if (!home.data) return <HomeSkeleton />;
  return <Home view={home.data} onView={home.set} />;
}
