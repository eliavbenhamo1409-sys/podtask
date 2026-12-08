"use client";

/**
 * Her project, for Part B (specification §11): what she writes about it in
 * her own words, its document where one can be read, what was found in that
 * document, and her corrections of it (`project-document.tsx`).
 *
 * It is optional: Part B is practised with it or without it. Her words and
 * the document's findings are kept apart on the screen, as they are in the
 * engine (`project/facts.ts`). Nothing here is made up by the screen: it
 * shows the server's view, and says what a change did once the server has
 * answered.
 *
 * Her words are saved as a whole (`student.project_save` replaces the name
 * and every detail). So the form keeps only what she changed, and sends,
 * for every field she did not touch, what the server has now: a name that a
 * reading of her document filled in meanwhile is never saved over with the
 * blank the form started with.
 */
import { useId, useRef, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/lib/i18n/navigation";
import { useEuAction, useEuQuery, type EuPrefetched } from "@/lib/english-unit/client/provider";
import { euRoutes } from "@/lib/english-unit/client/routes";
import type { ProjectDetails, ProjectView } from "@/lib/english-unit/types";
// The project's fields and limits are the engine's own rules (an import-free module).
import { PROJECT_DETAIL_FIELDS, PROJECT_RULES } from "@/supabase/functions/_shared/english-unit/project/rules.ts";
import { BackIcon } from "@/components/podtask/icons";
import { ProblemState } from "@/components/english-unit/shell/states";
import { Button, ButtonLink, Card, DoneMark, Field, Notice, TextArea, TextInput, flipInRtl } from "@/components/english-unit/ui/ui";
import { DocumentCard, PROJECT_VIEWS } from "./project-document";
import { AskFirst, Told, focusAfterDialog } from "./settings-privacy";
import { ProjectSkeleton } from "./skeletons";
import styles from "./student.module.css";

type Key = "title" | (typeof PROJECT_DETAIL_FIELDS)[number];
const KEYS: readonly Key[] = ["title", ...PROJECT_DETAIL_FIELDS];

/** What the server has for each field of the form. */
function stored(project: ProjectView["project"]): Record<Key, string> {
  const out = { title: project?.title ?? "" } as Record<Key, string>;
  for (const field of PROJECT_DETAIL_FIELDS) out[field] = project?.details[field] ?? "";
  return out;
}

/** The view once the project is gone, until the server's own answer comes: no project, so no document to read. */
function withoutProject(view: ProjectView): ProjectView {
  const blocker = view.analysis_blocker === "notice_not_read" || view.analysis_blocker === "no_ai_consent" || view.analysis_blocker === "analysis_not_configured" ? view.analysis_blocker : "no_document";
  return { ...view, project: null, analysis_blocker: blocker, analysis_problem: null, ready_for_practice: false };
}

/* ------------------------------ ready to practise ------------------------------ */

function Ready({ ready }: { ready: boolean }) {
  const t = useTranslations("eu.project.ready");
  return (
    <div className={styles.readyRow}>
      <p className={styles.stateLine}>
        {ready ? <DoneMark small /> : null}
        <span>{ready ? t("yes") : t("no")}</span>
      </p>
      <ButtonLink href={euRoutes.practice("B")} tone={ready ? "secondary" : "quiet"}>
        {t("practise")}
      </ButtonLink>
    </div>
  );
}

/* ------------------------------ in her words ------------------------------ */

function WordsCard({ view, onView }: { view: ProjectView; onView(view: ProjectView): void }) {
  const t = useTranslations("eu.project.words");
  const id = useId();
  const server = stored(view.project);
  // Only what she changed. Every other field shows, and saves, what the server has now.
  const [edits, setEdits] = useState<Partial<Record<Key, string>>>({});
  const [told, setTold] = useState<{ text: string; done: boolean } | null>(null);
  const save = useEuAction("student.project_save", { invalidates: PROJECT_VIEWS });
  const value = (key: Key) => edits[key] ?? server[key];
  const unsaved = KEYS.some((key) => edits[key] !== undefined && edits[key] !== server[key]);

  function edit(key: Key, text: string) {
    setEdits((current) => ({ ...current, [key]: text }));
    setTold(null);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (save.pending) return;
    setTold(null);
    const title = value("title").trim();
    const details: ProjectDetails = {};
    for (const field of PROJECT_DETAIL_FIELDS) {
      const text = value(field).trim();
      if (text !== "") details[field] = text;
    }
    // Nothing written, and nothing kept before: the server would keep nothing, and she is told so.
    if (!view.project && title === "" && Object.keys(details).length === 0) {
      setTold({ text: t("nothing"), done: false });
      return;
    }
    const out = await save.run({ title, details });
    if (!out) return;
    onView(out);
    setEdits({});
    setTold({ text: t("saved"), done: true });
  }

  return (
    <Card as="section" className={styles.panel} aria-labelledby={`${id}-title`}>
      <div className={styles.group}>
        <h2 className={styles.panelTitle} id={`${id}-title`}>
          {t("title")}
        </h2>
        <p className={styles.hint}>{t("hint")}</p>
      </div>
      <form className={styles.settingsForm} onSubmit={submit} noValidate>
        <div className={styles.detailFields}>
          <div className={styles.detailWide}>
            <Field label={t("name")} htmlFor={`${id}-name`}>
              <TextInput id={`${id}-name`} value={value("title")} onChange={(event) => edit("title", event.target.value)} maxLength={PROJECT_RULES.titleMaxChars} dir="auto" autoComplete="off" />
            </Field>
          </div>
          {PROJECT_DETAIL_FIELDS.map((field) => (
            <Field key={field} label={t(`fields.${field}`)} htmlFor={`${id}-${field}`}>
              <TextArea
                id={`${id}-${field}`}
                className={styles.detailInput}
                rows={2}
                value={value(field)}
                onChange={(event) => edit(field, event.target.value)}
                maxLength={PROJECT_RULES.detailMaxChars}
                dir="auto"
              />
            </Field>
          ))}
        </div>
        {save.error ? (
          <Notice tone="error" live>
            {t("failed")}
          </Notice>
        ) : null}
        <div className={styles.actions}>
          <Button type="submit" pending={save.pending}>
            {t("save")}
          </Button>
          {unsaved && !save.pending ? <span className={styles.hint}>{t("unsaved")}</span> : null}
          <Told text={told?.text ?? null} done={told?.done} />
        </div>
      </form>
    </Card>
  );
}

/* ------------------------------ who sees it, and deleting it ------------------------------ */

function PrivacyCard({ view, onView, onDeleted }: { view: ProjectView; onView(view: ProjectView): void; onDeleted(): void }) {
  const t = useTranslations("eu.project.privacy");
  const id = useId();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const [asking, setAsking] = useState(false);
  const [told, setTold] = useState<string | null>(null);
  const remove = useEuAction("student.project_delete", { invalidates: ["student.project_view", "student.home", "student.practice_view"] });

  async function confirmDelete() {
    const out = await remove.run({});
    if (!out) return;
    setAsking(false);
    // What she deleted is never shown again, not even until the server's new view arrives.
    onView(withoutProject(view));
    onDeleted();
    setTold(t("deleted"));
    focusAfterDialog(titleRef);
  }

  return (
    <Card as="section" className={styles.panel} aria-labelledby={`${id}-title`}>
      <h2 className={styles.panelTitle} id={`${id}-title`} ref={titleRef} tabIndex={-1}>
        {t("title")}
      </h2>
      <ul className={styles.facts}>
        <li>{t("who")}</li>
        <li>{t("ai")}</li>
      </ul>
      <div className={styles.actions}>
        {view.project ? (
          <Button
            tone="quiet"
            onClick={() => {
              remove.reset();
              setTold(null);
              setAsking(true);
            }}
          >
            {t("delete")}
          </Button>
        ) : null}
        <Told text={told} />
      </div>
      <AskFirst
        open={asking && view.project !== null}
        title={t("deleteTitle")}
        confirm={t("deleteConfirm")}
        tone="danger"
        pending={remove.pending}
        error={remove.error ? t("failed") : null}
        onConfirm={() => void confirmDelete()}
        onClose={() => setAsking(false)}
      >
        <p>{t("deleteBody")}</p>
      </AskFirst>
    </Card>
  );
}

/* ------------------------------ the page ------------------------------ */

function Project({ view, onView, onRefresh }: { view: ProjectView; onView(view: ProjectView): void; onRefresh(): void }) {
  const t = useTranslations("eu.project");
  // A deleted project starts the form again, empty.
  const [generation, setGeneration] = useState(0);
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
      <Ready ready={view.ready_for_practice} />
      <div className={styles.projectGrid}>
        <WordsCard key={generation} view={view} onView={onView} />
        <div className={styles.settingsCol}>
          <DocumentCard view={view} onView={onView} onRefresh={onRefresh} />
          <PrivacyCard view={view} onView={onView} onDeleted={() => setGeneration((current) => current + 1)} />
        </div>
      </div>
    </div>
  );
}

export function ProjectScreen({ initial }: { initial: Promise<EuPrefetched<"student.project_view">> }) {
  const project = useEuQuery("student.project_view", {}, { initial });
  if (project.error) return <ProblemState error={project.error} onRetry={() => void project.refresh()} retrying={project.fetching} />;
  if (!project.data) return <ProjectSkeleton />;
  return <Project view={project.data} onView={project.set} onRefresh={() => void project.refresh()} />;
}
