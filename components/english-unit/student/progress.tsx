"use client";

/**
 * Her progress, the one screen with the deeper picture (specification §06):
 * the goal of her next practice, where she stands in each part of the exam
 * and skill by skill, and the sessions she did, each with its result.
 *
 * Nothing is computed here. A level is a word the server gives once enough
 * sessions stand behind it (`memory/profile.ts`); until then the screen says
 * there is not enough yet. There are no bars, percentages, averages or
 * trends, and a level is never told by colour alone. A score is never shown
 * without saying whether it is the system's draft or was checked by a
 * teacher (§20), and a session without one says why: the rules of her
 * teacher's lists (`views/shared.ts`), in words addressed to her.
 */
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { Link } from "@/lib/i18n/navigation";
import { useEuQuery, type EuPrefetched } from "@/lib/english-unit/client/provider";
import { euRoutes } from "@/lib/english-unit/client/routes";
import type { CriterionKey, PartCardView, ProgressView, SessionSummaryView, UiLocale } from "@/lib/english-unit/types";
import { BackIcon } from "@/components/podtask/icons";
import { ProblemState } from "@/components/english-unit/shell/states";
import { ButtonLink, Card, En, Pill, flipInRtl } from "@/components/english-unit/ui/ui";
import { unavailableKey } from "./part-words";
import { ProgressSkeleton } from "./skeletons";
import styles from "./student.module.css";

/** The rubric's criteria, in the rubric's order: the skills are grouped by the criterion each one serves. */
const CRITERIA: readonly CriterionKey[] = ["topic_development", "delivery", "vocabulary", "language"];
/** A criterion with more skills than this gets a row of its own. */
const WIDE_FROM = 4;

function useWhen() {
  const format = useFormatter();
  return (at: string, withTime = true) =>
    format.dateTime(new Date(at), withTime ? { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jerusalem" } : { dateStyle: "medium", timeZone: "Asia/Jerusalem" });
}

/* ------------------------------ the goal ------------------------------ */

function Goal({ view }: { view: ProgressView }) {
  const t = useTranslations("eu.progress.goal");
  const locale = useLocale() as UiLocale;
  const format = useFormatter();
  const label = (id: string) => view.skills.find((skill) => skill.skill === id)?.label[locale] ?? null;
  const goal = view.goal;
  const main = goal ? label(goal.skill) : null;
  const also = goal ? goal.secondary.map(label).filter((name): name is string => name !== null) : [];
  return (
    <Card as="section" className={styles.panel} aria-labelledby="eu-progress-goal">
      <h2 className={styles.panelTitle} id="eu-progress-goal">
        {t("title")}
      </h2>
      {goal ? (
        <div className={styles.group}>
          <p className={styles.goalLine}>{goal.statement[locale]}</p>
          {main ? <p className={styles.hint}>{t("skill", { skill: main })}</p> : null}
          {also.length > 0 ? <p className={styles.hint}>{t("also", { skills: format.list(also) })}</p> : null}
        </div>
      ) : (
        <p className={styles.hint}>{t("none")}</p>
      )}
    </Card>
  );
}

/* ------------------------------ the parts ------------------------------ */

function PartProgress({ card }: { card: PartCardView }) {
  const t = useTranslations("eu.progress.parts");
  const parts = useTranslations("eu.parts");
  const when = useWhen();
  const titleId = `eu-progress-part-${card.part}`;
  return (
    <Card as="article" className={styles.part} aria-labelledby={titleId}>
      <div className={styles.partHead}>
        <En>{`Part ${card.part}`}</En>
        <span>{parts("points", { points: card.points })}</span>
      </div>
      <h3 className={styles.partTitle} id={titleId}>
        {parts(`${card.part}.title`)}
      </h3>
      {card.answers === 0 ? (
        // Nothing practised: that is the whole state; "not enough yet" would only repeat it.
        <p className={styles.partState}>{parts("state.none")}</p>
      ) : (
        <div className={styles.group}>
          <p className={styles.partState}>{t("answers", { answers: card.answers, sessions: card.sessions })}</p>
          {card.last_at ? <p className={styles.partState}>{t("last", { date: when(card.last_at, false) })}</p> : null}
          <p className={styles.partState}>
            <span>{t("stand")}</span>
            {card.level ? <Pill tone="teal">{parts(`level.${card.level}`)}</Pill> : <span>{t("notYet")}</span>}
          </p>
        </div>
      )}
      <div className={styles.partAction}>
        {card.available ? (
          <ButtonLink tone="quiet" size="small" href={euRoutes.practice(card.part)} aria-label={parts("actionFor", { part: card.part })}>
            {parts("action")}
          </ButtonLink>
        ) : (
          <p className={styles.partState}>{parts(`unavailable.${unavailableKey(card.blockers)}`)}</p>
        )}
      </div>
    </Card>
  );
}

/* ------------------------------ skill by skill ------------------------------ */

function Skills({ view }: { view: ProgressView }) {
  const t = useTranslations("eu.progress.skills");
  const parts = useTranslations("eu.parts");
  const criteria = useTranslations("eu.results.criterion");
  const locale = useLocale() as UiLocale;
  const known = view.skills.some((skill) => skill.level !== null);
  return (
    <Card as="section" className={styles.panel} aria-labelledby="eu-progress-skills">
      <div className={styles.group}>
        <h2 className={styles.panelTitle} id="eu-progress-skills">
          {t("title")}
        </h2>
        <p className={styles.hint}>{t("words")}</p>
        {known ? null : <p className={styles.stateLine}>{t("none")}</p>}
      </div>
      <div className={styles.skillGroups}>
        {CRITERIA.map((criterion) => {
          const skills = view.skills.filter((skill) => skill.criterion === criterion);
          if (skills.length === 0) return null;
          const headingId = `eu-progress-criterion-${criterion}`;
          // A criterion with many skills takes the whole row, its list in two columns: the groups stay even.
          const wide = skills.length > WIDE_FROM;
          return (
            <section key={criterion} className={wide ? `${styles.skillGroup} ${styles.skillGroupWide}` : styles.skillGroup} aria-labelledby={headingId}>
              <div className={styles.group}>
                <h3 className={styles.blockTitle} id={headingId}>
                  <En>{criteria(`${criterion}.name`)}</En>
                </h3>
                <p className={styles.hint}>{criteria(`${criterion}.means`)}</p>
              </div>
              <ul className={wide ? `${styles.skillList} ${styles.skillListWide}` : styles.skillList}>
                {skills.map((skill) => (
                  <li key={skill.skill} className={styles.skillRow}>
                    <span className={styles.skillText}>
                      <span className={styles.skillName}>{skill.label[locale]}</span>
                      <span className={styles.hint}>{t("sessions", { count: skill.sessions })}</span>
                    </span>
                    {skill.level ? (
                      <Pill tone="teal">{parts(`level.${skill.level}`)}</Pill>
                    ) : skill.sessions > 0 ? (
                      <span className={styles.hint}>{t("notYet")}</span>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </Card>
  );
}

/* ------------------------------ the sessions ------------------------------ */

/** A session in her words: what it was, how it ended when not as planned, and its result with where it stands. */
function useSessionWords() {
  const t = useTranslations("eu.progress.history");
  const format = useFormatter();
  const points = (value: number) => format.number(value, { maximumFractionDigits: 2 });
  return {
    what(session: Pick<SessionSummaryView, "kind" | "mode" | "part">): string {
      if (session.kind === "simulation") return t("what.simulation");
      if (session.kind === "intro") return t("what.intro");
      const subject = session.kind === "part" && session.part ? t("what.part", { part: session.part }) : t("what.focus");
      return t("what.withMode", { subject, mode: t(`mode.${session.mode}`) });
    },
    status(status: SessionSummaryView["status"]): string | null {
      return status === "completed" ? null : t(`status.${status}`);
    },
    result(summary: SessionSummaryView): { score: string | null; label: string; draft: boolean } {
      const result = summary.result;
      if (!result) {
        const why = summary.kind === "intro" ? "intro" : summary.mode === "learning" ? "learning" : "none";
        return { score: null, label: t(`result.${why}`), draft: false };
      }
      if (result.kind === "not_eligible") return { score: null, label: t("result.notEligible"), draft: false };
      const draft = result.standing !== "teacher_reviewed";
      const label = draft ? t("result.draft") : t("result.reviewed");
      if (result.display !== null) return { score: t("result.outOf100", { score: result.display }), label, draft };
      if (summary.waiting > 0) return { score: null, label: t("result.waiting", { count: summary.waiting }), draft: false };
      // No answer of it was given a score (none could be assessed): nothing to count.
      if (result.assessed_out_of === 0) return { score: null, label: t("result.notAssessed"), draft: false };
      // Several answers, each with its own score, and no total: the points they were given.
      return { score: t("result.points", { points: points(result.assessed_points), outOf: points(result.assessed_out_of) }), label, draft };
    },
  };
}

function History({ view }: { view: ProgressView }) {
  const t = useTranslations("eu.progress.history");
  const words = useSessionWords();
  const when = useWhen();
  return (
    <Card as="section" className={styles.panel} aria-labelledby="eu-progress-history">
      <div className={styles.group}>
        <h2 className={styles.panelTitle} id="eu-progress-history">
          {t("title")}
        </h2>
        <p className={styles.hint}>
          {t("simulations", { count: view.simulations })}{" "}
          <Link href={euRoutes.simulation()} className={styles.inlineLink}>
            {t("toSimulation")}
          </Link>
        </p>
      </div>
      {view.history.length === 0 ? (
        <p className={styles.partState}>{t("none")}</p>
      ) : (
        <ul className={styles.taken}>
          {view.history.map((item) => {
            const what = words.what(item);
            const status = words.status(item.status);
            const result = words.result(item);
            const at = when(item.at);
            return (
              <li key={item.session_id} className={styles.takenRow}>
                <div className={styles.takenText}>
                  <strong>{what}</strong>
                  <span className={styles.takenMeta}>
                    <span>{at}</span>
                    {status ? <span>{status}</span> : null}
                  </span>
                  <span className={styles.takenMeta}>
                    {result.score ? <strong className={styles.takenScore}>{result.score}</strong> : null}
                    {result.draft ? <Pill tone="sand">{result.label}</Pill> : <span>{result.label}</span>}
                  </span>
                </div>
                <ButtonLink tone="quiet" size="small" href={euRoutes.results(item.session_id)} aria-label={t("openFor", { what, when: at })}>
                  {t("open")}
                </ButtonLink>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

/* ------------------------------ the page ------------------------------ */

function Progress({ view }: { view: ProgressView }) {
  const t = useTranslations("eu.progress");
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
      <Goal view={view} />
      <section className={styles.block} aria-labelledby="eu-progress-parts">
        <h2 className={styles.panelTitle} id="eu-progress-parts">
          {t("parts.title")}
        </h2>
        <div className={styles.parts}>
          {view.parts.map((card) => (
            <PartProgress key={card.part} card={card} />
          ))}
        </div>
      </section>
      <Skills view={view} />
      <History view={view} />
    </div>
  );
}

export function ProgressScreen({ initial }: { initial: Promise<EuPrefetched<"student.progress_view">> }) {
  const progress = useEuQuery("student.progress_view", {}, { initial });
  if (progress.error) return <ProblemState error={progress.error} onRetry={() => void progress.refresh()} retrying={progress.fetching} />;
  if (!progress.data) return <ProgressSkeleton />;
  return <Progress view={progress.data} />;
}
