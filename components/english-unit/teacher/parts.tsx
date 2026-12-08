"use client";

/**
 * Pieces a teacher's screens share: the views her changes make out of date,
 * a refusal in words, a class's level and grade in words, the join code that
 * is shown once, and a dialog that asks before a change.
 */
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useFormatter, useTranslations } from "next-intl";
import type { EuClientError } from "@/lib/english-unit/client/errors";
import type { Grade, UnitLevel } from "@/lib/english-unit/types";
import { Button, Dialog, Notice, SrOnly, focusInView, type ButtonTone } from "@/components/english-unit/ui/ui";
import styles from "./teacher.module.css";

/**
 * Every view of the teacher's area: a change of hers can make any of them out
 * of date. Not one answer's page (`teacher.response_view`): reading it hands
 * over her student's recording and is written to the access log, so it is
 * read only when that page asks (`review.tsx`), never as a side effect.
 */
export const TEACHER_VIEWS = (action: string): boolean => action.startsWith("teacher.") && action !== "teacher.response_view";

/**
 * Refusals that mean the screen no longer shows the class or the answer as
 * it is (another tab, another person, a new assessment). They are said in
 * words, as information, and the page reads it again.
 */
export const STALE_REFUSALS: ReadonlySet<string> = new Set(["class_archived", "class_changed", "class_not_found", "student_not_found", "student_changed", "evaluation_changed", "evaluation_running", "attempt_superseded"]);

/** Of those, the ones after which the dialog has nothing left to act on: it closes, and the page says why. */
export const GONE_REFUSALS: ReadonlySet<string> = new Set(["class_archived", "class_not_found", "student_not_found"]);

function fieldCode(code: string): string | null {
  if (code.endsWith("_too_long")) return "tooLong";
  if (code.endsWith("_too_short")) return "tooShort";
  if (/_(malformed|not_allowed|out_of_range|unknown_field)$|_must_be_/.test(code)) return "badValue";
  return null;
}

/**
 * What follows a refusal that says the screen is out of date: the page reads
 * the class again; and when the thing the dialog was about is gone (her
 * place in the class, the class's active status), `onGone` closes the dialog
 * and says why.
 */
export function useStaleFollowUp(error: EuClientError | null, onGone: (error: EuClientError) => void, refresh: () => Promise<void>): void {
  // Once per refusal, however often the screen renders while it is shown.
  const handled = useRef<EuClientError | null>(null);
  useEffect(() => {
    if (!error || handled.current === error || !STALE_REFUSALS.has(error.code)) return;
    handled.current = error;
    if (GONE_REFUSALS.has(error.code)) onGone(error);
    else void refresh();
  }, [error, onGone, refresh]);
}

/** A refusal of the server, in the teacher's words. */
export function useRefusalText(): (error: EuClientError) => string {
  const t = useTranslations("euTeacher.errors");
  return useCallback(
    (error: EuClientError) => {
      if (t.has(error.code)) return t(error.code);
      return t(fieldCode(error.code) ?? (error.status === 0 ? "network" : error.status === 403 ? "forbidden" : "unknown"));
    },
    [t],
  );
}

export function TeacherError({ error }: { error: EuClientError | null }) {
  const text = useRefusalText();
  if (!error) return null;
  return (
    <Notice tone={STALE_REFUSALS.has(error.code) ? "info" : "error"} live>
      {text(error)}
    </Notice>
  );
}

/** A class's level and grade, and a student's name, in words. */
export function useClassWords() {
  const t = useTranslations("euTeacher");
  return {
    level: (level: UnitLevel) => t("level", { level }),
    grade: (grade: Grade) => (grade === null ? null : t(`grade.${grade}`)),
    name: (name: string | null) => name?.trim() || t("unnamed"),
  };
}

/** A day, as the schools' clocks show it: the same on the server's render and in the browser. */
export function useDay(): (iso: string) => string {
  const format = useFormatter();
  return (iso) =>
    format.dateTime(new Date(iso), {
      dateStyle: "medium",
      timeZone: "Asia/Jerusalem",
    });
}

/** A day and its hour, on the same clock: two practices of one day are told apart. */
export function useMoment(): (iso: string) => string {
  const format = useFormatter();
  return (iso) =>
    format.dateTime(new Date(iso), {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "Asia/Jerusalem",
    });
}

/* ------------------------------ the join code ------------------------------ */

/**
 * A class's join code, from the moment the server made it until the class's
 * page shows it. The server hands it over once and keeps only its hash; here
 * it is kept in memory only (never in storage), and forgotten once shown.
 */
let handed: { classId: string; code: string } | null = null;

export function handJoinCode(classId: string, code: string): void {
  handed = { classId, code };
}

/** The code made for this class a moment ago on another page, if any. */
export function useHandedJoinCode(classId: string): string | null {
  const [code] = useState(() => (handed && handed.classId === classId ? handed.code : null));
  useEffect(() => {
    if (handed && handed.classId === classId) handed = null;
  }, [classId]);
  return code;
}

/**
 * The code, while it can still be seen: large, in a typeface that keeps
 * similar letters apart, spelled out letter by letter for a screen reader,
 * with a copy button. It takes focus when it appears, so that it is read at
 * once; "I have written it down" puts it away. Render it with `key={code}`:
 * a new code is a new panel.
 */
export function JoinCodePanel({ code, onDone }: { code: string; onDone(): void }) {
  const t = useTranslations("euTeacher.code");
  const [copied, setCopied] = useState<"yes" | "no" | null>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const codeRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    // After the frame: a dialog that made the code gives focus back to its opener as it closes, first.
    const frame = requestAnimationFrame(() => focusInView(titleRef.current));
    return () => cancelAnimationFrame(frame);
  }, []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied("yes");
    } catch {
      // The browser refused the clipboard: the code is selected instead, ready for the keyboard's copy.
      if (codeRef.current) window.getSelection()?.selectAllChildren(codeRef.current);
      setCopied("no");
    }
  }

  return (
    <section className={styles.codePanel} aria-labelledby="eu-join-code-title">
      <h2 className={styles.panelTitle} id="eu-join-code-title" ref={titleRef} tabIndex={-1}>
        {t("title")}
      </h2>
      <p className={styles.code} lang="en" dir="ltr" aria-hidden ref={codeRef}>
        {code}
      </p>
      <SrOnly>{t("spelled", { letters: code.replace(/-/g, "").split("").join(" ") })}</SrOnly>
      <p>{t("how")}</p>
      <p className={styles.hint}>{t("once")}</p>
      <div className={styles.actions}>
        <Button onClick={() => void copy()}>{t("copy")}</Button>
        <Button tone="quiet" onClick={onDone}>
          {t("done")}
        </Button>
      </div>
      <p className={styles.copyState} role="status">
        {copied === "yes" ? t("copied") : copied === "no" ? t("copyFailed") : ""}
      </p>
    </section>
  );
}

/* ------------------------------ forms ------------------------------ */

/** A yes/no setting: its words are its name; its explanation and its error, under it, are its description. */
export function CheckField({ label, hint, error, checked, onChange }: { label: ReactNode; hint?: ReactNode; error?: ReactNode; checked: boolean; onChange(checked: boolean): void }) {
  const id = useId();
  const describedBy = [hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean).join(" ") || undefined;
  return (
    <div className={styles.checkItem}>
      <label className={styles.check}>
        <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} aria-invalid={error ? true : undefined} aria-describedby={describedBy} />
        <span>{label}</span>
      </label>
      {hint ? (
        <p className={styles.checkHint} id={`${id}-hint`}>
          {hint}
        </p>
      ) : null}
      {error ? (
        <p className={`${styles.checkHint} ${styles.choiceError}`} id={`${id}-error`} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/* ------------------------------ asking first ------------------------------ */

/** A dialog that says what a change will do and asks before it is made. A refusal is said inside it. */
export function ConfirmDialog({
  open,
  title,
  children,
  confirm,
  tone = "primary",
  pending,
  error,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: ReactNode;
  children: ReactNode;
  confirm: ReactNode;
  tone?: ButtonTone;
  pending: boolean;
  error: EuClientError | null;
  onConfirm(): void;
  onClose(): void;
}) {
  const t = useTranslations("euTeacher");
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      closeLabel={t("close")}
      footer={
        <>
          <Button tone={tone} pending={pending} onClick={onConfirm}>
            {confirm}
          </Button>
          <Button tone="quiet" onClick={onClose}>
            {t("cancel")}
          </Button>
        </>
      }
    >
      {children}
      <TeacherError error={error} />
    </Dialog>
  );
}
