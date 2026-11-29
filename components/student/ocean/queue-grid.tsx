"use client";

import { useState, type CSSProperties } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/lib/i18n/navigation";
import { CheckBadge } from "@/components/podtask/check-badge";
import { badgeOf } from "@/lib/student/ocean-home";
import type { StudentAssignment } from "@/lib/student/types";

export interface QueueItem {
  id: string;
  title: string;
  course: string;
  status: StudentAssignment["status"];
  /** Server-resolved next screen for this assignment. */
  href: string;
  date: string | null;
  rel: string | null;
  isNext: boolean;
}

type Filter = "all" | "pending" | "done";

/** The action always names where the (server-resolved) href goes. */
function actionKey(item: QueueItem): string {
  if (item.status === "failed") return "details";
  if (item.href.endsWith("/upload")) return "upload";
  if (item.href.endsWith("/processing")) return "processing";
  if (item.href.endsWith("/mic-test")) return "micTest";
  if (item.href.endsWith("/lobby")) return "lobby";
  if (item.href.endsWith("/complete")) return "feedback";
  if (item.href.startsWith("/student/interviews/")) return "resume";
  return "details";
}

/**
 * The lecturer queue as cards (DESIGN.md §9): serif date, one status badge,
 * title, course, a calm date line and one action pinned to the bottom.
 */
export function QueueGrid({ items }: { items: QueueItem[] }) {
  const t = useTranslations("ocean.home.queue");
  const tAction = useTranslations("forestHome.action");
  const [filter, setFilter] = useState<Filter>("all");

  const isDone = (i: QueueItem) => i.status === "completed";
  const counts: Record<Filter, number> = {
    all: items.length,
    pending: items.filter((i) => !isDone(i)).length,
    done: items.filter(isDone).length,
  };
  const visible = items.filter((i) =>
    filter === "all" ? true : filter === "done" ? isDone(i) : !isDone(i),
  );

  return (
    <section className="od-queue" aria-labelledby="od-queue-title">
      <div className="od-queue-head">
        <h2 id="od-queue-title" className="od-section-title">
          {t("title")}
          <span className="od-section-sep" aria-hidden>
            ·
          </span>
          <span className="od-section-sub">{t("titleSuffix")}</span>
        </h2>
        {items.length > 0 ? (
          <div className="od-tabs" role="group" aria-label={t("tabsLabel")}>
            {(["all", "pending", "done"] as const).map((f) => (
              <button
                key={f}
                type="button"
                className="od-tab"
                aria-pressed={filter === f}
                onClick={() => setFilter(f)}
              >
                {t(f)}
                <span className="od-tab-count">{counts[f]}</span>
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {items.length === 0 ? (
        <div className="od-empty">
          <p>{t("emptyAll")}</p>
        </div>
      ) : visible.length === 0 ? (
        <div className="od-empty">
          <p>{t("empty")}</p>
        </div>
      ) : (
        <ul key={filter} className="od-cards">
          {visible.map((item, i) => {
            const badge = badgeOf(
              { status: item.status } as StudentAssignment,
              item.isNext,
            );
            const done = badge === "done";
            const variant = item.isNext ? "primary" : done ? "quiet" : "secondary";
            return (
              <li
                key={item.id}
                className="od-card oc-rise"
                data-next={item.isNext ? "true" : undefined}
                style={{ "--i": Math.min(i, 8) } as CSSProperties}
              >
                <div className="od-card-top">
                  <span className="od-card-date serif-num">{item.date ?? "—"}</span>
                  {done ? (
                    <span className="od-badge-done">
                      <CheckBadge size={18} />
                      {t("badge.done")}
                    </span>
                  ) : (
                    <span className="od-badge" data-kind={badge}>
                      {t(`badge.${badge}`)}
                    </span>
                  )}
                </div>
                {/* One link per card: the title stretches over the whole card
                    (::after), the action below is its visual button. */}
                <Link
                  href={item.href}
                  className="od-card-title"
                  aria-label={`${item.title}: ${tAction(actionKey(item))}`}
                >
                  {item.title}
                </Link>
                {item.course ? <div className="od-card-course">{item.course}</div> : null}
                <div className="od-card-meta mono">{item.rel ?? (item.date ? "" : t("noDate"))}</div>
                <span className={`btn od-card-action btn-${variant}`} aria-hidden>
                  {tAction(actionKey(item))}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
