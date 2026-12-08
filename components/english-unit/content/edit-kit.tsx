"use client";

/**
 * Editing content, section by section (VIDEO-LIBRARY.md, section 5).
 *
 * A section shows its content and, on the newest version of the row, an
 * "Edit" button. Editing replaces the section with a form seeded once from
 * the row as it was on screen; a refresh behind it never overwrites what the
 * person typed. Saving sends only the fields whose text changed, with the
 * `updated_at` the form opened on, so a save never lands on text she did not
 * see (`content_changed`): then the text stays, the row is read again, and the
 * next press saves over the copy now on screen.
 *
 * What a save does is said next to the button before it is pressed: a draft
 * is edited in place (and an approval it had is withdrawn), anything students
 * may have met becomes a new version, a draft, while the old one keeps serving.
 * A save that made a new version hands its id to the page, which follows it.
 *
 * One section is open at a time on a page (`EditingProvider`).
 */
import { createContext, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/lib/i18n/navigation";
import { useEuAction } from "@/lib/english-unit/client/provider";
import { euRoutes } from "@/lib/english-unit/client/routes";
import type { ContentVersionRef, PublicationStatus, ReviewStatus, SetFields, UnitLevel, VideoFields } from "@/lib/english-unit/types";
import { Button, cx, Field, Notice, TextArea, TextInput } from "@/components/english-unit/ui/ui";
import { CONTENT_VIEWS, ContentError } from "./content-parts";
import styles from "./content.module.css";

/* ------------------------------ values in a form ------------------------------ */

/** Seconds as a person reads them: m:ss (h:mm:ss past an hour), with the fraction a stored time has. Empty for none. */
export function formatClock(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined) return "";
  const whole = Math.floor(seconds);
  const fraction = Math.round((seconds - whole) * 1000) / 1000;
  const tail = fraction > 0 ? String(fraction).slice(1) : "";
  const h = Math.floor(whole / 3600);
  const m = Math.floor((whole % 3600) / 60);
  const s = String(whole % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}${tail}` : `${m}:${s}${tail}`;
}

/** A time typed as m:ss, h:mm:ss or plain seconds. Null for an empty field; "bad" for anything else. */
export function parseClock(text: string): number | null | "bad" {
  const value = text.trim();
  if (value === "") return null;
  if (/^\d+(?:\.\d+)?$/.test(value)) return Number(value);
  const parts = /^(?:(\d+):)?(\d+):([0-5]\d(?:\.\d+)?)$/.exec(value);
  if (!parts) return "bad";
  return Number(parts[1] ?? 0) * 3600 + Number(parts[2]) * 60 + Number(parts[3]);
}

/** One item per line, as a person writes a list. */
export const linesOf = (list: readonly string[]): string => list.join("\n");
export const listOf = (text: string): string[] =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

/** Whether a field's text is as it was when the form opened. A row's own key (`uid`) is the screen's, not the content's. */
export function same(a: unknown, b: unknown): boolean {
  const plain = (value: unknown) => JSON.stringify(value, (key, inner: unknown) => (key === "uid" ? undefined : inner));
  return plain(a) === plain(b);
}

let uids = 0;
/** A key for a row of a form that a person adds or removes: stable while the form is open. */
export function newUid(): string {
  uids += 1;
  return `u${uids}`;
}

/** A clip's name in the system, suggested from its title: small letters, digits and hyphens. */
export function slugOf(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/, "");
}

export const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** The problems a form found before anything was sent, by field. */
export type Problems = Record<string, string>;

/** What a section's form sends: the changed fields, or what keeps it from being sent. */
export type Changes<F> = { fields: F } | { problems: Problems };

/* ------------------------------ one section at a time, and what a page says ------------------------------ */

interface EditingValue {
  open: string | null;
  setOpen(section: string | null): void;
}

const EditingContext = createContext<EditingValue | null>(null);

export function EditingProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState<string | null>(null);
  const value = useMemo(() => ({ open, setOpen }), [open]);
  return <EditingContext.Provider value={value}>{children}</EditingContext.Provider>;
}

function useEditing(): EditingValue {
  const value = useContext(EditingContext);
  if (!value) throw new Error("useEditing must be used below EditingProvider");
  return value;
}

/**
 * What a save that moved the person to another row (a new version, a new
 * clip) wants said on arrival. Kept outside React, so it survives the page
 * change; the row's page reads it when it mounts and forgets it.
 */
let flash: { id: string; text: string } | null = null;

export function putFlash(id: string, text: string): void {
  flash = { id, text };
}

/** The message left for this row, if any. Read in a state initialiser; `forgetFlash` clears it after the page mounted. */
export function peekFlash(id: string): string | null {
  return flash && flash.id === id ? flash.text : null;
}

export function forgetFlash(id: string): void {
  if (flash && flash.id === id) flash = null;
}

/** The message a save left for this row, said once when its page or panel appears. */
export function useArrival(id: string): string | null {
  const [text] = useState(() => peekFlash(id));
  useEffect(() => forgetFlash(id), [id]);
  return text;
}

/* ------------------------------ versions ------------------------------ */

export interface EditableRow {
  id: string;
  updated_at: string;
  review_status: ReviewStatus;
  publication_status: PublicationStatus;
  content_version: number;
}

/** A newer version of this row exists: changes are made there. Null when this is the newest. */
export function NewerVersion({ kind, row, versions }: { kind: "video" | "set"; row: EditableRow; versions: readonly ContentVersionRef[] }) {
  const t = useTranslations("euContent.edit.newer");
  const status = useTranslations("euContent.status");
  const newest = versions[0];
  if (!newest || newest.id === row.id) return null;
  const href = kind === "video" ? euRoutes.contentVideo(newest.id) : euRoutes.contentSet(newest.id);
  return (
    <Notice tone="info" title={t("title", { n: newest.content_version })}>
      <p>
        {t(kind === "video" ? "bodyClip" : "bodySet", { status: status(`publication.${newest.publication_status}`) })}{" "}
        <Link href={href} className={styles.link}>
          {t("open", { n: newest.content_version })}
        </Link>
      </p>
    </Notice>
  );
}

/* ------------------------------ a section ------------------------------ */

type Saved = { kind: "video"; fields: VideoFields } | { kind: "set"; fields: SetFields };

export interface SectionProps<F> {
  /** Unique on the page: one section is open at a time. */
  section: string;
  title: ReactNode;
  /** The heading's level where the section sits. */
  level?: 2 | 3 | 4;
  kind: "video" | "set";
  row: EditableRow;
  /** The newest version of the row's key: a new version is numbered after it. */
  newest: number;
  /** False on an older version, and while nothing may be changed. */
  editable: boolean;
  fetching: boolean;
  refresh(): Promise<void>;
  /** The form as the row is now. Called once, when the form opens. */
  seed(): F;
  /** The fields to send: those whose text changed from `seed`, in the server's form. */
  changes(form: F, seed: F): Changes<Saved["fields"]>;
  /** The save made another row (a new version): the page follows it. */
  onNewVersion(id: string): void;
  /** The section's content, as read. */
  children: ReactNode;
  form(state: F, update: (next: F) => void, problems: Problems): ReactNode;
  className?: string;
}

/** A save's effect, said before it is made. */
function useSaveHint(kind: "video" | "set", row: EditableRow, newest: number): string {
  const t = useTranslations("euContent.edit.hint");
  if (row.publication_status === "draft") return row.review_status === "approved" ? t("withdraws") : t("inPlace");
  if (row.publication_status === "published") return t(kind === "video" ? "newVersionClip" : "newVersionSet", { next: newest + 1, current: row.content_version });
  return t("newVersionOut", { next: newest + 1 });
}

export function EditSection<F>({ section, title, level = 3, kind, row, newest, editable, fetching, refresh, seed, changes, onNewVersion, children, form, className }: SectionProps<F>) {
  const t = useTranslations("euContent.edit");
  const { open, setOpen } = useEditing();
  const headingId = useId();
  const editing = open === section;
  const another = open !== null && !editing;
  const [state, setState] = useState<{ seed: F; form: F; base: string } | null>(null);
  const [problems, setProblems] = useState<Problems>({});
  const [said, setSaid] = useState("");
  const head = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const wasEditing = useRef(false);
  // After a refusal the row is read again; the next press saves over the copy now on screen.
  const rebase = useRef(false);

  const saveVideo = useEuAction("content.video_save", { invalidates: CONTENT_VIEWS });
  const saveSet = useEuAction("content.set_save", { invalidates: CONTENT_VIEWS });
  const action = kind === "video" ? saveVideo : saveSet;
  const pending = saveVideo.pending || saveSet.pending;
  const hint = useSaveHint(kind, row, newest);

  // Opening puts the person in the form; closing gives focus back to "Edit".
  useEffect(() => {
    if (editing && !wasEditing.current) body.current?.querySelector<HTMLElement>("input, textarea, select")?.focus();
    if (!editing && wasEditing.current) head.current?.querySelector<HTMLElement>("button")?.focus();
    wasEditing.current = editing;
  }, [editing]);

  function start() {
    if (another) return;
    const seeded = seed();
    setState({ seed: seeded, form: seeded, base: row.updated_at });
    setProblems({});
    setSaid("");
    rebase.current = false;
    saveVideo.reset();
    saveSet.reset();
    setOpen(section);
  }

  function close(message: string) {
    setOpen(null);
    setState(null);
    setProblems({});
    setSaid(message);
  }

  async function save() {
    if (!state || pending || fetching) return;
    const result = changes(state.form, state.seed);
    if ("problems" in result) {
      setProblems(result.problems);
      // The first field with a problem gets focus, so its message is read with it.
      requestAnimationFrame(() => body.current?.querySelector<HTMLElement>("[aria-invalid='true']")?.focus());
      return;
    }
    setProblems({});
    if (Object.keys(result.fields).length === 0) return close(t("nothingChanged"));
    const base = rebase.current ? row.updated_at : state.base;
    rebase.current = false;
    const out =
      kind === "video"
        ? await saveVideo.run({ video_id: row.id, updated_at: base, fields: result.fields as VideoFields })
        : await saveSet.run({ set_id: row.id, updated_at: base, fields: result.fields as SetFields });
    if (out === null) {
      // Refused: the text stays, and the row is read again so the page shows what the server has.
      rebase.current = true;
      await refresh();
      return;
    }
    const id = "video_id" in out ? out.video_id : out.set_id;
    if (id !== row.id) {
      setOpen(null);
      onNewVersion(id);
      return;
    }
    // The view is read again before the form closes, so the section never shows the old text.
    await refresh();
    close(t("saved"));
  }

  const Heading = `h${level}` as "h2" | "h3" | "h4";
  return (
    <section className={cx(styles.editSection, className)} aria-labelledby={headingId}>
      <div className={styles.editHead} ref={head}>
        <Heading className={level === 2 ? styles.panelTitle : styles.blockTitle} id={headingId}>
          {title}
        </Heading>
        {editable && !editing && !another ? (
          <Button tone="quiet" size="small" onClick={start} aria-describedby={headingId}>
            {t("edit")}
          </Button>
        ) : null}
      </div>
      <p className={styles.said} role="status">
        {said}
      </p>
      {editing && state ? (
        <div className={styles.editBody} ref={body}>
          {form(state.form, (next) => setState({ ...state, form: next }), problems)}
          {Object.keys(problems).length > 0 ? (
            <Notice tone="error" live>
              {t("fixFirst")}
            </Notice>
          ) : null}
          <ContentError error={action.error} />
          <p className={styles.hint}>{hint}</p>
          <div className={styles.controlsRow}>
            <Button onClick={() => void save()} pending={pending || fetching}>
              {t("save")}
            </Button>
            <Button tone="quiet" onClick={() => close("")} disabled={pending}>
              {t("cancel")}
            </Button>
          </div>
        </div>
      ) : (
        children
      )}
    </section>
  );
}

/* ------------------------------ fields ------------------------------ */

/** The message under a field, and the attributes that tie it to the field. */
export function problemOf(problems: Problems, name: string, id: string): { error?: string; aria: { "aria-invalid"?: true; "aria-describedby"?: string } } {
  const error = problems[name];
  return error ? { error, aria: { "aria-invalid": true, "aria-describedby": `${id}-error` } } : { aria: {} };
}

/** Text in English: its own direction and language. */
export function EnText({ id, label, hint, value, onChange, problems, name, max, required }: { id: string; label: ReactNode; hint?: ReactNode; value: string; onChange(value: string): void; problems?: Problems; name?: string; max: number; required?: boolean }) {
  const problem = problemOf(problems ?? {}, name ?? id, id);
  return (
    <Field label={label} hint={hint} error={problem.error} htmlFor={id}>
      <TextInput
        id={id}
        lang="en"
        dir="ltr"
        value={value}
        maxLength={max}
        required={required}
        onChange={(event) => onChange(event.target.value)}
        {...problem.aria}
        aria-describedby={[problem.aria["aria-describedby"], hint ? `${id}-hint` : null].filter(Boolean).join(" ") || undefined}
      />
    </Field>
  );
}

/** Longer English text. */
export function EnArea({ id, label, hint, value, onChange, max, rows = 3, problems, name }: { id: string; label: ReactNode; hint?: ReactNode; value: string; onChange(value: string): void; max: number; rows?: number; problems?: Problems; name?: string }) {
  const problem = problemOf(problems ?? {}, name ?? id, id);
  return (
    <Field label={label} hint={hint} error={problem.error} htmlFor={id}>
      <TextArea
        id={id}
        lang="en"
        dir="ltr"
        rows={rows}
        value={value}
        maxLength={max}
        onChange={(event) => onChange(event.target.value)}
        {...problem.aria}
        aria-describedby={[problem.aria["aria-describedby"], hint ? `${id}-hint` : null].filter(Boolean).join(" ") || undefined}
      />
    </Field>
  );
}

/** A time in the clip, as m:ss. */
export function ClockField({ id, label, hint, value, onChange, problems, name }: { id: string; label: ReactNode; hint?: ReactNode; value: string; onChange(value: string): void; problems: Problems; name: string }) {
  const t = useTranslations("euContent.edit");
  const problem = problemOf(problems, name, id);
  const hintId = `${id}-hint`;
  return (
    <Field label={label} hint={hint ?? t("clockHint")} error={problem.error} htmlFor={id}>
      <TextInput
        id={id}
        dir="ltr"
        inputMode="decimal"
        className={styles.clockInput}
        value={value}
        maxLength={12}
        onChange={(event) => onChange(event.target.value)}
        {...problem.aria}
        aria-describedby={[problem.aria["aria-describedby"], hintId].filter(Boolean).join(" ")}
      />
    </Field>
  );
}

/** A list written one item per line. */
export function LinesField({ id, label, hint, value, onChange, rows = 4, max, english = true }: { id: string; label: ReactNode; hint?: ReactNode; value: string; onChange(value: string): void; rows?: number; max: number; english?: boolean }) {
  const t = useTranslations("euContent.edit");
  return (
    <Field label={label} hint={hint ?? t("linesHint")} htmlFor={id}>
      <TextArea
        id={id}
        lang={english ? "en" : undefined}
        dir={english ? "ltr" : undefined}
        rows={rows}
        value={value}
        maxLength={max}
        onChange={(event) => onChange(event.target.value)}
        aria-describedby={`${id}-hint`}
      />
    </Field>
  );
}

/** The unit levels a row is offered at. */
export function LevelsField({ legend, value, onChange, levels }: { legend: ReactNode; value: readonly UnitLevel[]; onChange(value: UnitLevel[]): void; levels: readonly UnitLevel[] }) {
  const t = useTranslations("euContent.edit");
  return (
    <fieldset className={styles.checkGroup}>
      <legend className={styles.checklistLegend}>{legend}</legend>
      {levels.map((level) => (
        <label key={level} className={styles.check}>
          <input
            type="checkbox"
            checked={value.includes(level)}
            onChange={(event) => onChange(event.target.checked ? [...value, level].sort((a, b) => a - b) : value.filter((item) => item !== level))}
          />
          <span>{t("level", { level })}</span>
        </label>
      ))}
    </fieldset>
  );
}

/** A yes or no about a row. */
export function CheckField({ label, hint, checked, onChange }: { label: ReactNode; hint?: ReactNode; checked: boolean; onChange(value: boolean): void }) {
  const id = useId();
  return (
    <div className={styles.checkField}>
      <label className={styles.check}>
        <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} aria-describedby={hint ? `${id}-hint` : undefined} />
        <span>{label}</span>
      </label>
      {hint ? (
        <p className={styles.hint} id={`${id}-hint`}>
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/**
 * Rows a person adds and removes (events, words, what an answer includes).
 * Each row is a fieldset named by its number; its remove button says which.
 */
export function RowList<R extends { uid: string }>({
  rows,
  onChange,
  legend,
  addLabel,
  removeLabel,
  blank,
  render,
  max,
}: {
  rows: readonly R[];
  onChange(rows: R[]): void;
  legend(index: number): string;
  addLabel: string;
  removeLabel(index: number): string;
  blank(): R;
  render(row: R, update: (next: R) => void, index: number): ReactNode;
  max: number;
}) {
  const list = useRef<HTMLOListElement>(null);
  return (
    <div className={styles.rowList}>
      {rows.length > 0 ? (
        <ol className={styles.rowItems} ref={list}>
          {rows.map((row, index) => (
            <li key={row.uid}>
              <fieldset className={styles.rowSet}>
                <legend className={styles.rowLegend}>{legend(index)}</legend>
                {render(row, (next) => onChange(rows.map((item) => (item.uid === row.uid ? next : item))), index)}
                <div>
                  <Button
                    tone="text"
                    size="small"
                    onClick={() => {
                      onChange(rows.filter((item) => item.uid !== row.uid));
                      // Focus stays in the list: on the row that took this one's place, or on "Add".
                      requestAnimationFrame(() => {
                        const items = list.current?.querySelectorAll<HTMLElement>("li");
                        const target = items?.[Math.min(index, (items?.length ?? 1) - 1)]?.querySelector<HTMLElement>("input, textarea");
                        target?.focus();
                      });
                    }}
                  >
                    {removeLabel(index)}
                  </Button>
                </div>
              </fieldset>
            </li>
          ))}
        </ol>
      ) : null}
      {rows.length < max ? (
        <div>
          <Button
            tone="secondary"
            size="small"
            onClick={() => {
              onChange([...rows, blank()]);
              requestAnimationFrame(() => {
                const items = list.current?.querySelectorAll<HTMLElement>("li");
                items?.[items.length - 1]?.querySelector<HTMLElement>("input, textarea")?.focus();
              });
            }}
          >
            {addLabel}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
