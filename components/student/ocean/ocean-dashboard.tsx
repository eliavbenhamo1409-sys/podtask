import type { CSSProperties } from "react";
import { getTranslations } from "next-intl/server";
import { Link } from "@/lib/i18n/navigation";
import { NeuralMind, type MindState } from "@/components/podtask/neural-mind";
import { CheckBadge } from "@/components/podtask/check-badge";
import { ArrowIcon, FilePlusIcon, HistoryIcon } from "@/components/podtask/icons";
import {
  heroStateOf,
  isPersonalAssignment,
  nextDue,
  pickHeroAssignment,
  relLabel,
  shortDate,
  talkMinutes,
  type HeroState,
} from "@/lib/student/ocean-home";
import type { StudentAssignment, StudentHistoryEntry } from "@/lib/student/types";
import { QueueGrid, type QueueItem } from "./queue-grid";

/** The interview plan is always five questions (CLAUDE.md, student flow). */
const PLANNED_QUESTIONS = 5;

const MIND_FOR: Record<HeroState, { state: MindState; ambient: boolean }> = {
  ready: { state: "speaking", ambient: true },
  inInterview: { state: "listening", ambient: false },
  micTest: { state: "listening", ambient: false },
  processing: { state: "thinking", ambient: false },
  upload: { state: "idle", ambient: true },
  failed: { state: "idle", ambient: false },
  practice: { state: "idle", ambient: true },
};

interface OceanDashboardProps {
  firstName: string;
  /** Every assignment with its server-resolved next route. */
  items: Array<{ assignment: StudentAssignment; href: string }>;
  history: StudentHistoryEntry[];
}

/**
 * The Ocean student home (DESIGN.md): a navy hero about the one next step
 * with Aria's mind beside it, a self-practice row, then the lecturer queue.
 */
export async function OceanDashboard({ firstName, items, history }: OceanDashboardProps) {
  const t = await getTranslations("ocean.home");
  const lecturer = items.filter((i) => !isPersonalAssignment(i.assignment));
  const personalIds = new Set(
    items.filter((i) => isPersonalAssignment(i.assignment)).map((i) => i.assignment.id),
  );
  const lecturerAssignments = lecturer.map((i) => i.assignment);
  const hero = pickHeroAssignment(lecturerAssignments);
  const heroHref = hero ? lecturer.find((i) => i.assignment.id === hero.id)?.href : undefined;
  const state = heroStateOf(hero);
  const mind = MIND_FOR[state];

  const openCount = lecturerAssignments.filter((a) => a.status !== "completed").length;
  const doneCount = lecturerAssignments.length - openCount;
  const total = lecturerAssignments.length;
  const due = nextDue(lecturerAssignments);
  const dueRel = due ? relLabel(due.dueAt) : null;
  const minutes = talkMinutes(history);

  const ctaHref = state === "practice" ? "/student/self/new" : (heroHref ?? "/student");
  const heroDue = hero ? shortDate(hero.dueAt) : null;
  const relText = (r: ReturnType<typeof relLabel>) =>
    r ? (r.key === "days" ? t("queue.rel.days", { count: r.count }) : t(`queue.rel.${r.key}`)) : null;

  const queue: QueueItem[] = lecturer.map(({ assignment: a, href }) => ({
    id: a.id,
    title: a.title,
    course: a.courseName,
    status: a.status,
    href,
    date: shortDate(a.dueAt),
    rel: a.status === "completed" ? t("queue.rel.submitted") : relText(relLabel(a.dueAt)),
    isNext: hero?.id === a.id,
  }));

  const recent = [...history]
    .sort((a, b) => Date.parse(b.interviewedAt || b.uploadedAt) - Date.parse(a.interviewedAt || a.uploadedAt))
    .slice(0, 3);

  return (
    <div className="page od">
      {/* ---- Hero: the one next step, with Aria beside it ---- */}
      <section className="od-hero oc-rise" aria-labelledby="od-hero-title" data-state={state}>
        <div className="od-hero-main">
          <div className="od-hero-text">
            <span className="od-pill">
              <span className="od-live" aria-hidden />
              {firstName ? t("hello", { name: firstName }) : t("helloNoName")}
              <span className="od-pill-sep" aria-hidden>
                ·
              </span>
              {t(`pill.${state}`)}
            </span>
            <h1 id="od-hero-title" className="od-headline">
              {t(`headline.${state}`)}
            </h1>
            {hero ? (
              <p className="od-assignment">
                {t("assignmentLine", { title: hero.title, course: hero.courseName })}
                {heroDue ? (
                  <>
                    <span aria-hidden> · </span>
                    {t("due", { date: heroDue })}
                  </>
                ) : null}
              </p>
            ) : null}
            {state === "processing" || state === "practice" ? (
              <p className="od-lead">{t(`lead.${state}`)}</p>
            ) : null}
            {hero && (state === "ready" || state === "micTest" || state === "inInterview") ? (
              <div className="od-topics">
                {hero.topics.length > 0 ? (
                  <>
                    <span className="od-topics-label">{t("topicsLabel")}</span>
                    {hero.topics.slice(0, 4).map((topic) => (
                      <span key={topic} className="chip-sand">
                        {topic}
                      </span>
                    ))}
                  </>
                ) : null}
                <span className="od-plan mono">
                  {hero.topics.length > 0 ? "· " : ""}
                  {t("plan", {
                    questions: PLANNED_QUESTIONS,
                    minutes: hero.estimatedInterviewMinutes || 12,
                  })}
                </span>
              </div>
            ) : null}
            <div className="od-links">
              {state === "practice" ? null : (
                <Link href="/student/self/new" className="od-link">
                  {t("linkPractice")}
                </Link>
              )}
              <Link href="/student/history" className="od-link">
                {t("linkHistory")}
              </Link>
            </div>
          </div>

          <div className="od-hero-aside">
            <div className="od-mind">
              <NeuralMind state={mind.state} ambient={mind.ambient} tone="night" />
            </div>
            <Link href={ctaHref} className="btn btn-on-navy btn-lg od-cta">
              {t(`cta.${state}`)}
              <span className="icon-flip" aria-hidden>
                <ArrowIcon size={18} />
              </span>
            </Link>
            <span className="od-cta-caption">{t(`ctaCaption.${state}`)}</span>
          </div>
        </div>

        <dl className="od-stats" aria-label={t("stats.label")}>
          <div className="od-stat">
            <dt className="od-stat-num">{openCount}</dt>
            <dd className="od-stat-label">{t("stats.open", { count: openCount })}</dd>
          </div>
          <div className="od-stat od-stat-progress">
            <div className="od-stat-row">
              <dt className="od-stat-num">{doneCount}</dt>
              <dd className="od-stat-label">{t("stats.done", { total })}</dd>
            </div>
            <div className="od-bar" aria-hidden>
              <span
                style={{ "--p": total ? doneCount / total : 0 } as CSSProperties}
              />
            </div>
          </div>
          <div className="od-stat">
            {due ? (
              <>
                <dt className="od-stat-num">{shortDate(due.dueAt)}</dt>
                <dd className="od-stat-label">
                  {t("stats.nextDue")}
                  {dueRel ? ` · ${relText(dueRel)}` : ""}
                </dd>
              </>
            ) : (
              <>
                <dt className="od-stat-num" aria-hidden>
                  —
                </dt>
                <dd className="od-stat-label">{t("stats.noDue")}</dd>
              </>
            )}
          </div>
          <div className="od-stat">
            <dt className="od-stat-num">{history.length}</dt>
            <dd className="od-stat-label">
              {t("stats.talks", { count: history.length })}
              {minutes > 0 ? ` · ${t("stats.talksMinutes", { minutes })}` : ""}
            </dd>
          </div>
        </dl>
      </section>

      {/* ---- Self practice, always one click away ---- */}
      <div className="od-row">
        <section
          className="od-practice oc-rise"
          style={{ "--i": 2 } as CSSProperties}
          aria-labelledby="od-practice-title"
        >
          <div className="od-practice-text">
            <span className="eyebrow">{t("practice.eyebrow")}</span>
            <h2 id="od-practice-title" className="od-practice-title">
              {t("practice.title")}
            </h2>
            <p className="od-practice-body">{t("practice.body")}</p>
          </div>
          <ol className="od-steps">
            <li>
              <span className="od-step-num">1</span>
              {t("practice.step1")}
            </li>
            <li>
              <span className="od-step-num">2</span>
              {t("practice.step2")}
            </li>
            <li>
              <CheckBadge size={26} />
              {t("practice.step3")}
            </li>
          </ol>
          <div className="od-practice-actions">
            <Link href="/student/self/new" className="btn btn-primary btn-lg">
              <FilePlusIcon size={20} aria-hidden />
              {t("practice.cta")}
            </Link>
            <span className="od-private">{t("practice.private")}</span>
          </div>
        </section>

        <section
          className="od-recent oc-rise"
          style={{ "--i": 3 } as CSSProperties}
          aria-labelledby="od-recent-title"
        >
          <div className="od-recent-head">
            <h2 id="od-recent-title" className="od-recent-title">
              {t("recent.title")}
            </h2>
            <Link href="/student/history" className="od-more">
              {t("recent.all")}
              <span className="icon-flip" aria-hidden>
                <ArrowIcon size={15} />
              </span>
            </Link>
          </div>
          {recent.length === 0 ? (
            <p className="od-recent-empty">
              <HistoryIcon size={20} aria-hidden />
              {t("recent.empty")}
            </p>
          ) : (
            <ul className="od-recent-list">
              {recent.map((h) => {
                const when = shortDate(h.interviewedAt || h.uploadedAt);
                const mins = Math.max(1, Math.round((h.durationSeconds || 0) / 60));
                const href = h.interviewId
                  ? `/student/interviews/${h.interviewId}/complete`
                  : "/student/history";
                return (
                  <li key={`${h.assignmentId}-${h.interviewId ?? ""}`}>
                    <Link href={href} className="od-recent-item">
                      <CheckBadge size={22} />
                      <span className="od-recent-body">
                        <span className="od-recent-name">{h.title}</span>
                        <span className="od-recent-meta mono">
                          {[
                            when,
                            h.durationSeconds > 0 ? t("recent.minutes", { minutes: mins }) : null,
                            personalIds.has(h.assignmentId) ? t("recent.selfTag") : h.courseName,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      {/* ---- The lecturer queue ---- */}
      <QueueGrid items={queue} />
    </div>
  );
}
