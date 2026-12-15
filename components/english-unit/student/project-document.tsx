"use client";

/**
 * The project's document: putting it in, having it read (the analysis),
 * what was found in it, and her corrections of what was found.
 *
 * A document is asked for only where something can read it. The analysis
 * runs in an AI service, so it needs AI consent and a connected service
 * (`analysis_available`); without them the card says why in one line, and
 * her own words are enough. A file that nothing would read is not taken.
 * A document she put in before stays listed, with what was found in it,
 * until she replaces it or deletes the project.
 *
 * Every finding stands next to the passage of her document it rests on
 * (code checked that the passage is there, word for word), so she sees
 * where it came from. She corrects what is wrong in her own words; the
 * correction takes the finding's place for every model that reads the
 * project, and the screen shows it as hers, never as the document's.
 *
 * A file goes straight to private storage (`uploadFile`), never through
 * this app's server. Its type and size are checked here first, in words,
 * and again by the server, which trusts only the stored object.
 */
import { useEffect, useId, useRef, useState, type ChangeEvent } from "react";
import { useTranslations } from "next-intl";
import { useEu, type ActionMatch } from "@/lib/english-unit/client/provider";
import { euErrorCode, isTransient } from "@/lib/english-unit/client/errors";
import { documentName, documentType, fileRefusal, textLang, DOCUMENT_MAX_MB } from "@/lib/english-unit/client/project-file";
import { euRoutes } from "@/lib/english-unit/client/routes";
import { uploadFile } from "@/lib/english-unit/client/upload";
import type { ProjectCorrection, ProjectView } from "@/lib/english-unit/types";
// The project's limits are the engine's own rules (an import-free module).
import { PROJECT_DOCUMENT_MIMES, PROJECT_DOCUMENT_TYPES, PROJECT_RULES } from "@/supabase/functions/_shared/english-unit/project/rules.ts";
import { NoticeDialog } from "@/components/english-unit/legal/notice-dialog";
import { Button, ButtonLink, Card, Field, Notice, TextArea, focusInView } from "@/components/english-unit/ui/ui";
import { AskFirst, Told, focusAfterDialog } from "./settings-privacy";
import styles from "./student.module.css";

/** Views that show whether she has a project, or its name. */
export const PROJECT_VIEWS: ActionMatch = ["student.home", "student.practice_view"];

/** What the file picker offers: the three types, by extension and by type. */
const ACCEPT = [...Object.values(PROJECT_DOCUMENT_TYPES).map((extension) => `.${extension}`), ...PROJECT_DOCUMENT_MIMES].join(",");

type Said = { text: string; done: boolean } | null;
type Problem = { text: string; retry?: () => void } | null;
/** Why nothing can read a document for her now. */
type Unavailable = "notice_not_read" | "no_ai_consent" | "analysis_not_configured";

function unavailable(view: ProjectView): Unavailable | null {
  const blocker = view.analysis_blocker;
  return blocker === "notice_not_read" || blocker === "no_ai_consent" || blocker === "analysis_not_configured" ? blocker : null;
}

/** A name or a passage inside a sentence of the page: its own direction, and its language when that is plain. */
function Quoted({ text }: { text: string }) {
  return (
    <bdi dir="auto" lang={textLang(text)}>
      {text}
    </bdi>
  );
}

/* ------------------------------ a correction ------------------------------ */

function CorrectionForm({
  inputId,
  label,
  value,
  error,
  problem,
  saving,
  onChange,
  onSave,
  onCancel,
}: {
  inputId: string;
  label: string;
  value: string;
  error: string | null;
  problem: string | null;
  saving: boolean;
  onChange(value: string): void;
  onSave(): void;
  onCancel(): void;
}) {
  const t = useTranslations("eu.project.facts");
  const ref = useRef<HTMLTextAreaElement>(null);
  // The form opens where she asked for it, ready to write in.
  useEffect(() => focusInView(ref.current), []);
  return (
    <form
      className={styles.fixForm}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        onSave();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !saving) {
          event.preventDefault();
          onCancel();
        }
      }}
    >
      <Field label={label} error={error} htmlFor={inputId}>
        <TextArea
          ref={ref}
          id={inputId}
          rows={3}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          maxLength={PROJECT_RULES.correctionMaxChars}
          dir="auto"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${inputId}-error` : undefined}
        />
      </Field>
      {problem ? (
        <Notice tone="error" live>
          {problem}
        </Notice>
      ) : null}
      <div className={styles.actions}>
        <Button type="submit" pending={saving}>
          {t("save")}
        </Button>
        <Button tone="quiet" onClick={onCancel} disabled={saving}>
          {t("cancel")}
        </Button>
      </div>
    </form>
  );
}

function Yours({ label, text }: { label: string; text: string }) {
  return (
    <div className={styles.yours}>
      <p className={styles.yoursLabel}>{label}</p>
      <p className={styles.yoursText} dir="auto" lang={textLang(text)}>
        {text}
      </p>
    </div>
  );
}

/* ------------------------------ what was found ------------------------------ */

/**
 * The findings of the last reading, each with its passage and her
 * correction, and her other corrections (of the project in general, or of
 * a finding of a document she has since replaced: models still read them,
 * as her words). Shown only when there is something of either.
 */
function Findings({ view, onView, onRefresh }: { view: ProjectView; onView(view: ProjectView): void; onRefresh(): void }) {
  const t = useTranslations("eu.project.facts");
  const { call, cache } = useEu();
  const id = useId();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [told, setTold] = useState<Said>(null);

  const project = view.project;
  if (!project) return null;
  const facts = project.analysis_status === "ready" ? project.facts : [];
  const known = new Set(facts.map((fact) => fact.id));
  const ofFact = new Map(project.corrections.flatMap((entry) => (entry.fact_id !== null && known.has(entry.fact_id) ? [[entry.fact_id, entry] as const] : [])));
  const others = project.corrections.filter((entry) => entry.fact_id === null || !known.has(entry.fact_id));
  if (facts.length === 0 && others.length === 0) return null;

  const GENERAL = "general";
  const buttonId = (key: string) => `${id}-fix-${key}`;
  const inputId = `${id}-fix-input`;

  function open(key: string, initial: string) {
    setEditing(key);
    setDraft(initial);
    setError(null);
    setProblem(null);
    setTold(null);
  }

  function close(key: string) {
    setEditing(null);
    setError(null);
    setProblem(null);
    // Back to the button that opened the form, after the form is gone.
    requestAnimationFrame(() => focusInView(document.getElementById(buttonId(key))));
  }

  async function save(key: string, field: ProjectCorrection["field"], factId: string | null) {
    if (saving) return;
    const text = draft.trim();
    if (text.length < PROJECT_RULES.correctionMinChars) {
      setError(t("short"));
      focusInView(document.getElementById(inputId));
      return;
    }
    setSaving(true);
    setError(null);
    setProblem(null);
    try {
      const out = await call("student.project_correct", { fact_id: factId, field, correction: text });
      onView(out);
      cache.invalidate(PROJECT_VIEWS);
      setTold({ text: t("saved"), done: true });
      close(key);
    } catch (failure) {
      const code = euErrorCode(failure);
      if (code === "fact_not_found") {
        // The finding is gone with the document it came from: the list is shown as it is now.
        onRefresh();
        setEditing(null);
        setTold({ text: t("problem.fact_not_found"), done: false });
        focusAfterDialog(titleRef);
      } else if (code === "project_changed" || code === "no_project") {
        onRefresh();
        setProblem(t("problem.changed"));
      } else if (code === "too_many_corrections") {
        setProblem(t("problem.too_many_corrections", { max: PROJECT_RULES.maxCorrections }));
      } else {
        setProblem(t("problem.failed"));
      }
    } finally {
      setSaving(false);
    }
  }

  function form(key: string, label: string, field: ProjectCorrection["field"], factId: string | null) {
    return (
      <CorrectionForm
        inputId={inputId}
        label={label}
        value={draft}
        error={error}
        problem={problem}
        saving={saving}
        onChange={(value) => {
          setDraft(value);
          setError(null);
        }}
        onSave={() => void save(key, field, factId)}
        onCancel={() => close(key)}
      />
    );
  }

  const othersList =
    others.length > 0 ? (
      <ul className={styles.findings}>
        {others.map((entry) => (
          <li key={`${entry.at}-${entry.fact_id ?? GENERAL}`}>
            <Yours label={t(`fields.${entry.field}`)} text={entry.correction} />
          </li>
        ))}
      </ul>
    ) : null;

  return (
    <div className={styles.block}>
      {/* With no findings (a document not read yet, or one that kept nothing), the block holds her corrections only, and says so. */}
      <h3 className={styles.blockTitle} ref={titleRef} tabIndex={-1}>
        {facts.length > 0 ? t("title") : t("mine")}
      </h3>
      {facts.length > 0 ? (
        <>
          <p className={styles.hint}>{t("hint")}</p>
          <ol className={styles.findings}>
            {facts.map((fact) => {
              const mine = ofFact.get(fact.id);
              const statementId = `${id}-statement-${fact.id}`;
              return (
                <li key={fact.id} className={styles.finding}>
                  <p className={styles.findingField}>{t(`fields.${fact.field}`)}</p>
                  <p className={styles.findingText} id={statementId} dir="auto" lang={textLang(fact.statement)}>
                    {fact.statement}
                  </p>
                  <figure className={styles.passage}>
                    <figcaption className={styles.passageLabel}>{t("from")}</figcaption>
                    <blockquote className={styles.passageText} dir="auto" lang={textLang(fact.quote)}>
                      {fact.quote}
                    </blockquote>
                  </figure>
                  {mine ? <Yours label={t("yours")} text={mine.correction} /> : null}
                  {editing === fact.id ? (
                    form(fact.id, t("label"), fact.field, fact.id)
                  ) : (
                    <div>
                      <Button tone="text" id={buttonId(fact.id)} aria-describedby={statementId} onClick={() => open(fact.id, mine?.correction ?? "")}>
                        {mine ? t("change") : t("correct")}
                      </Button>
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        </>
      ) : null}
      {othersList && facts.length > 0 ? (
        <div className={styles.group}>
          <h4 className={styles.subTitle}>{t("other")}</h4>
          {othersList}
        </div>
      ) : (
        othersList
      )}
      {editing === GENERAL ? (
        form(GENERAL, t("addLabel"), GENERAL, null)
      ) : (
        <div>
          <Button tone="quiet" id={buttonId(GENERAL)} onClick={() => open(GENERAL, "")}>
            {t("add")}
          </Button>
        </div>
      )}
      <Told text={told?.text ?? null} done={told?.done} />
    </div>
  );
}

/* ------------------------------ the document ------------------------------ */

export function DocumentCard({ view, onView, onRefresh }: { view: ProjectView; onView(view: ProjectView): void; onRefresh(): void }) {
  const t = useTranslations("eu.project.document");
  const { call, cache } = useEu();
  const id = useId();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [working, setWorking] = useState<"upload" | "read" | null>(null);
  const [problem, setProblem] = useState<Problem>(null);
  const [told, setTold] = useState<Said>(null);
  const [replacing, setReplacing] = useState<File | null>(null);
  // The notice is asked for before a document; `then` is what she was doing when it was.
  const [notice, setNotice] = useState<{ then: (() => void) | null } | null>(null);

  const project = view.project;
  const name = project?.document_name ?? null;
  const status = project?.analysis_status ?? "none";
  const blocker = view.analysis_blocker;
  const why = unavailable(view);
  const canRead = name !== null && blocker === null && !(status === "failed" && view.analysis_problem === "unreadable");

  function refused(reason: "type" | "empty" | "too_large"): string {
    return reason === "too_large" ? t("problem.too_large", { mb: DOCUMENT_MAX_MB }) : t(`problem.${reason}`);
  }

  function changed() {
    // The project changed under this page: it shows what the server has now, and says so.
    onRefresh();
    setProblem({ text: t("problem.changed") });
  }

  /**
   * Puts a file in: a place to upload it, the upload, the commit. A commit
   * that did not get through is sent again as it was (`stored`): the file
   * is in storage already, and the same commit twice changes nothing.
   */
  async function send(file: File, stored: { path: string; name: string } | null = null): Promise<void> {
    if (working) return;
    setProblem(null);
    setTold(null);
    const type = documentType(file);
    const refusal = fileRefusal(file);
    if (!type || refusal) {
      setProblem({ text: refused(refusal ?? "type") });
      return;
    }
    setWorking("upload");
    setTold({ text: t("uploading"), done: false });
    let uploaded = stored;
    try {
      if (!uploaded) {
        const fileName = documentName(file, type);
        const started = await call("student.project_document_start", { name: fileName, mime: type, bytes: file.size });
        const sent = await uploadFile(started.upload, file);
        if (!sent.ok) {
          setTold(null);
          const network = sent.detail === "network" || /^http_(5\d\d|408|429)$/.test(sent.detail);
          setProblem({ text: network ? t("problem.network") : t("problem.refused"), retry: () => void send(file) });
          return;
        }
        uploaded = { path: started.upload.path, name: fileName };
      }
      const out = await call("student.project_document_commit", uploaded);
      onView(out);
      cache.invalidate(PROJECT_VIEWS);
      setTold({ text: t("uploaded"), done: true });
    } catch (failure) {
      setTold(null);
      const code = euErrorCode(failure);
      if (code === "notice_not_read") setNotice({ then: () => void send(file) });
      else if (code === "project_changed" || code === "no_project") changed();
      else if (code === "document_empty") setProblem({ text: refused("empty") });
      else if (code === "document_too_large") setProblem({ text: refused("too_large") });
      else if (code === "document_not_uploaded" || code === "path_not_expected") setProblem({ text: t("problem.refused"), retry: () => void send(file) });
      else if (isTransient(failure)) setProblem({ text: t("problem.network"), retry: () => void send(file, uploaded) });
      else setProblem({ text: t("problem.failed") });
    } finally {
      setWorking(null);
    }
  }

  function chosen(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null;
    // The same file can be chosen again after a failure.
    event.target.value = "";
    if (!file) return;
    const refusal = fileRefusal(file);
    if (refusal) {
      setTold(null);
      setProblem({ text: refused(refusal) });
      return;
    }
    // A document that was read takes what was found in it along when it goes: she is asked first.
    if (name !== null && (status === "ready" || status === "flagged")) {
      setReplacing(file);
      return;
    }
    void send(file);
  }

  async function read() {
    if (working) return;
    setProblem(null);
    setWorking("read");
    setTold({ text: t("analyzing"), done: false });
    try {
      const out = await call("student.project_analyze", {});
      onView(out);
      cache.invalidate(PROJECT_VIEWS);
      const found = out.project?.facts.length ?? 0;
      const outcome = out.project?.analysis_status;
      // A reading that kept nothing says why where the state is shown (a live line); one that found something says how much.
      if (outcome === "ready") setTold({ text: found > 0 ? t("read", { count: found }) : t("readNone"), done: true });
      else setTold(outcome === "flagged" || outcome === "failed" ? null : { text: t("readDone"), done: true });
      // The button that started it is gone; focus stays in the card.
      focusAfterDialog(titleRef);
    } catch (failure) {
      setTold(null);
      const code = euErrorCode(failure);
      if (code === "analysis_running") onRefresh();
      else if (code === "already_analyzed" || code === "no_document" || code === "project_changed" || code === "notice_not_read" || code === "no_ai_consent" || code === "analysis_not_configured") changed();
      else setProblem({ text: t("problem.failed"), retry: () => void read() });
    } finally {
      setWorking(null);
    }
  }

  /** The document's state, in words. A live line: a reading she started says how it ended here. */
  function state(): string | null {
    if (!project || name === null) return null;
    if (!view.analysis_available) return null;
    if (blocker === "analysis_running") return t("running");
    if (status === "flagged") return t("flagged");
    if (status === "failed") return view.analysis_problem === "unreadable" ? t("unreadable") : t("error");
    if (status === "pending") return t("stale");
    if (status === "none") return t("notRead");
    return null;
  }
  const line = state();
  const warn = status === "flagged" || status === "failed";

  return (
    <Card as="section" className={styles.panel} aria-labelledby={`${id}-title`}>
      <h2 className={styles.panelTitle} id={`${id}-title`} ref={titleRef} tabIndex={-1}>
        {t("title")}
      </h2>

      {name !== null ? (
        <p className={styles.docName}>
          <span className={styles.strong}>{t("current")}</span> <Quoted text={name} />
        </p>
      ) : null}

      {why !== null ? (
        <div className={styles.group}>
          <p className={styles.body}>
            {name !== null ? `${t("idle")} ${t(`reason.${why}`)}` : `${t(`reason.${why}`)} ${t("enough")}`}
          </p>
          {why === "notice_not_read" ? (
            <div>
              <Button tone="quiet" onClick={() => setNotice({ then: null })}>
                {t("openNotice")}
              </Button>
            </div>
          ) : null}
          {why === "no_ai_consent" ? (
            <div>
              <ButtonLink href={euRoutes.settings()} tone="quiet">
                {t("toSettings")}
              </ButtonLink>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Always in the page, so that a change of state is read out when it happens. */}
      <div role="status" className={styles.docState}>
        {line ? (
          warn ? (
            <Notice tone="warn">{line}</Notice>
          ) : (
            <p className={styles.body}>{line}</p>
          )
        ) : null}
      </div>

      {view.analysis_available ? (
        <div className={styles.group}>
          <div className={styles.actions}>
            {canRead ? (
              <Button onClick={() => void read()} pending={working === "read"} disabled={working === "upload"}>
                {t("analyze")}
              </Button>
            ) : null}
            {blocker === "analysis_running" ? (
              <Button tone="quiet" onClick={onRefresh}>
                {t("check")}
              </Button>
            ) : null}
            <Button
              tone={name !== null ? "quiet" : "secondary"}
              onClick={() => fileRef.current?.click()}
              pending={working === "upload"}
              disabled={working === "read" || blocker === "analysis_running"}
              aria-describedby={`${id}-types`}
            >
              {name !== null ? t("replace") : t("choose")}
            </Button>
          </div>
          <p className={styles.hint} id={`${id}-types`}>
            {t("types", { mb: DOCUMENT_MAX_MB })}
            {status === "ready" || status === "flagged" ? ` ${t("again")}` : ""}
          </p>
          <input ref={fileRef} type="file" accept={ACCEPT} hidden tabIndex={-1} onChange={chosen} />
        </div>
      ) : null}

      {problem ? (
        <Notice
          tone="error"
          live
          action={
            problem.retry ? (
              <Button tone="quiet" onClick={problem.retry}>
                {t("retry")}
              </Button>
            ) : undefined
          }
        >
          {problem.text}
        </Notice>
      ) : null}
      <Told text={told?.text ?? null} done={told?.done} />

      {/* A new document starts the block again: no form left open, no line about the one before. */}
      <Findings key={name ?? ""} view={view} onView={onView} onRefresh={onRefresh} />

      <AskFirst
        open={replacing !== null}
        title={t("replaceTitle")}
        confirm={t("replaceConfirm")}
        pending={false}
        error={null}
        onConfirm={() => {
          const file = replacing;
          setReplacing(null);
          if (file) void send(file);
        }}
        onClose={() => setReplacing(null)}
      >
        <p>{t("replaceBody")}</p>
        {replacing ? (
          <p>
            <span className={styles.strong}>{t("replaceFile")}</span> <Quoted text={replacing.name} />
          </p>
        ) : null}
      </AskFirst>

      <NoticeDialog
        open={notice !== null}
        onClose={() => setNotice(null)}
        onAcknowledged={() => {
          const then = notice?.then ?? null;
          setNotice(null);
          // The notice's own change brings this view up to date (`student.project_view` is among the views it refreshes).
          setTold({ text: t("noticeRead"), done: true });
          focusAfterDialog(titleRef);
          then?.();
        }}
      />
    </Card>
  );
}
