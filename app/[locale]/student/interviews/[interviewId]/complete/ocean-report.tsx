"use client";

import { useId, type CSSProperties, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/lib/i18n/navigation";
import { PrintButton } from "@/components/student/print-button";
import { CheckBadge } from "@/components/podtask/check-badge";
import {
  ArrowIcon,
  BarChartIcon,
  BulbIcon,
  ClockIcon,
  LeafIcon,
  QuoteIcon,
  UserIcon,
} from "@/components/podtask/icons";
import type { StudentReport } from "@/lib/student/student-service-supabase";
import {
  CRITERIA,
  LEVEL_KEYS,
  RUBRIC_MAX,
  needsLecturerReview,
  splitLead,
  type ForestMoment,
  type ForestReportHead,
} from "./forest-report";

/**
 * The Ocean completion screen (DESIGN.md): a navy header with the yellow
 * check, then the feedback in the order a student reads it best: what
 * worked, where to go deeper (with the next steps), the rubric as calm bars
 * with the overall score last, quotes from the student's own answers, and
 * the transcript row. Purely presentational: ScoreCard owns the polling,
 * the transcript and the disclosure state, exactly as for ForestReport.
 */

type Phase = "ready" | "scoring" | "slow" | "failed";

/** A criterion below this share of the scale reads as "room to grow" (sand). */
const GROW_BELOW = 0.6;

const pad2 = (n: number) => String(n).padStart(2, "0");

export function OceanReport({
  head,
  report,
  failed,
  timedOut,
  moments,
  more,
}: {
  head: ForestReportHead;
  /** The ready report, or null while it is being scored. */
  report: StudentReport | null;
  failed: boolean;
  timedOut: boolean;
  moments: ForestMoment[];
  /** Collapsible rows (the transcript). */
  more: ReactNode;
}) {
  const t = useTranslations("ocean.report");
  const tf = useTranslations("forestReport");
  const tc = useTranslations();
  const titleId = useId();
  const quotesId = useId();
  const review = report ? !head.personal && needsLecturerReview(report) : false;
  const phase: Phase = report ? "ready" : failed ? "failed" : timedOut ? "slow" : "scoring";
  const topics = (head.topics ?? []).filter(Boolean).slice(0, 4);

  const meta = [
    head.dateMono ?? head.dateLabel,
    head.durationLabel ? tf("metaDuration", { time: head.durationLabel }) : null,
    head.questionCount > 0 ? tf("metaQuestions", { count: head.questionCount }) : null,
  ].filter((x): x is string => Boolean(x));

  return (
    <div className="page or">
      <header className="or-hero oc-rise" aria-labelledby={titleId}>
        <div className="or-hero-main">
          <div className="or-hero-text">
            <CheckBadge size={64} className="or-hero-check" />
            <h1 id={titleId} className="or-title">
              {tf("title")}
            </h1>
            <p className="or-lead">
              {t(phase === "ready" ? "lead.ready" : phase === "scoring" ? "lead.scoring" : "lead.saved")}
            </p>
            <div className="or-work">
              <p className="or-assignment">
                <bdi>{head.assignmentTitle}</bdi>
              </p>
              <ul className="or-meta">
                {head.courseName && !head.personal ? (
                  <li className="or-course">
                    <bdi>{head.courseName}</bdi>
                  </li>
                ) : null}
                {meta.map((m) => (
                  <li key={m} className="mono">
                    <bdi>{m}</bdi>
                  </li>
                ))}
              </ul>
            </div>
            {topics.length > 0 ? (
              <div className="or-topics">
                <span className="or-topics-label">{t("topicsLabel")}</span>
                {topics.map((topic) => (
                  <span key={topic} className="chip-sand">
                    <bdi>{topic}</bdi>
                  </span>
                ))}
              </div>
            ) : null}
          </div>

          <div className="or-hero-actions no-print">
            <Link href="/student" className="btn btn-on-navy btn-lg or-cta">
              {tc("complete.backToDashboard")}
              <span className="icon-flip" aria-hidden>
                <ArrowIcon size={18} />
              </span>
            </Link>
            <PrintButton label={tc("complete.print")} className="btn or-print" />
          </div>
        </div>

        <ul className="or-status" aria-label={t("statusLabel")}>
          <li data-done="true">
            <CheckBadge size={20} />
            {t("status.saved")}
          </li>
          <li data-done={phase === "ready"} aria-live="polite">
            {phase === "ready" ? (
              <CheckBadge size={20} />
            ) : (
              <span className="or-dot" data-tone={phase} aria-hidden />
            )}
            {t(`status.${phase}`)}
          </li>
          <li data-done={!review && !head.personal}>
            {head.personal ? (
              <span className="or-status-icon" aria-hidden>
                <UserIcon size={13} />
              </span>
            ) : review ? (
              <span className="or-status-icon" aria-hidden>
                <ClockIcon size={13} />
              </span>
            ) : (
              <CheckBadge size={20} />
            )}
            {head.personal
              ? t("status.personal")
              : review
                ? tf("pendingReview")
                : t("status.lecturer")}
          </li>
        </ul>
      </header>

      {report ? (
        <div className="or-body">
          <div className="or-main">
            {report.summary ? (
              <section className="or-summary oc-rise" style={{ "--i": 1 } as CSSProperties}>
                <h2 className="or-eyebrow">{tf("summary")}</h2>
                <p dir="auto">{report.summary}</p>
              </section>
            ) : null}
            <FeedbackCard
              tone="keep"
              icon={<LeafIcon size={22} />}
              title={t("keepTitle")}
              sub={t("keepSub")}
              items={report.strengths}
              index={2}
            />
            <FeedbackCard
              tone="grow"
              icon={<BulbIcon size={22} />}
              title={t("growTitle")}
              sub={t("growSub")}
              items={report.weaknesses}
              next={report.recommendations}
              index={3}
            />
          </div>
          <aside className="or-side">
            <RubricCard report={report} review={review} />
          </aside>
        </div>
      ) : (
        <WaitCard phase={phase === "ready" ? "scoring" : phase} personal={head.personal} />
      )}

      {moments.length > 0 ? (
        <section className="or-quotes" aria-labelledby={quotesId}>
          <div className="or-section-head">
            <h2 id={quotesId} className="or-section-title">
              {t("quotesTitle")}
            </h2>
            <p className="or-section-sub">{tf("momentsSub")}</p>
          </div>
          <ul className="or-quote-list">
            {moments.map((m, i) => (
              <li key={`${i}-${m.quote.slice(0, 12)}`}>
                <figure className="or-quote">
                  <blockquote dir="auto">
                    <p>{m.quote}</p>
                  </blockquote>
                  {m.questionNumber !== null ? (
                    <figcaption className="mono">
                      {tf("momentQuestion", { n: m.questionNumber })}
                    </figcaption>
                  ) : null}
                </figure>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="card fr-more or-rows">{more}</section>
    </div>
  );
}

function FeedbackCard({
  tone,
  icon,
  title,
  sub,
  items,
  next = [],
  index,
}: {
  tone: "keep" | "grow";
  icon: ReactNode;
  title: string;
  sub: string;
  items: string[];
  /** Recommendations, shown as the next steps under the growth points. */
  next?: string[];
  index: number;
}) {
  const t = useTranslations("ocean.report");
  const headId = useId();
  if (items.length === 0 && next.length === 0) return null;
  // A bold point with a muted line only when every item has both parts, so
  // one card never mixes the two styles.
  const parts = items.map(splitLead);
  const twoPart = parts.length > 0 && parts.every((p) => p.rest);
  return (
    <section
      className="or-card or-feedback oc-rise"
      data-tone={tone}
      aria-labelledby={headId}
      style={{ "--i": index } as CSSProperties}
    >
      <div className="or-card-head">
        <span className="or-icon" data-tone={tone} aria-hidden>
          {icon}
        </span>
        <div className="or-card-headings">
          <h2 id={headId} className="or-card-title">
            {title}
          </h2>
          <p className="or-card-sub">{sub}</p>
        </div>
      </div>
      {items.length > 0 ? (
        <ol className="or-items">
          {items.map((item, i) => (
            <li key={`${i}-${item.slice(0, 12)}`}>
              <span className="or-item-num mono" aria-hidden>
                {pad2(i + 1)}
              </span>
              <div className="or-item-body" dir="auto">
                {twoPart ? (
                  <>
                    <span className="or-item-lead">{parts[i].lead}</span>
                    <span className="or-item-rest">{parts[i].rest}</span>
                  </>
                ) : (
                  <span className="or-item-text">{item}</span>
                )}
              </div>
            </li>
          ))}
        </ol>
      ) : null}
      {next.length > 0 ? (
        <div className="or-next">
          <h3 className="or-next-title">{t("nextTitle")}</h3>
          <ul className="or-next-list">
            {next.map((step, i) => (
              <li key={`${i}-${step.slice(0, 12)}`}>
                <span className="or-next-arrow icon-flip" aria-hidden>
                  <ArrowIcon size={16} />
                </span>
                <span dir="auto">{step}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

function RubricCard({ report, review }: { report: StudentReport; review: boolean }) {
  const t = useTranslations("ocean.report");
  const tf = useTranslations("forestReport");
  const tc = useTranslations();
  const headId = useId();
  const score =
    typeof report.overallScore === "number" ? Math.round(report.overallScore) : null;
  const level = report.overallLevel;
  const rows = report.rubric
    ? CRITERIA.map(({ key, labelKey }) => {
        const val = report.rubric?.[key];
        const has = typeof val === "number";
        const p = has ? Math.max(0, Math.min(1, val / RUBRIC_MAX)) : 0;
        return { key, label: tf(labelKey), val: has ? val : null, p, grow: has && p < GROW_BELOW };
      })
    : [];
  const tones = new Set(rows.filter((r) => r.val !== null).map((r) => (r.grow ? "grow" : "keep")));

  return (
    <section
      className="or-card or-rubric oc-rise"
      aria-labelledby={headId}
      style={{ "--i": 2 } as CSSProperties}
    >
      <div className="or-card-head">
        <span className="or-icon" data-tone="navy" aria-hidden>
          <BarChartIcon size={22} />
        </span>
        <div className="or-card-headings">
          <h2 id={headId} className="or-card-title">
            {t("rubricTitle")}
          </h2>
          {rows.length > 0 ? <p className="or-card-sub">{t("rubricSub")}</p> : null}
        </div>
      </div>

      {review ? (
        <span className="or-pending">
          <ClockIcon size={15} aria-hidden />
          {tf("pendingReview")}
        </span>
      ) : null}

      {rows.length > 0 ? (
        <ul className="or-criteria">
          {rows.map((r) => (
            <li key={r.key}>
              <div className="or-crit-row">
                <span className="or-crit-name">{r.label}</span>
                <span className="or-crit-val mono" dir="ltr">
                  <b>{r.val !== null ? r.val.toFixed(1) : "—"}</b>
                  {r.val !== null ? <span> / {RUBRIC_MAX}</span> : null}
                </span>
              </div>
              <div
                className="or-bar"
                role="meter"
                aria-valuemin={0}
                aria-valuemax={RUBRIC_MAX}
                aria-valuenow={r.val ?? undefined}
                aria-label={r.label}
              >
                <span
                  data-tone={r.grow ? "grow" : "keep"}
                  style={{ "--p": r.p } as CSSProperties}
                />
              </div>
            </li>
          ))}
        </ul>
      ) : null}

      {tones.size > 1 ? (
        <p className="or-legend" aria-hidden>
          <span data-tone="keep">{t("legendKeep")}</span>
          <span data-tone="grow">{t("legendGrow")}</span>
        </p>
      ) : null}

      <div className="or-overall">
        <div className="or-overall-text">
          <span className="or-overall-label">{t("overall")}</span>
          {level ? <span className="or-level">{tc(LEVEL_KEYS[level])}</span> : null}
        </div>
        <span className="or-overall-value" dir="ltr" aria-hidden>
          <span className="serif-num">{score ?? "—"}</span>
          <span className="mono">/ 100</span>
        </span>
        {score !== null ? (
          <span className="sr-only">{`${score} ${tc("complete.outOf100")}`}</span>
        ) : null}
      </div>
    </section>
  );
}

/**
 * Before the report lands: an honest wait (the grading call is one opaque
 * request, so no staged checkmarks) and a calm list of what will appear.
 */
function WaitCard({ phase, personal }: { phase: Exclude<Phase, "ready">; personal: boolean }) {
  const t = useTranslations("ocean.report");
  const tf = useTranslations("forestReport");
  const tc = useTranslations();
  const failed = phase === "failed";
  const coming = [
    { key: "keep", icon: <LeafIcon size={20} />, tone: "keep" },
    { key: "grow", icon: <BulbIcon size={20} />, tone: "grow" },
    { key: "rubric", icon: <BarChartIcon size={20} />, tone: "navy" },
    { key: "quotes", icon: <QuoteIcon size={20} />, tone: "navy" },
  ] as const;

  return (
    <section className="or-card or-wait oc-rise" style={{ "--i": 1 } as CSSProperties} aria-live="polite">
      <div className="or-wait-status">
        <h2 className="or-card-title">{failed ? t("wait.failedTitle") : t("wait.title")}</h2>
        {!failed ? (
          <div className="or-indeterminate" aria-hidden>
            <span />
          </div>
        ) : null}
        <p className="or-wait-body">
          {failed
            ? personal
              ? tf("failedPersonal")
              : tf("failedBody")
            : phase === "slow"
              ? tc("complete.scoringSlow")
              : tf("scoringBody")}
        </p>
        {phase === "slow" ? (
          <button
            type="button"
            className="btn btn-secondary or-refresh"
            onClick={() => window.location.reload()}
          >
            {tc("complete.refresh")}
          </button>
        ) : null}
      </div>
      {!failed ? (
        <div className="or-coming">
          <h3 className="or-coming-title">{t("wait.coming")}</h3>
          <ul className="or-coming-list">
            {coming.map((c) => (
              <li key={c.key}>
                <span className="or-icon or-icon-sm" data-tone={c.tone} aria-hidden>
                  {c.icon}
                </span>
                {t(`wait.item.${c.key}`)}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
