"use client";

/**
 * What every content screen shares: a row's status in words, what still
 * stands between it and students, and the two acts behind it (review and
 * publication, `content-rules.ts`).
 *
 * Every write changes the row's `updated_at`, and the server refuses a write
 * made from an older copy (`content_changed`). So after each write the views
 * are read again, the buttons wait for that, and a refusal reads the row
 * again and says so.
 */
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { useEuAction } from "@/lib/english-unit/client/provider";
import type { EuClientError } from "@/lib/english-unit/client/errors";
import type { ContentBank, ContentReviewEntry, ContentStatusView, PublicationStatus, ReviewStatus, UnitLevel } from "@/lib/english-unit/types";
import { Button, Dialog, En, Notice, Pill, TextArea } from "@/components/english-unit/ui/ui";
import styles from "./content.module.css";

/** Every content view: a write makes all of them out of date (a clip's publication publishes its sets). */
export const CONTENT_VIEWS = (action: string): boolean => action.startsWith("content.");

export function clock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

/** A moment, as the schools' clocks show it: the same on the server's render and in the browser. */
export function useWhen(): (iso: string) => string {
  const format = useFormatter();
  return (iso) => format.dateTime(new Date(iso), { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jerusalem" });
}

/* ------------------------------ status ------------------------------ */

const REVIEW_TONE: Record<ReviewStatus, "plain" | "teal" | "sand"> = { ai_draft: "sand", in_review: "plain", approved: "teal", rejected: "plain" };

export function StatusPills({ review, publication, bank, levels }: { review: ReviewStatus; publication: PublicationStatus; bank?: ContentBank; levels?: readonly UnitLevel[] }) {
  const t = useTranslations("euContent.status");
  return (
    <span className={styles.pills}>
      <Pill tone={REVIEW_TONE[review]} className={review === "rejected" ? styles.pillRejected : undefined}>
        {t(`review.${review}`)}
      </Pill>
      <Pill className={publication === "published" ? styles.pillPublished : undefined}>{t(`publication.${publication}`)}</Pill>
      {bank === "confidential" ? <Pill>{t("bank.confidential")}</Pill> : null}
      {levels && levels.length > 0 ? <Pill>{t("levels", { levels: levels.join(" · ") })}</Pill> : null}
    </span>
  );
}

/* ------------------------------ blockers ------------------------------ */

/** Codes that carry a number or a name: their words take it as a value. */
const PATTERNS: ReadonlyArray<{ re: RegExp; key: string; values: (m: RegExpMatchArray) => Record<string, string> }> = [
  { re: /^set_(\d)_missing$/, key: "set_missing", values: (m) => ({ no: m[1] }) },
  { re: /^more_than_one_set_(\d)$/, key: "more_than_one_set", values: (m) => ({ no: m[1] }) },
  { re: /^clip_has_another_set_(\d)$/, key: "clip_has_another_set", values: (m) => ({ no: m[1] }) },
  { re: /^level_(\d)_has_no_set_(\d)$/, key: "level_has_no_set", values: (m) => ({ level: m[1], no: m[2] }) },
  { re: /^excluded_topic:(.+)$/, key: "excluded_topic", values: () => ({}) },
  { re: /^question_(\d)_empty$/, key: "question_empty", values: (m) => ({ n: m[1] }) },
  { re: /^question_(\d)_too_long$/, key: "question_too_long", values: (m) => ({ n: m[1] }) },
  { re: /^question_(\d)_is_not_a_question$/, key: "question_not_a_question", values: (m) => ({ n: m[1] }) },
  { re: /^question_(\d)_has_no_clip_element$/, key: "question_has_no_clip_element", values: (m) => ({ n: m[1] }) },
  { re: /^answer_key_question_(\d)_empty$/, key: "answer_key_question_empty", values: (m) => ({ n: m[1] }) },
  { re: /^answer_key_question_(\d)_notes_missing$/, key: "answer_key_question_notes_missing", values: (m) => ({ n: m[1] }) },
  { re: /^support_repeats_question_(\d)$/, key: "support_repeats_question", values: (m) => ({ n: m[1] }) },
  { re: /^support_simpler_(\d)_is_not_a_question$/, key: "support_simpler_not_a_question", values: (m) => ({ n: m[1] }) },
  { re: /^support_simpler_(\d)_too_long$/, key: "support_simpler_too_long", values: (m) => ({ n: m[1] }) },
];

/** A reason of one of a clip's sets comes as "<set key>: <reason>". */
export function splitBlocker(code: string): { owner: string | null; reason: string } {
  const split = code.match(/^([a-z0-9.-]+): (.+)$/);
  return split ? { owner: split[1], reason: split[2] } : { owner: null, reason: code };
}

/** A reason in words, where the screens know it; null otherwise (the code is shown as the server wrote it). */
export function useBlockerWords(): (reason: string) => string | null {
  const t = useTranslations("euContent.blockers");
  return (reason) => {
    if (t.has(reason)) return t(reason);
    for (const pattern of PATTERNS) {
      const m = reason.match(pattern.re);
      if (m) return t(pattern.key, pattern.values(m));
    }
    // "<code>:<detail>": the code's words, with the event, element or word it is about.
    const split = reason.match(/^([a-z_]+):(.+)$/);
    if (split && t.has(`detail.${split[1]}`)) return t(`detail.${split[1]}`, { detail: split[2] });
    return null;
  };
}

/** One reason, in words where the screens know it; otherwise its code as the server wrote it. */
function Blocker({ code }: { code: string }) {
  const wordsFor = useBlockerWords();
  const { owner, reason } = splitBlocker(code);
  const words = wordsFor(reason);
  return (
    <li>
      {owner ? (
        <>
          <En className={styles.code}>{owner}</En>
          <span aria-hidden>: </span>
        </>
      ) : null}
      {words ?? <En className={styles.code}>{reason}</En>}
    </li>
  );
}

export function BlockerList({ codes, title }: { codes: readonly string[]; title: ReactNode }) {
  if (codes.length === 0) return null;
  return (
    <div className={styles.blockers}>
      <p className={styles.blockersTitle}>{title}</p>
      <ul>
        {codes.map((code) => (
          <Blocker key={code} code={code} />
        ))}
      </ul>
    </div>
  );
}

/* ------------------------------ errors ------------------------------ */

/** A refused write, in words. `content_changed`: the row was read again, look at it and try again. */
/** A field the server could not take, by the shape of its code (`<field>_too_long`, `<field>_malformed`, ...). */
function fieldCode(code: string): string | null {
  if (code.endsWith("_too_long")) return "tooLong";
  if (code.endsWith("_too_short")) return "tooShort";
  if (/_(malformed|not_allowed|out_of_range|unknown_field)$|_must_be_/.test(code)) return "badValue";
  return null;
}

export function ContentError({ error }: { error: EuClientError | null }) {
  const t = useTranslations("euContent.errors");
  if (!error) return null;
  const known = t.has(error.code) ? error.code : (fieldCode(error.code) ?? (error.status === 0 ? "network" : error.status === 403 ? "forbidden" : "unknown"));
  return (
    <Notice tone={known === "content_changed" ? "info" : "error"} live>
      {t(known)}
    </Notice>
  );
}

/* ------------------------------ review and publication ------------------------------ */

export interface ControlledRow {
  id: string;
  updated_at: string;
  review_status: ReviewStatus;
  publication_status: PublicationStatus;
}

/**
 * Review and publication of one row. `checklist` names what the person
 * confirms before she approves (VIDEO-LIBRARY.md, section 6); the server
 * checks the form on its own and refuses an approval with problems.
 */
export function ContentControls({
  kind,
  row,
  fetching,
  refresh,
  checklist,
  publishNote,
}: {
  kind: "video" | "set";
  row: ControlledRow;
  /** The view is being read again: nothing is sent from a copy that may be old. */
  fetching: boolean;
  refresh(): Promise<void>;
  /** Keys under `euContent.checklist`. */
  checklist: readonly string[];
  /** Said next to "Publish": what goes out with it. */
  publishNote?: ReactNode;
}) {
  const t = useTranslations("euContent.controls");
  const items = useTranslations("euContent.checklist");
  const shell = useTranslations("euShell");
  const noteId = useId();
  const rowRef = useRef<HTMLDivElement>(null);
  // The reasons a publication was refused, for the copy of the row they were given for: any change to the row makes them old.
  const [refused, setRefused] = useState<{ at: string; codes: string[] } | null>(null);
  const [dialog, setDialog] = useState<"approve" | "reject" | "takeOut" | null>(null);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [note, setNote] = useState("");
  // What the last act did, for a screen reader: the pills change without a word.
  const [done, setDone] = useState("");
  const acted = useRef(false);

  const afterWrite = { invalidates: CONTENT_VIEWS };
  const publish = useEuAction("content.publish", afterWrite);
  const review = useEuAction("content.review", afterWrite);
  const error = publish.error ?? review.error;
  // While the view is read again nothing is sent from the old copy. The buttons are not disabled for it:
  // a disabled button loses focus, and the one just pressed (or a dialog's opener) would throw it to the page.
  const acting = publish.pending || review.pending;
  const busy = acting || fetching;

  // An approval removes "Approve…", the button its dialog gives focus back to: focus would fall to the page.
  // It goes to the row's last button, the one that followed it.
  useEffect(() => {
    if (!acted.current) return;
    acted.current = false;
    const active = document.activeElement;
    if (active !== null && active !== document.body) return;
    const buttons = rowRef.current?.querySelectorAll("button");
    buttons?.[buttons.length - 1]?.focus();
  }, [row.updated_at]);

  async function goOut(on: boolean) {
    if (busy) return;
    setRefused(null);
    setDone("");
    review.reset();
    const out = await publish.run({ kind, id: row.id, publish: on, updated_at: row.updated_at });
    setDialog(null);
    // Refused (the row changed, or its form): read it again, so the screen shows what the server has.
    if (out === null) return void (await refresh());
    // A refusal is an answer, not an error: the reasons it cannot go out yet.
    if (on && out.blockers.length > 0) return setRefused({ at: row.updated_at, codes: out.blockers });
    acted.current = true;
    setDone(t(on ? "done.published" : "done.takenOut"));
  }

  async function decide(decision: "in_review" | "approved" | "rejected") {
    if (busy) return;
    setRefused(null);
    setDone("");
    publish.reset();
    const out = await review.run({ kind, id: row.id, decision, note: note.trim(), updated_at: row.updated_at });
    setDialog(null);
    if (out === null) return void (await refresh());
    acted.current = true;
    setDone(t(`done.${decision}`));
    setNote("");
    setTicked(new Set());
  }

  function open(which: "approve" | "reject" | "takeOut") {
    if (busy) return;
    publish.reset();
    review.reset();
    setNote("");
    setTicked(new Set());
    setDialog(which);
  }

  const published = row.publication_status === "published";
  const approved = row.review_status === "approved";
  const allTicked = checklist.every((item) => ticked.has(item));

  return (
    <div className={styles.controls}>
      <div className={styles.controlsRow} ref={rowRef}>
        {published ? (
          <Button tone="secondary" onClick={() => open("takeOut")} disabled={acting}>
            {t("takeOut")}
          </Button>
        ) : (
          <Button onClick={() => goOut(true)} pending={publish.pending} disabled={acting}>
            {t("publish")}
          </Button>
        )}
        {/* An approval is withdrawn only by a rejection that says why: the server refuses anything else. */}
        {approved ? null : (
          <Button tone="secondary" onClick={() => open("approve")} disabled={acting}>
            {t("approve")}
          </Button>
        )}
        {row.review_status === "rejected" ? (
          <Button tone="quiet" onClick={() => decide("in_review")} pending={review.pending} disabled={acting}>
            {t("backToReview")}
          </Button>
        ) : (
          <Button tone="quiet" onClick={() => open("reject")} disabled={acting}>
            {t("reject")}
          </Button>
        )}
      </div>
      <p className={styles.said} role="status">
        {done}
      </p>
      {!published && publishNote ? <p className={styles.hint}>{publishNote}</p> : null}

      {refused && refused.at === row.updated_at ? (
        <Notice tone="warn" live title={t("refused")}>
          <BlockerList codes={refused.codes} title={t("refusedList")} />
        </Notice>
      ) : null}
      <ContentError error={error} />

      <Dialog
        open={dialog === "approve"}
        onClose={() => setDialog(null)}
        title={t("approveTitle")}
        closeLabel={shell("close")}
        footer={
          <>
            <Button tone="quiet" onClick={() => setDialog(null)}>
              {t("cancel")}
            </Button>
            <Button onClick={() => decide("approved")} pending={review.pending} disabled={!allTicked || acting}>
              {t("approveConfirm")}
            </Button>
          </>
        }
      >
        <p>{t("approveBody")}</p>
        <fieldset className={styles.checklist}>
          <legend className={styles.checklistLegend}>{t("checklistLegend")}</legend>
          {checklist.map((item) => (
            <label key={item} className={styles.check}>
              <input
                type="checkbox"
                checked={ticked.has(item)}
                onChange={(event) => {
                  const next = new Set(ticked);
                  if (event.target.checked) next.add(item);
                  else next.delete(item);
                  setTicked(next);
                }}
              />
              <span>{items(item)}</span>
            </label>
          ))}
        </fieldset>
        <label className={styles.noteLabel} htmlFor={`${noteId}-approve`}>
          {t("noteOptional")}
        </label>
        <TextArea id={`${noteId}-approve`} rows={2} maxLength={1000} value={note} onChange={(event) => setNote(event.target.value)} />
      </Dialog>

      <Dialog
        open={dialog === "reject"}
        onClose={() => setDialog(null)}
        title={t("rejectTitle")}
        closeLabel={shell("close")}
        footer={
          <>
            <Button tone="quiet" onClick={() => setDialog(null)}>
              {t("cancel")}
            </Button>
            <Button onClick={() => decide("rejected")} pending={review.pending} disabled={note.trim().length < 3 || acting}>
              {t("rejectConfirm")}
            </Button>
          </>
        }
      >
        <p>{published ? t("rejectBodyPublished") : t("rejectBody")}</p>
        <label className={styles.noteLabel} htmlFor={`${noteId}-reject`}>
          {t("noteRequired")}
        </label>
        <TextArea id={`${noteId}-reject`} rows={3} maxLength={1000} value={note} onChange={(event) => setNote(event.target.value)} aria-describedby={`${noteId}-reject-hint`} />
        <p className={styles.hint} id={`${noteId}-reject-hint`}>
          {t("noteHint")}
        </p>
      </Dialog>

      <Dialog
        open={dialog === "takeOut"}
        onClose={() => setDialog(null)}
        title={t("takeOutTitle")}
        closeLabel={shell("close")}
        footer={
          <>
            <Button tone="quiet" onClick={() => setDialog(null)}>
              {t("cancel")}
            </Button>
            <Button onClick={() => goOut(false)} pending={publish.pending} disabled={acting}>
              {t("takeOutConfirm")}
            </Button>
          </>
        }
      >
        <p>{kind === "video" ? t("takeOutBodyClip") : t("takeOutBodySet")}</p>
      </Dialog>
    </div>
  );
}

/* ------------------------------ status in full ------------------------------ */

/** Where a row stands: its status, what holds it back from students and from a simulation, and its review history. */
export function StatusPanel({ status, reviews, children }: { status: ContentStatusView; reviews: readonly ContentReviewEntry[]; children?: ReactNode }) {
  const t = useTranslations("euContent.statusPanel");
  const decision = useTranslations("euContent.status.review");
  const when = useWhen();
  const out = status.publication_status === "published";
  return (
    <div className={styles.statusPanel}>
      {children}
      {/* A published row may still have problems (the rules or its form changed since): they are shown, under their own title. */}
      <BlockerList codes={status.publish_blockers} title={out ? t("problemsLive") : t("publishBlockers")} />
      {out && status.publish_blockers.length === 0 ? <p className={styles.good}>{t("live")}</p> : null}
      {/* Still marked published, and no student gets it (`content-rules.ts`): said in words, next to the pill. */}
      {out && status.review_status === "rejected" ? <p className={styles.hint}>{t("rejectedOut")}</p> : null}
      {status.simulation_blockers.length === 0 ? <p className={styles.good}>{t("simulationReady")}</p> : <BlockerList codes={status.simulation_blockers} title={t("simulationBlockers")} />}
      {reviews.length > 0 ? (
        <details className={styles.history}>
          <summary>{t("history", { count: reviews.length })}</summary>
          <ol>
            {[...reviews].reverse().map((entry) => (
              <li key={`${entry.at}-${entry.decision}`}>
                <strong>{decision(entry.decision)}</strong>
                <span className={styles.muted}>
                  {" · "}
                  {when(entry.at)}
                  {entry.reviewer_name ? ` · ${entry.reviewer_name}` : ""}
                </span>
                {entry.note ? <p className={styles.historyNote}>{entry.note}</p> : null}
              </li>
            ))}
          </ol>
        </details>
      ) : null}
    </div>
  );
}
