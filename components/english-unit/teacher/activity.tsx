"use client";

/**
 * Practices and simulations (spec §20): her students' latest sessions,
 * newest first, of one class or all, of one kind or both. A session is
 * listed once an answer in it was submitted (the rule of the student's own
 * history). The server filters and then caps the list, so the filters are
 * addresses the server reads: a filtered list is never a part of a capped
 * one. Each row opens the session; the student's name opens her page.
 */
import { useEffect, useId, useRef, type MouseEvent } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/lib/i18n/navigation";
import { useEuQuery, type EuPrefetched } from "@/lib/english-unit/client/provider";
import { euRoutes, type ActivityKind } from "@/lib/english-unit/client/routes";
import type { TeacherActivityView } from "@/lib/english-unit/types";
import { ProblemState, StateScreen } from "@/components/english-unit/shell/states";
import { ButtonLink, Card, Eyebrow, focusInView } from "@/components/english-unit/ui/ui";
import { useClassWords, useMoment } from "./parts";
import { ResultCell } from "./session-parts";
import { useSessionWords } from "./session-words";
import { TeacherActivitySkeleton } from "./skeletons";
import styles from "./teacher.module.css";

type Filter = { class_id?: string; kind?: ActivityKind };

export function TeacherActivityScreen({ filter, initial }: { filter: Filter; initial: Promise<EuPrefetched<"teacher.activity_view">> }) {
  const t = useTranslations("euTeacher.activity");
  const view = useEuQuery("teacher.activity_view", filter, { initial });
  if (view.error) {
    // A class that is not hers, or no longer exists: the unfiltered list is one step away.
    if (view.error.status === 404) {
      return (
        <StateScreen
          title={t("notFound.title")}
          body={t("notFound.body")}
          action={
            <ButtonLink tone="quiet" href={euRoutes.teacherActivity()}>
              {t("notFound.action")}
            </ButtonLink>
          }
        />
      );
    }
    return <ProblemState error={view.error} onRetry={() => void view.refresh()} retrying={view.fetching} />;
  }
  if (!view.data) return <TeacherActivitySkeleton />;
  return <Activity view={view.data} filter={filter} />;
}

function Activity({ view, filter }: { view: TeacherActivityView; filter: Filter }) {
  const t = useTranslations("euTeacher.activity");
  const words = useSessionWords();
  const names = useClassWords();
  const moment = useMoment();
  const filtered = filter.class_id !== undefined || filter.kind !== undefined;
  // What the list holds, read with the chosen filter: the focus lands on it after a choice.
  const summaryId = useId();

  return (
    <div className={styles.page}>
      <div className={styles.head}>
        <Eyebrow>{t("eyebrow")}</Eyebrow>
        <h1 className={styles.title}>{t("title")}</h1>
        <p className={styles.lead}>{t("lead")}</p>
      </div>

      <nav className={styles.filters} aria-label={t("filters")}>
        {view.classes.length > 1 || filter.class_id !== undefined ? (
          <FilterGroup
            name="class"
            label={t("byClass")}
            describedBy={summaryId}
            options={[
              { key: "all", label: t("allClasses"), href: euRoutes.teacherActivity({ kind: filter.kind }), current: filter.class_id === undefined },
              ...view.classes.map((klass) => ({
                key: klass.id,
                label: klass.name,
                href: euRoutes.teacherActivity({ classId: klass.id, kind: filter.kind }),
                current: filter.class_id === klass.id,
              })),
            ]}
          />
        ) : null}
        <FilterGroup
          name="kind"
          label={t("byKind")}
          describedBy={summaryId}
          options={[
            { key: "all", label: t("allKinds"), href: euRoutes.teacherActivity({ classId: filter.class_id }), current: filter.kind === undefined },
            ...(["practice", "simulation"] as const).map((kind) => ({
              key: kind,
              label: t(`kind.${kind}`),
              href: euRoutes.teacherActivity({ classId: filter.class_id, kind }),
              current: filter.kind === kind,
            })),
          ]}
        />
      </nav>

      <Card as="section" className={styles.panel} aria-labelledby="eu-activity-list">
        <h2 className={styles.panelTitle} id="eu-activity-list">
          {t("listTitle")}
        </h2>
        {view.sessions.length === 0 ? (
          <p className={styles.muted} id={summaryId}>
            {filtered ? t("emptyFiltered") : t("empty")}
          </p>
        ) : (
          <div className={styles.tableRegion} role="region" aria-labelledby="eu-activity-list" tabIndex={0}>
            <table className={styles.table}>
              <caption id={summaryId}>{t("caption", { count: view.sessions.length })}</caption>
              <thead>
                <tr>
                  <th scope="col">{t("student")}</th>
                  <th scope="col">{t("what")}</th>
                  <th scope="col">{t("when")}</th>
                  <th scope="col">{t("result")}</th>
                  <th scope="col">{t("action")}</th>
                </tr>
              </thead>
              <tbody>
                {view.sessions.map((row) => {
                  const name = names.name(row.student_name);
                  const what = words.what(row);
                  const status = words.status(row.status);
                  const when = moment(row.at);
                  return (
                    <tr key={row.session_id}>
                      <th scope="row">
                        <span className={styles.nameCell}>
                          <Link href={euRoutes.teacherStudent(row.student_id)} className={styles.inlineLink} dir="auto">
                            {name}
                          </Link>
                          <span className={styles.nameMeta} dir="auto">
                            {row.class_name ?? t("noClass")}
                          </span>
                        </span>
                      </th>
                      <td>
                        <span className={styles.cellList}>
                          <span>{what}</span>
                          {status ? <span className={styles.nameMeta}>{status}</span> : null}
                        </span>
                      </td>
                      <td className={styles.when}>{when}</td>
                      <td>
                        <ResultCell result={words.result(row)} />
                      </td>
                      <td>
                        <ButtonLink size="small" tone="secondary" href={euRoutes.teacherSession(row.session_id)} aria-label={t("openFor", { name, what, date: when })}>
                          {t("open")}
                        </ButtonLink>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

/**
 * The filter link a person just followed, until the list it opens is on
 * screen. Following it unmounts the page while the list loads, and the focus
 * would fall to the top of the document; the new list puts it back on the
 * link. Kept in the module, not in storage: a reload starts at the top, as
 * any new page does.
 */
let followed: { group: string; href: string } | null = null;

function noteFollowed(event: MouseEvent<HTMLAnchorElement>, group: string, href: string) {
  // A new tab or window leaves this page where it is.
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  followed = { group, href };
}

/** One filter: links, the current one marked. A link, so a filtered list has its own address and the back button undoes it. */
function FilterGroup({
  name,
  label,
  describedBy,
  options,
}: {
  name: string;
  label: string;
  /** What the list holds, read with the current option. */
  describedBy: string;
  options: ReadonlyArray<{ key: string; label: string; href: string; current: boolean }>;
}) {
  const id = useId();
  const currentLink = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    const pending = followed;
    if (!pending || pending.group !== name) return;
    followed = null;
    // Only on the list that link opened: a later visit starts at the top.
    if (currentLink.current?.getAttribute("href")?.endsWith(pending.href)) focusInView(currentLink.current);
  }, [name]);

  return (
    <div className={styles.filterGroup} role="group" aria-labelledby={id}>
      <span className={styles.filterLabel} id={id}>
        {label}
      </span>
      <ul className={styles.filterList}>
        {options.map((option) => (
          <li key={option.key}>
            <Link
              ref={option.current ? currentLink : undefined}
              href={option.href}
              className={styles.filterLink}
              aria-current={option.current ? "true" : undefined}
              aria-describedby={option.current ? describedBy : undefined}
              onClick={option.current ? undefined : (event) => noteFollowed(event, name, option.href)}
              dir="auto"
            >
              {option.label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
