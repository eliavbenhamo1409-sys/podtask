"use client";

/**
 * The settings page's privacy and data cards, and the small parts the whole
 * page shares.
 *
 *  - The notice: whether she read the current version, and the notice
 *    itself (read-only once she has confirmed it).
 *  - The use of AI: who stands behind a yes, or that there is none. She can
 *    always say no, before anyone said yes too. Once she has said no, only a
 *    parent can say yes again (`schoolMayRecordAi`), so the way to a parent,
 *    a one-time link, sits right under it.
 *  - The link for a parent: shown once, as it is made. Its token lives in
 *    this component's state only, never in an address, storage or log.
 *  - Her data: deleting the recordings removes the audio and leaves what
 *    was written from it (the transcript, the assessments, the feedback);
 *    deleting everything removes all of it. Each asks first and says what
 *    stays; the second also asks her to tick that she understood.
 */
import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from "react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import type { ActionMatch } from "@/lib/english-unit/client/provider";
import { useEuAction } from "@/lib/english-unit/client/provider";
import { euRoutes, guardianLink } from "@/lib/english-unit/client/routes";
import type { ConsentState, SettingsView } from "@/lib/english-unit/types";
// How long a parent's link stays valid is the engine's own rule.
import { CONSENT_POLICY } from "@/supabase/functions/_shared/english-unit/consent.ts";
import { NoticeDialog } from "@/components/english-unit/legal/notice-dialog";
import { Button, ButtonLink, Card, Dialog, DoneMark, Notice, TextInput, focusInView, type ButtonTone } from "@/components/english-unit/ui/ui";
import styles from "./student.module.css";

/** Every student view but the settings themselves (which a change answers with directly). */
const OTHER_STUDENT_VIEWS: ActionMatch = (action) => action.startsWith("student.") && action !== "student.settings_view";

/* ------------------------------ shared parts ------------------------------ */

/**
 * What a change did, said in words. The line is always there, empty until a
 * change fills it, so a screen reader announces the words when they appear.
 */
export function Told({ text, done = true }: { text: string | null; done?: boolean }) {
  return (
    <p className={styles.told} role="status">
      {text ? (
        <>
          {done ? <DoneMark small /> : null}
          {text}
        </>
      ) : null}
    </p>
  );
}

/**
 * Focus for after a change that took its own control away. After the frame:
 * a dialog that made the change gives focus back to its opener as it closes,
 * first.
 */
export function focusAfterDialog(target: RefObject<HTMLElement | null>): void {
  requestAnimationFrame(() => focusInView(target.current));
}

/** A dialog that says what a change will do and asks before it is made. A refusal is said inside it. */
export function AskFirst({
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
  error: string | null;
  onConfirm(): void;
  onClose(): void;
}) {
  const t = useTranslations("eu.settings");
  const shell = useTranslations("euShell");
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      closeLabel={shell("close")}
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
      <div className={styles.dialogText}>{children}</div>
      {error ? (
        <Notice tone="error" live>
          {error}
        </Notice>
      ) : null}
    </Dialog>
  );
}

/* ------------------------------ the notice ------------------------------ */

function NoticeBlock({ view, onView }: { view: SettingsView; onView(view: SettingsView): void }) {
  const t = useTranslations("eu.settings.privacy.notice");
  const [open, setOpen] = useState(false);
  const [told, setTold] = useState<string | null>(null);
  const read = view.consent.notice;
  const version = view.consent.noticeVersion;
  return (
    <div className={styles.block}>
      <h3 className={styles.blockTitle}>{t("title")}</h3>
      <p className={styles.stateLine}>
        {read ? <DoneMark small /> : null}
        <span>{read ? t("read", { version }) : t("unread", { version })}</span>
      </p>
      <div className={styles.actions}>
        <Button tone={read ? "quiet" : "primary"} onClick={() => setOpen(true)}>
          {read ? t("reopen") : t("open")}
        </Button>
        <Told text={told} />
      </div>
      <NoticeDialog
        open={open}
        acknowledged={read}
        onClose={() => setOpen(false)}
        onAcknowledged={(consent) => {
          setOpen(false);
          onView({ ...view, consent });
          setTold(t("acked"));
        }}
      />
    </div>
  );
}

/* ------------------------------ the use of AI ------------------------------ */

/** Who stands behind a yes, or who said no: that decides who can say yes again, so she is told which. */
type AiState = "guardian" | "school" | "staff" | "missing" | "noByYou" | "noByGuardian" | "noBySchool" | "withdrawn";

function aiState(consent: ConsentState): AiState {
  if (consent.ai === "missing") return "missing";
  if (consent.ai === "withdrawn") {
    if (consent.aiNoBy === "student") return "noByYou";
    if (consent.aiNoBy === "guardian") return "noByGuardian";
    if (consent.aiNoBy === "school") return "noBySchool";
    return "withdrawn";
  }
  return consent.aiBasis === "guardian" || consent.aiBasis === "staff" ? consent.aiBasis : "school";
}

function GuardianLinkBlock({ view, onView }: { view: SettingsView; onView(view: SettingsView): void }) {
  const t = useTranslations("eu.settings.privacy.guardian");
  const locale = useLocale();
  const format = useFormatter();
  const id = useId();
  const linkId = `${id}-link`;
  const readyRef = useRef<HTMLParagraphElement>(null);
  const [made, setMade] = useState<{ url: string; expires_at: string } | null>(null);
  const [copied, setCopied] = useState<"yes" | "no" | null>(null);
  const make = useEuAction("student.guardian_link");
  const when = (iso: string) => format.dateTime(new Date(iso), { dateStyle: "long", timeStyle: "short", timeZone: "Asia/Jerusalem" });
  const open = view.guardian_link;

  async function create() {
    if (make.pending) return;
    const out = await make.run({});
    if (!out) return;
    setCopied(null);
    setMade({ url: guardianLink(window.location.origin, locale, out.token), expires_at: out.expires_at });
    onView({ ...view, guardian_link: { expires_at: out.expires_at } });
    focusAfterDialog(readyRef);
  }

  async function copy() {
    if (!made) return;
    try {
      await navigator.clipboard.writeText(made.url);
      setCopied("yes");
    } catch {
      // The browser refused the clipboard: the link is selected instead, ready for the keyboard's copy.
      const field = document.getElementById(linkId);
      if (field instanceof HTMLInputElement) {
        field.focus();
        field.select();
      }
      setCopied("no");
    }
  }

  return (
    <div className={styles.subBlock}>
      <h4 className={styles.blockTitle}>{t("title")}</h4>
      <p className={styles.body}>{t("body", { days: CONSENT_POLICY.guardianLinkDays })}</p>
      {made ? (
        <div className={styles.linkPanel}>
          <p className={styles.strong} ref={readyRef} tabIndex={-1}>
            {t("ready")}
          </p>
          <label className={styles.linkLabel} htmlFor={linkId}>
            {t("label")}
          </label>
          <TextInput id={linkId} className={styles.linkField} value={made.url} readOnly dir="ltr" spellCheck={false} aria-describedby={`${linkId}-until`} onFocus={(event) => event.currentTarget.select()} />
          <p className={styles.hint} id={`${linkId}-until`}>
            {t("until", { date: when(made.expires_at) })}
          </p>
          <div className={styles.actions}>
            <Button onClick={() => void copy()}>{t("copy")}</Button>
            <Told text={copied === "yes" ? t("copied") : copied === "no" ? t("copyFailed") : null} done={copied === "yes"} />
          </div>
        </div>
      ) : open ? (
        <p className={styles.body}>{t("open", { date: when(open.expires_at) })}</p>
      ) : null}
      {make.error ? (
        <Notice tone="error" live>
          {t("failed")}
        </Notice>
      ) : null}
      <div className={styles.actions}>
        <Button tone={made || open ? "quiet" : "secondary"} pending={make.pending} onClick={() => void create()}>
          {made || open ? t("remake") : t("make")}
        </Button>
      </div>
    </div>
  );
}

function AiBlock({ view, onView }: { view: SettingsView; onView(view: SettingsView): void }) {
  const t = useTranslations("eu.settings.privacy.ai");
  const titleRef = useRef<HTMLHeadingElement>(null);
  const [asking, setAsking] = useState(false);
  const [told, setTold] = useState<string | null>(null);
  const withdraw = useEuAction("student.ai_consent_withdraw", { invalidates: OTHER_STUDENT_VIEWS });
  const consent = view.consent;
  const state = aiState(consent);
  // Before anyone said yes, her no is a refusal: the same act, worded for what it is.
  const refusing = consent.ai === "missing";

  async function confirm() {
    const out = await withdraw.run({});
    if (!out) return;
    setAsking(false);
    onView({ ...view, consent: out });
    setTold(refusing ? t("refused") : t("withdrawn"));
    focusAfterDialog(titleRef);
  }

  return (
    <div className={styles.block}>
      <h3 className={styles.blockTitle} ref={titleRef} tabIndex={-1}>
        {t("title")}
      </h3>
      <p className={styles.strong}>{t(`state.${state}`)}</p>
      <p className={styles.body}>{t("what")}</p>
      <div className={styles.actions}>
        {consent.ai === "withdrawn" ? null : (
          <Button
            tone="quiet"
            onClick={() => {
              withdraw.reset();
              setAsking(true);
            }}
          >
            {refusing ? t("refuse") : t("withdraw")}
          </Button>
        )}
        <Told text={told} />
      </div>
      {consent.ai === "granted" ? null : <GuardianLinkBlock view={view} onView={onView} />}
      <AskFirst
        open={asking}
        title={refusing ? t("refuseTitle") : t("withdrawTitle")}
        confirm={refusing ? t("refuseConfirm") : t("withdrawConfirm")}
        pending={withdraw.pending}
        error={withdraw.error ? t("failed") : null}
        onConfirm={() => void confirm()}
        onClose={() => setAsking(false)}
      >
        <p>{refusing ? t("refuseBody") : t("withdrawBody")}</p>
      </AskFirst>
    </div>
  );
}

export function PrivacyCard({ view, onView }: { view: SettingsView; onView(view: SettingsView): void }) {
  const t = useTranslations("eu.settings.privacy");
  const id = useId();
  return (
    <Card as="section" className={styles.panel} aria-labelledby={`${id}-title`}>
      <h2 className={styles.panelTitle} id={`${id}-title`}>
        {t("title")}
      </h2>
      <NoticeBlock view={view} onView={onView} />
      <AiBlock view={view} onView={onView} />
    </Card>
  );
}

/* ------------------------------ her data ------------------------------ */

export function DataCard({ onErased }: { onErased(): void }) {
  const t = useTranslations("eu.settings.data");
  const id = useId();
  const checkId = `${id}-check`;
  const [asking, setAsking] = useState<"recordings" | "everything" | null>(null);
  const [understood, setUnderstood] = useState(false);
  const [checkMissing, setCheckMissing] = useState(false);
  const [told, setTold] = useState<string | null>(null);
  const recordings = useEuAction("student.data_delete", { invalidates: OTHER_STUDENT_VIEWS });
  // Everything she had is gone. The account's view reloads (her level leaves the header); her
  // own views are not asked for again but forgotten by the page (`onErased`): they would only be refused.
  const everything = useEuAction("student.data_delete", { invalidates: (action) => !action.startsWith("student.") });

  function ask(scope: "recordings" | "everything") {
    recordings.reset();
    everything.reset();
    setUnderstood(false);
    setCheckMissing(false);
    setAsking(scope);
  }

  async function deleteRecordings() {
    const out = await recordings.run({ scope: "recordings" });
    if (!out) return;
    setAsking(null);
    setTold(t("recordings.done", { count: out.recordings_removed }));
  }

  async function deleteEverything() {
    if (!understood) {
      setCheckMissing(true);
      focusInView(document.getElementById(checkId));
      return;
    }
    const out = await everything.run({ scope: "everything" });
    if (out) onErased();
  }

  return (
    <Card as="section" className={styles.panel} aria-labelledby={`${id}-title`}>
      <h2 className={styles.panelTitle} id={`${id}-title`}>
        {t("title")}
      </h2>
      <p className={styles.body}>{t("lead")}</p>
      <div className={styles.deleteRow}>
        <div className={styles.group}>
          <Button tone="quiet" onClick={() => ask("recordings")} aria-describedby={`${id}-recordings`}>
            {t("recordings.action")}
          </Button>
          <p className={styles.hint} id={`${id}-recordings`}>
            {t("recordings.hint")}
          </p>
        </div>
        <div className={styles.group}>
          <Button tone="quiet" onClick={() => ask("everything")} aria-describedby={`${id}-everything`}>
            {t("everything.action")}
          </Button>
          <p className={styles.hint} id={`${id}-everything`}>
            {t("everything.hint")}
          </p>
        </div>
      </div>
      <Told text={told} />

      <AskFirst
        open={asking === "recordings"}
        title={t("recordings.title")}
        confirm={t("recordings.confirm")}
        tone="danger"
        pending={recordings.pending}
        error={recordings.error ? t("failed") : null}
        onConfirm={() => void deleteRecordings()}
        onClose={() => setAsking(null)}
      >
        <p>{t("recordings.body")}</p>
      </AskFirst>

      <AskFirst
        open={asking === "everything"}
        title={t("everything.title")}
        confirm={t("everything.confirm")}
        tone="danger"
        pending={everything.pending}
        error={everything.error ? t("failed") : null}
        onConfirm={() => void deleteEverything()}
        onClose={() => setAsking(null)}
      >
        <p>{t("everything.body")}</p>
        <label className={styles.check}>
          <input
            id={checkId}
            type="checkbox"
            checked={understood}
            onChange={(event) => {
              setUnderstood(event.target.checked);
              if (event.target.checked) setCheckMissing(false);
            }}
            aria-invalid={checkMissing ? true : undefined}
            aria-describedby={checkMissing ? `${checkId}-error` : undefined}
          />
          <span>{t("everything.check")}</span>
        </label>
        {checkMissing ? (
          <p className={styles.checkError} id={`${checkId}-error`} role="alert">
            {t("everything.checkMissing")}
          </p>
        ) : null}
      </AskFirst>
    </Card>
  );
}

/* ------------------------------ after "everything" ------------------------------ */

/** What the page says once everything she had in the unit is deleted: there is no student left to show settings for. */
export function Erased() {
  const t = useTranslations("eu.settings.data.erased");
  const titleRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    focusInView(titleRef.current);
  }, []);
  return (
    <section className={styles.erased} aria-labelledby="eu-erased-title">
      <DoneMark />
      <h1 className={styles.pageTitle} id="eu-erased-title" ref={titleRef} tabIndex={-1}>
        {t("title")}
      </h1>
      <p className={styles.pageLead}>{t("body")}</p>
      <div className={styles.actions}>
        <ButtonLink href={euRoutes.home()}>{t("action")}</ButtonLink>
      </div>
    </section>
  );
}
