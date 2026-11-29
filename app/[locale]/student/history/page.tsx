import type { CSSProperties } from "react";
import { setRequestLocale, getTranslations } from "next-intl/server";
import type { Metadata } from "next";
import { StudentAppShell } from "@/components/student/student-app-shell";
import { Eyebrow } from "@/components/podtask/eyebrow";
import { Badge } from "@/components/podtask/chip";
import {
  ArrowIcon,
  CalendarIcon,
  CheckIcon,
  ClockIcon,
  FilePlusIcon,
  FileTextIcon,
  HistoryIcon,
} from "@/components/podtask/icons";
import { CheckBadge } from "@/components/podtask/check-badge";
import { Link } from "@/lib/i18n/navigation";
import { getStudentHistory } from "@/lib/student/student-service-server";
import { shortDate } from "@/lib/student/ocean-home";
import type { StudentHistoryEntry } from "@/lib/student/types";
import { getSkin, getTheme } from "@/lib/theme/server";
import { formatTime } from "@/lib/utils";

interface HistoryPageProps {
  params: Promise<{ locale: string }>;
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale });
  return { title: t("screens.history") };
}

export default async function HistoryPage({ params }: HistoryPageProps) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations();
  const entries = await getStudentHistory();

  const intl = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
  });

  if ((await getSkin()) === "ocean") {
    return (
      <StudentAppShell>
        <OceanHistory locale={locale} entries={entries} />
      </StudentAppShell>
    );
  }

  if ((await getTheme()) === "forest") {
    const numeric = new Intl.DateTimeFormat(locale, {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
    const dateOf = (iso: string) => {
      const d = new Date(iso);
      return iso && !Number.isNaN(d.getTime()) ? numeric.format(d) : "—";
    };
    const lengthOf = (seconds: number) =>
      seconds > 0
        ? `${Math.max(1, Math.round(seconds / 60))} ${t("common.minutes")}`
        : "—";

    return (
      <StudentAppShell>
        <div className="page fh-history">
          <header className="fh-head">
            <h1 className="display">{t("forestHome.history.title")}</h1>
            <p className="subtitle">{t("forestHome.history.subtitle")}</p>
          </header>

          {entries.length === 0 ? (
            <div className="card fh-card fh-empty-card">
              <p>{t("forestHome.history.empty")}</p>
              <Link href="/student/self/new" className="btn btn-primary">
                {t("forestHome.history.emptyCta")}
                <FilePlusIcon size={20} aria-hidden />
              </Link>
            </div>
          ) : (
            <section className="fh-assign">
              <div className="fh-assign-head">
                <h2 className="fh-section-title fh-count">
                  {t("forestHome.history.count", { count: entries.length })}
                </h2>
              </div>
              <table className="fh-table fh-table-history" role="table">
                <thead role="rowgroup">
                  <tr role="row">
                    <th role="columnheader" scope="col" className="fh-c-title">
                      {t("forestHome.history.colTitle")}
                    </th>
                    <th role="columnheader" scope="col" className="fh-c-course">
                      {t("forestHome.history.colCourse")}
                    </th>
                    <th role="columnheader" scope="col" className="fh-c-date">
                      {t("forestHome.history.colDate")}
                    </th>
                    <th role="columnheader" scope="col" className="fh-c-status">
                      {t("forestHome.history.colDuration")}
                    </th>
                    <th role="columnheader" scope="col" className="fh-c-action">
                      {t("forestHome.history.colAction")}
                    </th>
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  {entries.map((e) => (
                    <tr key={e.interviewId ?? e.assignmentId} role="row" className="fh-row">
                      <td role="cell" className="fh-c-title">
                        <span className="fh-doc" aria-hidden>
                          <FileTextIcon size={24} />
                        </span>
                        <span className="fh-row-title">{e.title}</span>
                      </td>
                      <td role="cell" className="fh-c-course">
                        {e.courseName || "—"}
                      </td>
                      <td role="cell" className="fh-c-date">
                        <CalendarIcon size={15} className="fh-m-only" aria-hidden />
                        <bdi>{dateOf(e.interviewedAt)}</bdi>
                      </td>
                      <td role="cell" className="fh-c-status fh-c-length">
                        <ClockIcon size={15} className="fh-m-only" aria-hidden />
                        {lengthOf(e.durationSeconds)}
                      </td>
                      <td role="cell" className="fh-c-action">
                        {e.interviewId ? (
                          <Link
                            href={`/student/interviews/${e.interviewId}/complete`}
                            className="fh-link"
                            aria-label={`${t("forestHome.history.open")}: ${e.title}`}
                          >
                            {t("forestHome.history.open")}
                            <span className="icon-flip fh-arrow" aria-hidden>
                              <ArrowIcon size={20} />
                            </span>
                          </Link>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}
        </div>
      </StudentAppShell>
    );
  }

  return (
    <StudentAppShell>
      <div className="page">
        <Eyebrow showDot>{t("screens.history")}</Eyebrow>
        <h1 className="display">{t("history.title")}</h1>
        <p className="subtitle">{t("history.subtitle")}</p>

        <div style={{ marginTop: 32 }}>
          {entries.length === 0 ? (
            <div className="card" style={{ padding: 40, textAlign: "center" }}>
              <p className="text-muted" style={{ fontSize: 15 }}>
                {t("history.empty")}
              </p>
            </div>
          ) : (
            <div className="flex-col" style={{ gap: 16 }}>
              {entries.map((e) => (
                <div
                  key={e.assignmentId}
                  className="card"
                  style={{ padding: 24 }}
                >
                  <div className="between">
                    <Badge variant="mint">
                      <CheckIcon size={12} />
                      {t("status.completed")}
                    </Badge>
                    <div
                      className="text-muted row"
                      style={{
                        gap: 8,
                        fontSize: 12,
                        fontWeight: 600,
                      }}
                    >
                      <ClockIcon /> {formatTime(e.durationSeconds)}
                    </div>
                  </div>
                  <h3
                    style={{
                      margin: "16px 0 6px",
                      fontSize: 19,
                      fontWeight: 800,
                      letterSpacing: "-0.01em",
                    }}
                  >
                    {e.title}
                  </h3>
                  <div
                    className="text-muted"
                    style={{ fontSize: 13, fontWeight: 500 }}
                  >
                    {e.courseName}
                  </div>
                  <div
                    className="between"
                    style={{ marginTop: 16, gap: 12, flexWrap: "wrap" }}
                  >
                    <div
                      className="row"
                      style={{
                        gap: 16,
                        rowGap: 6,
                        flexWrap: "wrap",
                        fontSize: 12,
                        color: "rgb(var(--ink-2))",
                        fontWeight: 600,
                      }}
                    >
                      <span>
                        {t("history.uploaded")}:{" "}
                        <bdi>{intl.format(new Date(e.uploadedAt))}</bdi>
                      </span>
                      <span style={{ color: "rgb(var(--line))" }}>·</span>
                      <span>
                        {t("history.interviewed")}:{" "}
                        <bdi>{intl.format(new Date(e.interviewedAt))}</bdi>
                      </span>
                    </div>
                    {e.interviewId && (
                      <Link
                        href={`/student/interviews/${e.interviewId}/complete`}
                        className="btn btn-secondary"
                        style={{ padding: "10px 16px", fontSize: 13 }}
                      >
                        {t("history.openReport")}
                        <span className="icon-flip">
                          <ArrowIcon size={14} />
                        </span>
                      </Link>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </StudentAppShell>
  );
}

/* ---------------------------------------------------------------------------
   Ocean skin (DESIGN.md): every finished conversation on a calm timeline,
   grouped by month. Each one carries the yellow check, a serif date and a
   mono meta line, and opens its feedback; a side column sums up the time
   spent with Aria and keeps self practice one click away.
   Styles: styles/themes/ocean/student.css (.os-*).
   --------------------------------------------------------------------------- */

async function OceanHistory({
  locale,
  entries,
}: {
  locale: string;
  entries: StudentHistoryEntry[];
}) {
  const t = await getTranslations();
  const whenOf = (e: StudentHistoryEntry) => e.interviewedAt || e.uploadedAt;
  const timeOf = (e: StudentHistoryEntry) => {
    const ms = Date.parse(whenOf(e));
    return Number.isNaN(ms) ? 0 : ms;
  };
  const sorted = [...entries].sort((a, b) => timeOf(b) - timeOf(a));

  // UTC, like every other date on the student screens (shortDate).
  const monthFmt = new Intl.DateTimeFormat(locale, {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  const weekdayFmt = new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" });
  const groups: Array<{ key: string; label: string; items: StudentHistoryEntry[] }> = [];
  for (const e of sorted) {
    const d = new Date(whenOf(e));
    const valid = !Number.isNaN(d.getTime());
    const key = valid ? `${d.getUTCFullYear()}-${d.getUTCMonth()}` : "undated";
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.items.push(e);
    else groups.push({ key, label: valid ? monthFmt.format(d) : "—", items: [e] });
  }

  const minutesOf = (seconds: number) => Math.max(1, Math.round(seconds / 60));
  const totalSeconds = entries.reduce((sum, e) => sum + Math.max(0, e.durationSeconds || 0), 0);
  const totalMinutes = totalSeconds > 0 ? minutesOf(totalSeconds) : 0;
  const open = t("forestHome.history.open");
  let order = 0;

  return (
    <div className="page os os-history">
      <header className="os-head oc-rise">
        <h1 className="os-title">{t("forestHome.history.title")}</h1>
        <p className="os-sub">{t("forestHome.history.subtitle")}</p>
      </header>

      {entries.length === 0 ? (
        <div className="os-card os-empty oc-rise" style={{ "--i": 1 } as CSSProperties}>
          <span className="os-empty-icon" aria-hidden>
            <HistoryIcon size={26} />
          </span>
          <p>{t("forestHome.history.empty")}</p>
          <Link href="/student/self/new" className="btn btn-primary">
            <FilePlusIcon size={20} aria-hidden />
            {t("forestHome.history.emptyCta")}
          </Link>
        </div>
      ) : (
        <div className="os-grid">
          <section
            className="os-timeline"
            aria-label={t("forestHome.history.count", { count: entries.length })}
          >
            {groups.map((g) => (
              <div key={g.key} className="os-tl-group">
                <h2 className="os-tl-month">{g.label}</h2>
                <ol className="os-tl-list">
                  {g.items.map((e) => {
                    order += 1;
                    const when = new Date(whenOf(e));
                    const href = e.interviewId
                      ? `/student/interviews/${e.interviewId}/complete`
                      : null;
                    const meta = [
                      e.durationSeconds > 0
                        ? t("ocean.home.recent.minutes", { minutes: minutesOf(e.durationSeconds) })
                        : null,
                      e.uploadedAt && shortDate(e.uploadedAt)
                        ? `${t("history.uploaded")} ${shortDate(e.uploadedAt)}`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(" · ");
                    return (
                      <li
                        key={e.interviewId ?? e.assignmentId}
                        className="os-tl-item oc-rise"
                        style={{ "--i": Math.min(order, 8) } as CSSProperties}
                      >
                        <span className="os-tl-node" aria-hidden>
                          <CheckBadge size={28} />
                        </span>
                        <article className="os-tl-card" data-link={href ? "true" : undefined}>
                          <div className="os-tl-date">
                            <span className="serif-num os-tl-day">
                              {shortDate(whenOf(e)) ?? "—"}
                            </span>
                            {Number.isNaN(when.getTime()) ? null : (
                              <span className="mono os-tl-weekday">{weekdayFmt.format(when)}</span>
                            )}
                          </div>
                          <div className="os-tl-body">
                            <h3 className="os-tl-title">
                              {href ? (
                                <Link
                                  href={href}
                                  className="os-tl-link"
                                  aria-label={`${e.title}: ${open}`}
                                >
                                  {e.title}
                                </Link>
                              ) : (
                                e.title
                              )}
                            </h3>
                            {e.courseName ? <p className="os-tl-course">{e.courseName}</p> : null}
                            {meta ? <p className="os-tl-meta mono">{meta}</p> : null}
                          </div>
                          {href ? (
                            <span className="os-tl-action" aria-hidden>
                              {open}
                              <span className="icon-flip">
                                <ArrowIcon size={16} />
                              </span>
                            </span>
                          ) : null}
                        </article>
                      </li>
                    );
                  })}
                </ol>
              </div>
            ))}
          </section>

          <aside className="os-side">
            <section
              className="os-card os-tally oc-rise"
              style={{ "--i": 1 } as CSSProperties}
              aria-label={t("ocean.home.stats.label")}
            >
              <dl className="os-tally-list">
                <div className="os-tally-item">
                  <dt className="os-tally-label">
                    {t("ocean.home.stats.talks", { count: entries.length })}
                  </dt>
                  <dd className="os-tally-num">{entries.length}</dd>
                </div>
                {totalMinutes > 0 ? (
                  <div className="os-tally-item">
                    <dt className="os-tally-label">
                      {t("ocean.student.history.minutesLabel", { count: totalMinutes })}
                    </dt>
                    <dd className="os-tally-num">{totalMinutes}</dd>
                  </div>
                ) : null}
              </dl>
            </section>
            <section
              className="os-card os-nudge oc-rise"
              style={{ "--i": 2 } as CSSProperties}
              aria-labelledby="os-nudge-title"
            >
              <span className="eyebrow">{t("ocean.home.practice.eyebrow")}</span>
              <h2 id="os-nudge-title" className="os-nudge-title">
                {t("ocean.home.practice.title")}
              </h2>
              <Link href="/student/self/new" className="btn btn-primary os-nudge-cta">
                <FilePlusIcon size={20} aria-hidden />
                {t("ocean.home.practice.cta")}
              </Link>
              <p className="os-nudge-note">{t("ocean.home.practice.private")}</p>
            </section>
          </aside>
        </div>
      )}
    </div>
  );
}
