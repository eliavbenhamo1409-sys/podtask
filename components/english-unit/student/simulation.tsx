"use client";

/**
 * The full simulation: the exam as it is, three parts in one sitting against
 * the exam's clock, with no help and no score until the end
 * (COBE-SPECIFICATION.md). What it is, whether she can take one now and why
 * not, the one she left open, and the ones she took, each with its result.
 *
 * The server decides everything here (`student.simulation_view`): whether
 * one can be built, whether it would count as full, and her time with any
 * extra time her teacher set.
 */
import { useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { Link } from "@/lib/i18n/navigation";
import { useEuQuery, type EuPrefetched } from "@/lib/english-unit/client/provider";
import { euRoutes } from "@/lib/english-unit/client/routes";
import { useStartSession } from "@/lib/english-unit/client/use-start-session";
import type { EuOutput, SessionSummaryView } from "@/lib/english-unit/types";
import { BackIcon } from "@/components/podtask/icons";
import { NoticeDialog } from "@/components/english-unit/legal/notice-dialog";
import { ProblemState } from "@/components/english-unit/shell/states";
import { Button, ButtonLink, Card, En, Eyebrow, Notice, flipInRtl } from "@/components/english-unit/ui/ui";
import { PracticeSkeleton } from "./skeletons";
import styles from "./student.module.css";

type SimulationView = EuOutput<"student.simulation_view">;

const CONTENT_BLOCKERS: ReadonlySet<string> = new Set(["no_part_a_sets", "no_part_b_set", "no_approved_clip"]);

/** One simulation she took, in a line: when, how it ended, and its result as the results page words it. */
function Taken({ item }: { item: SessionSummaryView }) {
  const t = useTranslations("eu.simulation.history");
  const results = useTranslations("eu.results");
  const format = useFormatter();
  const when = format.dateTime(new Date(item.at), { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jerusalem" });
  const result = item.result;
  return (
    <li className={styles.takenRow}>
      <div className={styles.takenText}>
        <strong>{when}</strong>
        <span className={styles.takenMeta}>
          {item.status === "interrupted" ? t("interrupted") : null}
          {result ? (
            result.kind === "full_simulation" && result.display !== null ? (
              <span>{t("score", { display: result.display })}</span>
            ) : (
              <span>{results(`kind.${result.kind}`)}</span>
            )
          ) : (
            <span>{t("noResult")}</span>
          )}
          {item.waiting > 0 ? <span>{t("waiting", { count: item.waiting })}</span> : null}
        </span>
      </div>
      <ButtonLink tone="quiet" size="small" href={euRoutes.results(item.session_id)} aria-label={t("openFor", { when })}>
        {t("open")}
      </ButtonLink>
    </li>
  );
}

function Simulation({ view }: { view: SimulationView }) {
  const t = useTranslations("eu.simulation");
  const starter = useStartSession();
  const [noticeOpen, setNoticeOpen] = useState(false);

  const minutes = Math.round(view.limit_seconds / 60);
  const needsNotice = view.blockers.includes("notice_not_read");
  const noContent = view.blockers.some((code) => CONTENT_BLOCKERS.has(code));

  return (
    <div className={styles.page}>
      <div className={styles.pageHead}>
        <Link href={euRoutes.home()} className={styles.back}>
          <BackIcon className={flipInRtl} aria-hidden />
          {t("back")}
        </Link>
        <Eyebrow>
          <En>Part A · Part B · Part C</En> · {t("minutes", { minutes })}
        </Eyebrow>
        <h1 className={styles.pageTitle}>{t("title")}</h1>
        <p className={styles.pageLead}>{t("lead")}</p>
      </div>

      {view.resume ? (
        <Notice
          title={t("resume.title")}
          action={
            <ButtonLink size="small" href={euRoutes.session(view.resume.session_id)}>
              {t("resume.action")}
            </ButtonLink>
          }
        >
          {t("resume.body")}
        </Notice>
      ) : null}

      <div className={styles.twoCol}>
        <Card as="section" className={styles.panel} aria-labelledby="eu-sim-start">
          <h2 className={styles.panelTitle} id="eu-sim-start">
            {t("start.title")}
          </h2>
          {noContent ? (
            <Notice tone="warn">{t("blocked.content")}</Notice>
          ) : view.resume ? (
            <p className={styles.modeHint}>{t("start.oneAtATime")}</p>
          ) : (
            <>
              {!view.full && !needsNotice ? <Notice tone="info">{t("start.partial")}</Notice> : null}
              {needsNotice ? <p className={styles.modeHint}>{t("blocked.notice")}</p> : null}
              {starter.error ? (
                <Notice tone="error" live>
                  {t("start.failed")}
                </Notice>
              ) : null}
              <div className={styles.startRow}>
                <Button
                  size="large"
                  pending={starter.pending}
                  onClick={() => {
                    if (needsNotice) return setNoticeOpen(true);
                    void starter.start({ kind: "simulation", mode: "exam" });
                  }}
                >
                  {needsNotice ? t("blocked.noticeAction") : t("start.action")}
                </Button>
                <span className={styles.startMeta}>{t("minutes", { minutes })}</span>
              </div>
            </>
          )}
        </Card>

        <Card as="section" className={styles.panel} aria-labelledby="eu-sim-facts">
          <h2 className={styles.panelTitle} id="eu-sim-facts">
            {t("facts.title")}
          </h2>
          <ul className={styles.facts}>
            <li>
              <span>{t("facts.parts")}</span>
            </li>
            <li>
              <span>{view.extra_time_percent ? t("facts.timeExtra", { minutes, percent: view.extra_time_percent }) : t("facts.time", { minutes })}</span>
            </li>
            <li>
              <span>{t("facts.noHelp")}</span>
            </li>
            <li>
              <span>{t("facts.results")}</span>
            </li>
          </ul>
          <p className={styles.partState}>{t("facts.notOfficial")}</p>
        </Card>
      </div>

      <Card as="section" className={styles.panel} aria-labelledby="eu-sim-history">
        <h2 className={styles.panelTitle} id="eu-sim-history">
          {t("history.title")}
        </h2>
        {view.history.length === 0 ? (
          <p className={styles.partState}>{t("history.none")}</p>
        ) : (
          <ul className={styles.taken}>
            {view.history.map((item) => (
              <Taken key={item.session_id} item={item} />
            ))}
          </ul>
        )}
      </Card>

      <NoticeDialog open={noticeOpen} onClose={() => setNoticeOpen(false)} onAcknowledged={() => setNoticeOpen(false)} />
    </div>
  );
}

export function SimulationScreen({ initial }: { initial: Promise<EuPrefetched<"student.simulation_view">> }) {
  const query = useEuQuery("student.simulation_view", {}, { initial });
  if (query.error) return <ProblemState error={query.error} onRetry={() => void query.refresh()} retrying={query.fetching} />;
  if (!query.data) return <PracticeSkeleton />;
  return <Simulation view={query.data} />;
}
