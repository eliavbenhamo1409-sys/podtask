"use client";

/**
 * The content library's front page: whether a simulation can be built, and a full one,
 * for each level, the content that ships with the code, how much of what a
 * simulation reads aloud is recorded in Aria's voice, the clips of Part C
 * with what each still needs, and every question set by part.
 *
 * Each row says its next step in words (the first reason it cannot go out,
 * or reach a simulation, yet); acting on a row is done on its own page.
 */
import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/lib/i18n/navigation";
import { useEuAction, useEuQuery, type EuPrefetched } from "@/lib/english-unit/client/provider";
import { euRoutes } from "@/lib/english-unit/client/routes";
import type { ContentHomeView, ExamPart, ReviewStatus } from "@/lib/english-unit/types";
import { ChevronIcon } from "@/components/podtask/icons";
import { ProblemState } from "@/components/english-unit/shell/states";
import { Button, ButtonLink, Card, Choices, En, Notice, Skeleton, flipInRtl } from "@/components/english-unit/ui/ui";
import { BlockerList, clock, CONTENT_VIEWS, ContentError, splitBlocker, StatusPills, useBlockerWords } from "./content-parts";
import { ContentLibrarySkeleton } from "./skeletons";
import styles from "./content.module.css";

type Filter = "all" | "waiting" | "approved" | "rejected";

const WAITING: ReadonlySet<ReviewStatus> = new Set(["ai_draft", "in_review"]);

function passes(filter: Filter, review: ReviewStatus): boolean {
  if (filter === "all") return true;
  if (filter === "waiting") return WAITING.has(review);
  return review === filter;
}

/** The first thing a row still needs, in words: going out, then a person's approval. */
function useNextStep() {
  const t = useTranslations("euContent.library.next");
  const wordsFor = useBlockerWords();
  return (row: { publication_status: string; publish_blockers: string[]; simulation_blockers: string[] }): string => {
    const first = row.publication_status === "published" ? row.simulation_blockers[0] : row.publish_blockers[0];
    if (!first) return row.publication_status === "published" ? t("done") : t("publish");
    const { owner, reason } = splitBlocker(first);
    if (owner) return t("aSet");
    return wordsFor(reason) ?? t("fix");
  };
}

function Simulation({ view }: { view: ContentHomeView }) {
  const t = useTranslations("euContent.library.simulation");
  return (
    <Card as="section" className={styles.panel} aria-labelledby="eu-sim">
      <h2 className={styles.panelTitle} id="eu-sim">
        {t("title")}
      </h2>
      <ul className={styles.levels}>
        {view.simulation.map((level) => {
          // Buildable is not full: a simulation may use Part A and Part B sets nobody approved, and its result then has no total.
          const full = level.ready && level.full_blockers.length === 0;
          return (
            <li key={level.level} className={styles.level}>
              <p className={styles.levelHead}>
                <strong>{t("level", { level: level.level })}</strong>
                <span className={full ? styles.good : styles.muted}>{full ? t("full") : level.ready ? t("partial") : t("notReady")}</span>
              </p>
              {level.ready ? <BlockerList codes={level.full_blockers} title={t("partialWhy")} /> : <BlockerList codes={level.blockers} title={t("missing")} />}
            </li>
          );
        })}
      </ul>
      <p className={styles.hint}>{t("note")}</p>
    </Card>
  );
}

function Builtin({ view, admin }: { view: ContentHomeView; admin: boolean }) {
  const t = useTranslations("euContent.library.builtin");
  const install = useEuAction("content.install_builtin", { invalidates: CONTENT_VIEWS });
  const [done, setDone] = useState<{ installed: number; updated: number } | null>(null);
  const { available, installed, outdated } = view.builtin;
  return (
    <Card as="section" className={styles.panel} aria-labelledby="eu-builtin">
      <h2 className={styles.panelTitle} id="eu-builtin">
        {t("title")}
      </h2>
      <p>{t("count", { installed, available })}</p>
      {outdated > 0 ? <p className={styles.hint}>{t("outdated", { count: outdated })}</p> : null}
      {admin ? (
        <div className={styles.controlsRow}>
          <Button
            tone={installed < available ? "primary" : "secondary"}
            onClick={async () => {
              setDone(await install.run({}));
            }}
            pending={install.pending}
          >
            {installed < available ? t("install") : t("refresh")}
          </Button>
        </div>
      ) : installed < available ? (
        <p className={styles.hint}>{t("adminOnly")}</p>
      ) : null}
      {done ? (
        <Notice live>{done.installed + done.updated > 0 ? t("installed", { installed: done.installed, updated: done.updated }) : t("nothing")}</Notice>
      ) : null}
      <ContentError error={install.error} />
    </Card>
  );
}

/** One press records until nothing is missing, a few lines a call. The cap is far above what a library needs: it only ends a loop that makes no sense. */
const MAX_RECORD_CALLS = 400;

type RecordRun = { state: "running" | "done" | "stopped" | "failed"; count: number };

/**
 * The simulation's recorded voice: how much of what a simulation reads aloud
 * is recorded, and, for an administrator, recording what is missing. The
 * card says before the button what recording sends to the voice provider.
 */
function RecordedVoice() {
  const t = useTranslations("euContent.library.voice");
  const query = useEuQuery("content.voice_view", {});
  const record = useEuAction("content.voice_record");
  const [run, setRun] = useState<RecordRun | null>(null);
  const finished = useRef<HTMLParagraphElement>(null);
  const view = query.data;

  // Recording everything removes the button that was pressed: focus goes to what it did, which is then read once.
  const done = run?.state === "done";
  useEffect(() => {
    if (done) finished.current?.focus();
  }, [done]);

  async function recordMissing() {
    let count = 0;
    setRun({ state: "running", count });
    for (let calls = 0; calls < MAX_RECORD_CALLS; calls++) {
      const out = await record.run({});
      if (!out) {
        // The call itself failed (its reason is shown below): what was recorded before it is kept.
        setRun(count > 0 ? { state: "stopped", count } : null);
        return;
      }
      count += out.recorded_now;
      query.set(out);
      const missing = out.script.total - out.script.recorded + (out.sets.total - out.sets.recorded);
      if (out.failed) return setRun({ state: "failed", count });
      if (missing === 0) return setRun({ state: "done", count });
      if (out.blocker !== null || out.recorded_now === 0) return setRun({ state: "stopped", count });
      setRun({ state: "running", count });
    }
    setRun({ state: "stopped", count });
  }

  const total = view ? view.script.total + view.sets.total : 0;
  const recorded = view ? view.script.recorded + view.sets.recorded : 0;
  const complete = view !== undefined && recorded === total;
  const running = run?.state === "running";
  return (
    <Card as="section" className={styles.panel} aria-labelledby="eu-voice">
      <h2 className={styles.panelTitle} id="eu-voice">
        {t("title")}
      </h2>
      <p>{t("lead")}</p>
      {view ? (
        <>
          <ul className={styles.voiceCounts}>
            <li>{t("script", { recorded: view.script.recorded, total: view.script.total })}</li>
            <li>{t("sets", { recorded: view.sets.recorded, total: view.sets.total })}</li>
          </ul>
          {/* Right after a recording the result below says it, so it is not said twice. */}
          {complete ? done ? null : <p className={styles.good}>{t("complete")}</p> : <p className={styles.hint}>{t("rule")}</p>}
          {complete ? null : view.blocker !== null ? (
            <Notice tone="warn">{t(view.blocker === "voice_changed" ? "voiceChanged" : "notConfigured")}</Notice>
          ) : view.may_record ? (
            <>
              <p className={styles.hint}>{t("sends")}</p>
              <div className={styles.controlsRow}>
                <Button onClick={() => void recordMissing()} pending={running}>
                  {t("record")}
                </Button>
              </div>
            </>
          ) : (
            <p className={styles.hint}>{t("adminOnly")}</p>
          )}
          {/* Progress is said as it changes; the region is there before the first press, so the first change is heard too. */}
          <p className={running ? styles.hint : styles.said} role="status">
            {running ? t("progress", { recorded, total }) : ""}
          </p>
          {run?.state === "done" ? (
            <p ref={finished} tabIndex={-1} className={styles.voiceDone}>
              {t("done", { count: run.count })}
            </p>
          ) : null}
          {run?.state === "stopped" ? <Notice live>{t("stopped", { count: run.count })}</Notice> : null}
          {run?.state === "failed" ? (
            <Notice tone="error" live>
              {t("failed", { count: run.count })}
            </Notice>
          ) : null}
          <ContentError error={record.error} />
        </>
      ) : query.error ? (
        <Notice
          tone="error"
          live
          action={
            <Button tone="secondary" size="small" onClick={() => void query.refresh()} pending={query.fetching}>
              {t("retry")}
            </Button>
          }
        >
          {t("loadFailed")}
        </Notice>
      ) : (
        <div aria-busy="true" className={styles.voiceCounts}>
          <Skeleton width="70%" height={18} />
          <Skeleton width="80%" height={18} />
        </div>
      )}
    </Card>
  );
}

function Clips({ view }: { view: ContentHomeView }) {
  const t = useTranslations("euContent.library.clips");
  const next = useNextStep();
  return (
    <section className={styles.group} aria-labelledby="eu-clips">
      <div className={styles.groupHead}>
        <h2 className={styles.groupTitle} id="eu-clips">
          {t("title")}
        </h2>
        <ButtonLink href={euRoutes.contentVideoNew()} tone="secondary" size="small">
          {t("add")}
        </ButtonLink>
      </div>
      {view.analysis_available ? null : <p className={styles.hint}>{t("noAnalysis")}</p>}
      {view.videos.length === 0 ? <Notice>{t("empty")}</Notice> : null}
      <ul className={styles.cards}>
        {view.videos.map((video) => (
          <li key={video.id}>
            <Link href={euRoutes.contentVideo(video.id)} className={styles.cardLink}>
              <span className={styles.cardMain}>
                <En className={styles.cardTitle}>{video.title}</En>
                <span className={styles.meta}>
                  <En>{video.creator}</En>
                  {video.seconds !== null ? (
                    <>
                      {" · "}
                      <span dir="ltr">{clock(video.seconds)}</span>
                    </>
                  ) : null}
                  {" · "}
                  {t("sets", { count: video.sets })}
                  {" · "}
                  {t("version", { n: video.content_version })}
                </span>
                <StatusPills review={video.review_status} publication={video.publication_status} bank={video.bank === "confidential" ? "confidential" : undefined} levels={video.levels} />
                <span className={styles.next}>{next(video)}</span>
              </span>
              <ChevronIcon className={flipInRtl} aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Sets({ view }: { view: ContentHomeView }) {
  const t = useTranslations("euContent.library.sets");
  const status = useTranslations("euContent.status");
  const next = useNextStep();
  const [filter, setFilter] = useState<Filter>("waiting");
  const parts: ExamPart[] = ["A", "B", "C"];
  return (
    <section className={styles.group} aria-labelledby="eu-sets">
      <h2 className={styles.groupTitle} id="eu-sets">
        {t("title")}
      </h2>
      <Choices<Filter>
        legend={t("filter")}
        value={filter}
        onChange={setFilter}
        options={[
          { value: "waiting", label: t("waiting") },
          { value: "approved", label: t("approved") },
          { value: "rejected", label: t("rejected") },
          { value: "all", label: t("all") },
        ]}
      />
      {parts.map((part) => {
        const rows = view.sets.filter((set) => set.part === part && passes(filter, set.review_status));
        const all = view.sets.filter((set) => set.part === part).length;
        return (
          <details key={part} className={styles.partGroup} open={part !== "C"}>
            <summary>
              <En>{`Part ${part}`}</En> · {t("count", { shown: rows.length, all })}
            </summary>
            {rows.length === 0 ? (
              <p className={styles.muted}>{t("none")}</p>
            ) : (
              <ul className={styles.rows}>
                {rows.map((set) => (
                  <li key={set.id} className={styles.row}>
                    <Link href={euRoutes.contentSet(set.id)} className={styles.rowLink}>
                      <En className={styles.code}>{set.key}</En>
                    </Link>
                    <span className={styles.rowMeta}>
                      {status(`review.${set.review_status}`)} · {status(`publication.${set.publication_status}`)}
                      {set.bank === "confidential" ? ` · ${status("bank.confidential")}` : ""}
                      {" · "}
                      {t("levels", { levels: set.levels.join(" · ") })}
                    </span>
                    <span className={styles.next}>{next(set)}</span>
                  </li>
                ))}
              </ul>
            )}
          </details>
        );
      })}
    </section>
  );
}

export function ContentLibrary({ initial }: { initial: Promise<EuPrefetched<"content.home">> }) {
  const t = useTranslations("euContent.library");
  const query = useEuQuery("content.home", {}, { initial });
  const who = useEuQuery("account.whoami", {});
  if (query.loading) return <ContentLibrarySkeleton />;
  if (!query.data) return query.error ? <ProblemState error={query.error} onRetry={() => void query.refresh()} retrying={query.fetching} /> : null;
  const view = query.data;
  const admin = who.data?.roles.includes("eu_admin") ?? false;
  return (
    <div className={styles.page}>
      <div className={styles.head}>
        <h1 className={styles.title}>{t("title")}</h1>
        <p className={styles.lead}>{t("lead")}</p>
      </div>
      <div className={styles.twoCol}>
        <Simulation view={view} />
        <Builtin view={view} admin={admin} />
        <RecordedVoice />
      </div>
      <Clips view={view} />
      <Sets view={view} />
    </div>
  );
}
