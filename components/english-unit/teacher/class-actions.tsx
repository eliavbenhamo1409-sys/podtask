"use client";

/**
 * What a teacher changes on her class's page, each in its own dialog or
 * block: a student's accommodations, her place in the class, the school's
 * consent to AI processing (recorded for several students, withdrawn for
 * one), and the class's name, join code and status.
 *
 * Every change says what it will do before it is made, and what it did
 * after. A refusal that comes from an out-of-date screen is said in words,
 * the class is read again, and what she typed stays where it was.
 */
import { useCallback, useId, useRef, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import type { EuClientError } from "@/lib/english-unit/client/errors";
import { useEuAction } from "@/lib/english-unit/client/provider";
import type { TeacherClassView, TeacherStudentRow } from "@/lib/english-unit/types";
import { Button, Card, Dialog, Field, TextInput, focusInView } from "@/components/english-unit/ui/ui";
import { CheckField, ConfirmDialog, GONE_REFUSALS, TEACHER_VIEWS, TeacherError, useClassWords, useRefusalText, useStaleFollowUp } from "./parts";
import styles from "./teacher.module.css";

/** What a change says on the page when it is done; `focus` when the control that made it is gone. */
export type Tell = (text: string, options?: { tone?: "info" | "error"; focus?: boolean }) => void;

interface StudentDialogProps {
  open: boolean;
  classId: string;
  student: TeacherStudentRow;
  onClose(): void;
  onDone(text: string, focus: boolean): void;
  onGone(error: EuClientError): void;
  refresh(): Promise<void>;
}

/* ------------------------------ accommodations ------------------------------ */

/**
 * Extra time is named in every call, as the server requires: a save that
 * left it out must never take a student's extra time away.
 */
export function AccommodationsDialog({ open, student, onClose, onDone, onGone, refresh }: StudentDialogProps) {
  const t = useTranslations("euTeacher.accommodations");
  const common = useTranslations("euTeacher");
  const words = useClassWords();
  const refusal = useRefusalText();
  const save = useEuAction("teacher.accommodation_set", {
    invalidates: TEACHER_VIEWS,
  });
  useStaleFollowUp(save.error, onGone, refresh);
  const name = words.name(student.name);
  const [extraOn, setExtraOn] = useState(student.extra_time_percent !== null);
  const [extra, setExtra] = useState(String(student.extra_time_percent ?? 25));
  const [questionText, setQuestionText] = useState(student.question_text);
  const [captions, setCaptions] = useState(student.clip_captions);
  const [problem, setProblem] = useState<string | null>(null);
  const id = useId();
  const formId = `${id}-form`;
  const percentId = `${id}-percent`;

  const percentRefused = save.error && save.error.code.startsWith("extra_time_percent") ? refusal(save.error) : null;
  const percentProblem = problem ?? percentRefused;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (save.pending) return;
    let percent: number | null = null;
    if (extraOn) {
      const value = extra.trim();
      const number = Number(value);
      if (!/^\d{1,3}$/.test(value) || number < 1 || number > 100) {
        setProblem(t("extraBad"));
        focusInView(document.getElementById(percentId));
        return;
      }
      percent = number;
    }
    setProblem(null);
    const out = await save.run({
      student_id: student.student_id,
      extra_time_percent: percent,
      question_text: questionText,
      clip_captions: captions,
    });
    if (out) onDone(t("saved", { name }), false);
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t("title", { name })}
      closeLabel={common("close")}
      describedBy={`${id}-intro`}
      footer={
        <>
          <Button type="submit" form={formId} pending={save.pending}>
            {t("save")}
          </Button>
          <Button tone="quiet" onClick={onClose}>
            {common("cancel")}
          </Button>
        </>
      }
    >
      <form id={formId} className={styles.dialogForm} onSubmit={(event) => void submit(event)} noValidate>
        <p id={`${id}-intro`}>{t("intro")}</p>
        <CheckField
          label={t("extra")}
          checked={extraOn}
          onChange={(checked) => {
            setExtraOn(checked);
            setProblem(null);
            if (percentRefused) save.reset();
          }}
        />
        {extraOn ? (
          <Field label={t("extraPercent")} hint={t("extraHint")} error={percentProblem ?? undefined} htmlFor={percentId}>
            <span className={styles.percent}>
              <TextInput
                id={percentId}
                inputMode="numeric"
                autoComplete="off"
                maxLength={3}
                value={extra}
                aria-invalid={percentProblem ? true : undefined}
                aria-describedby={percentProblem ? `${percentId}-hint ${percentId}-error` : `${percentId}-hint`}
                onChange={(event) => {
                  setExtra(event.target.value);
                  setProblem(null);
                  if (percentRefused) save.reset();
                }}
              />
              <span aria-hidden>%</span>
            </span>
          </Field>
        ) : null}
        <CheckField label={t("text")} hint={t("textHint")} checked={questionText} onChange={setQuestionText} />
        <CheckField label={t("captions")} hint={t("captionsHint")} checked={captions} onChange={setCaptions} />
        {save.error && !percentRefused && !GONE_REFUSALS.has(save.error.code) ? <TeacherError error={save.error} /> : null}
      </form>
    </Dialog>
  );
}

/* ------------------------------ her place in the class ------------------------------ */

export function RemoveDialog({ open, classId, student, onClose, onDone, onGone, refresh }: StudentDialogProps) {
  const t = useTranslations("euTeacher.remove");
  const words = useClassWords();
  const remove = useEuAction("teacher.member_remove", {
    invalidates: TEACHER_VIEWS,
  });
  useStaleFollowUp(remove.error, onGone, refresh);
  const name = words.name(student.name);
  return (
    <ConfirmDialog
      open={open}
      title={t("title", { name })}
      confirm={t("confirm")}
      pending={remove.pending}
      error={remove.error && !GONE_REFUSALS.has(remove.error.code) ? remove.error : null}
      onClose={onClose}
      onConfirm={() => {
        void remove.run({ class_id: classId, student_id: student.student_id }).then((out) => {
          // Her row leaves the list: the page's message takes the focus her button had.
          if (out) onDone(t("done", { name }), true);
        });
      }}
    >
      <p>{t("body")}</p>
    </ConfirmDialog>
  );
}

/* ------------------------------ consent ------------------------------ */

export function WithdrawDialog({ open, student, onClose, onDone, onGone, refresh }: StudentDialogProps) {
  const t = useTranslations("euTeacher.withdraw");
  const words = useClassWords();
  const withdraw = useEuAction("teacher.consent_withdraw", {
    invalidates: TEACHER_VIEWS,
  });
  useStaleFollowUp(withdraw.error, onGone, refresh);
  const name = words.name(student.name);
  return (
    <ConfirmDialog
      open={open}
      title={t("title", { name })}
      confirm={t("confirm")}
      pending={withdraw.pending}
      error={withdraw.error && !GONE_REFUSALS.has(withdraw.error.code) ? withdraw.error : null}
      onClose={onClose}
      onConfirm={() => {
        void withdraw.run({ student_id: student.student_id }).then((out) => {
          // The button that withdrew it is gone once the consent is: the message takes the focus.
          if (out) onDone(t("done", { name }), true);
        });
      }}
    >
      <p>{t("body")}</p>
    </ConfirmDialog>
  );
}

/**
 * The school's consent, recorded for the students the teacher selects, with
 * the school's own reference to where the parents' consent is kept. The
 * server records nothing over a "no" of a student or a parent; the answer
 * says how many were recorded, and the page says why the others were not.
 */
export function ConsentPanel({ view, tell, refresh }: { view: TeacherClassView; tell: Tell; refresh(): Promise<void> }) {
  const t = useTranslations("euTeacher.consent");
  const refusal = useRefusalText();
  const total = view.students.length;
  const granted = view.students.filter((row) => row.ai_consent === "granted").length;
  const eligible = view.students.filter((row) => row.ai_consent !== "granted");
  const [dialog, setDialog] = useState<{ n: number; open: boolean } | null>(null);
  const id = useId();
  const hide = useCallback(() => setDialog((current) => (current ? { ...current, open: false } : current)), [setDialog]);
  const onGone = useCallback(
    (error: EuClientError) => {
      hide();
      tell(refusal(error), { focus: true });
      void refresh();
    },
    [hide, refusal, refresh, tell],
  );
  return (
    <Card as="section" className={styles.panel} aria-labelledby={`${id}-title`}>
      <h2 className={styles.panelTitle} id={`${id}-title`}>
        {t("title")}
      </h2>
      <p>
        <strong>{t("count", { granted, total })}</strong>
      </p>
      <p className={styles.hint}>{t("without")}</p>
      <p className={styles.hint}>{t("with")}</p>
      {eligible.length > 0 ? (
        <div className={styles.actions}>
          <Button tone="secondary" onClick={() => setDialog((current) => ({ n: (current?.n ?? 0) + 1, open: true }))}>
            {t("action")}
          </Button>
        </div>
      ) : (
        <p className={styles.muted}>{t("all")}</p>
      )}
      {dialog ? (
        <ConsentDialog
          key={dialog.n}
          open={dialog.open}
          classId={view.class.id}
          students={eligible}
          onClose={hide}
          onGone={onGone}
          refresh={refresh}
          onDone={(text) => {
            hide();
            tell(text, { focus: true });
          }}
        />
      ) : null}
    </Card>
  );
}

function ConsentDialog({
  open,
  classId,
  students,
  onClose,
  onDone,
  onGone,
  refresh,
}: {
  open: boolean;
  classId: string;
  students: readonly TeacherStudentRow[];
  onClose(): void;
  onDone(text: string): void;
  onGone(error: EuClientError): void;
  refresh(): Promise<void>;
}) {
  const t = useTranslations("euTeacher.consent");
  const common = useTranslations("euTeacher");
  const words = useClassWords();
  const refusal = useRefusalText();
  const record = useEuAction("teacher.consent_record", {
    invalidates: TEACHER_VIEWS,
  });
  useStaleFollowUp(record.error, onGone, refresh);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [reference, setReference] = useState("");
  const [attested, setAttested] = useState(false);
  const [problems, setProblems] = useState<{
    students?: string;
    reference?: string;
    attest?: string;
  }>({});
  const id = useId();
  const formId = `${id}-form`;
  const referenceId = `${id}-reference`;
  const studentsRef = useRef<HTMLFieldSetElement>(null);
  const attestRef = useRef<HTMLDivElement>(null);

  const referenceRefused = record.error && record.error.code.startsWith("reference_") ? refusal(record.error) : undefined;
  const referenceProblem = problems.reference ?? referenceRefused;

  function toggle(studentId: string, on: boolean) {
    setPicked((current) => {
      const next = new Set(current);
      if (on) next.add(studentId);
      else next.delete(studentId);
      return next;
    });
    setProblems((current) => ({ ...current, students: undefined }));
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (record.pending) return;
    // Only students still listed: one the page lost since the dialog opened is not sent.
    const ids = students.map((row) => row.student_id).filter((studentId) => picked.has(studentId));
    const found: typeof problems = {};
    if (ids.length === 0) found.students = t("pickOne");
    if (reference.trim().length < 3) found.reference = t("referenceShort");
    if (!attested) found.attest = t("attestMissing");
    setProblems(found);
    if (found.students) {
      focusInView(studentsRef.current?.querySelector<HTMLInputElement>("input"));
      return;
    }
    if (found.reference) {
      focusInView(document.getElementById(referenceId));
      return;
    }
    if (found.attest) {
      focusInView(attestRef.current?.querySelector<HTMLInputElement>("input"));
      return;
    }
    const out = await record.run({
      class_id: classId,
      student_ids: ids,
      reference: reference.trim(),
    });
    if (!out) return;
    const skipped = ids.length - out.recorded;
    onDone(skipped > 0 ? `${t("recorded", { count: out.recorded })} ${t("skipped", { count: skipped })}` : t("recorded", { count: out.recorded }));
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t("dialogTitle")}
      closeLabel={common("close")}
      describedBy={`${id}-intro`}
      footer={
        <>
          <Button type="submit" form={formId} pending={record.pending}>
            {t("confirm")}
          </Button>
          <Button tone="quiet" onClick={onClose}>
            {common("cancel")}
          </Button>
        </>
      }
    >
      <form id={formId} className={styles.dialogForm} onSubmit={(event) => void submit(event)} noValidate>
        <p id={`${id}-intro`}>{t("intro")}</p>
        <fieldset className={styles.checks} ref={studentsRef} aria-describedby={problems.students ? `${id}-students-error` : undefined}>
          <legend className={styles.checksLegend}>{t("students")}</legend>
          <div className={styles.actions}>
            <Button size="small" tone="quiet" onClick={() => setPicked(new Set(students.map((row) => row.student_id)))}>
              {t("selectAll")}
            </Button>
            <Button size="small" tone="quiet" onClick={() => setPicked(new Set())}>
              {t("selectNone")}
            </Button>
          </div>
          <div className={styles.studentChecks}>
            {students.map((row) => (
              <label key={row.student_id} className={styles.check}>
                <input type="checkbox" checked={picked.has(row.student_id)} onChange={(event) => toggle(row.student_id, event.target.checked)} />
                <span>
                  <span dir="auto">{words.name(row.name)}</span>
                  {row.ai_consent === "withdrawn" ? <span className={styles.note}>{` (${t("withdrawnBefore")})`}</span> : null}
                </span>
              </label>
            ))}
          </div>
          {problems.students ? (
            <p className={styles.choiceError} id={`${id}-students-error`} role="alert">
              {problems.students}
            </p>
          ) : null}
        </fieldset>
        <Field label={t("reference")} hint={t("referenceHint")} error={referenceProblem} htmlFor={referenceId}>
          <TextInput
            id={referenceId}
            value={reference}
            maxLength={200}
            autoComplete="off"
            dir="auto"
            aria-invalid={referenceProblem ? true : undefined}
            aria-describedby={referenceProblem ? `${referenceId}-hint ${referenceId}-error` : `${referenceId}-hint`}
            onChange={(event) => {
              setReference(event.target.value);
              setProblems((current) => ({ ...current, reference: undefined }));
              if (referenceRefused) record.reset();
            }}
          />
        </Field>
        <div ref={attestRef}>
          <CheckField
            label={t("attest")}
            error={problems.attest}
            checked={attested}
            onChange={(checked) => {
              setAttested(checked);
              setProblems((current) => ({ ...current, attest: undefined }));
            }}
          />
        </div>
        {record.error && !referenceRefused && !GONE_REFUSALS.has(record.error.code) ? <TeacherError error={record.error} /> : null}
      </form>
    </Dialog>
  );
}

/* ------------------------------ the class itself ------------------------------ */

/**
 * The class's name, its join code and its status. A new code replaces the
 * old one at once and is shown once, on this page (`onCode`).
 */
export function SettingsPanel({ view, tell, refresh, onCode }: { view: TeacherClassView; tell: Tell; refresh(): Promise<void>; onCode(code: string): void }) {
  const t = useTranslations("euTeacher.settings");
  const create = useTranslations("euTeacher.create");
  const refusal = useRefusalText();
  const klass = view.class;
  const active = klass.status === "active";
  const id = useId();
  const nameId = `${id}-name`;

  const rename = useEuAction("teacher.class_update", {
    invalidates: TEACHER_VIEWS,
  });
  const status = useEuAction("teacher.class_update", {
    invalidates: TEACHER_VIEWS,
  });
  const code = useEuAction("teacher.class_code_reset", {
    invalidates: TEACHER_VIEWS,
  });
  const [name, setName] = useState(klass.name);
  const [nameProblem, setNameProblem] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{
    kind: "code" | "archive";
    n: number;
    open: boolean;
  } | null>(null);

  const hide = useCallback(() => setDialog((current) => (current ? { ...current, open: false } : current)), []);
  const onGone = useCallback(
    (error: EuClientError) => {
      hide();
      tell(refusal(error), { focus: true });
      void refresh();
    },
    [hide, refusal, refresh, tell],
  );
  useStaleFollowUp(rename.error, onGone, refresh);
  useStaleFollowUp(status.error, onGone, refresh);
  useStaleFollowUp(code.error, onGone, refresh);

  const renameRefused = rename.error && rename.error.code.startsWith("name_") ? refusal(rename.error) : null;
  const shownNameProblem = nameProblem ?? renameRefused;

  function open(kind: "code" | "archive") {
    code.reset();
    status.reset();
    setDialog((current) => ({ kind, n: (current?.n ?? 0) + 1, open: true }));
  }

  // A code made in the dialog waits for the dialog to close and give focus back to its opener: then it is
  // shown, and its panel takes the focus.
  const madeCode = useRef<string | null>(null);

  /** A refusal said in a dialog leaves with it: it is not said again under the block. */
  function closeDialog() {
    hide();
    code.reset();
    status.reset();
    const made = madeCode.current;
    madeCode.current = null;
    if (made) onCode(made);
  }

  async function saveName(event: FormEvent) {
    event.preventDefault();
    if (rename.pending) return;
    const next = name.trim();
    if (!next) {
      setNameProblem(create("nameMissing"));
      focusInView(document.getElementById(nameId));
      return;
    }
    setNameProblem(null);
    if (next === klass.name) return;
    const out = await rename.run({ class_id: klass.id, name: next });
    if (out) tell(t("renamed"));
  }

  async function makeCode(inDialog: boolean) {
    const out = await code.run({ class_id: klass.id });
    if (!out) return;
    if (!inDialog) {
      onCode(out.join_code);
      return;
    }
    madeCode.current = out.join_code;
    hide();
  }

  async function setStatus(next: "active" | "archived") {
    const out = await status.run({ class_id: klass.id, status: next });
    if (!out) return;
    hide();
    // The block that held the button changes with the status: the message takes the focus.
    tell(next === "archived" ? t("archived") : t("restored"), { focus: true });
  }

  return (
    <Card as="section" className={styles.panel} aria-labelledby={`${id}-title`}>
      <h2 className={styles.panelTitle} id={`${id}-title`}>
        {t("title")}
      </h2>

      <form className={styles.inlineForm} onSubmit={(event) => void saveName(event)} noValidate>
        <Field label={t("name")} error={shownNameProblem ?? undefined} htmlFor={nameId}>
          <TextInput
            id={nameId}
            value={name}
            maxLength={80}
            autoComplete="off"
            dir="auto"
            aria-invalid={shownNameProblem ? true : undefined}
            aria-describedby={shownNameProblem ? `${nameId}-error` : undefined}
            onChange={(event) => {
              setName(event.target.value);
              setNameProblem(null);
              if (renameRefused) rename.reset();
            }}
          />
        </Field>
        {rename.error && !renameRefused && !GONE_REFUSALS.has(rename.error.code) ? <TeacherError error={rename.error} /> : null}
        <div className={styles.actions}>
          <Button type="submit" tone="secondary" pending={rename.pending}>
            {t("saveName")}
          </Button>
        </div>
      </form>

      {active ? (
        <div className={styles.settingsBlock}>
          <h3 className={styles.subTitle}>{t("codeTitle")}</h3>
          <p className={styles.hint}>{klass.has_join_code ? t("codeActive") : t("codeNone")}</p>
          {/* Without a code there is nothing to replace: it is made at once. */}
          {code.error && !dialog?.open && !GONE_REFUSALS.has(code.error.code) ? <TeacherError error={code.error} /> : null}
          <div className={styles.actions}>
            {klass.has_join_code ? (
              <Button tone="secondary" onClick={() => open("code")}>
                {t("codeReset")}
              </Button>
            ) : (
              <Button tone="secondary" pending={code.pending} onClick={() => void makeCode(false)}>
                {t("codeMake")}
              </Button>
            )}
          </div>
        </div>
      ) : null}

      <div className={styles.settingsBlock}>
        <h3 className={styles.subTitle}>{t("archiveTitle")}</h3>
        <p className={styles.hint}>{active ? t("archiveBody") : t("archivedBody")}</p>
        {status.error && !dialog?.open && !GONE_REFUSALS.has(status.error.code) ? <TeacherError error={status.error} /> : null}
        <div className={styles.actions}>
          {active ? (
            <Button tone="quiet" onClick={() => open("archive")}>
              {t("archive")}
            </Button>
          ) : (
            <Button tone="secondary" pending={status.pending} onClick={() => void setStatus("active")}>
              {t("restore")}
            </Button>
          )}
        </div>
      </div>

      {dialog?.kind === "code" ? (
        <ConfirmDialog
          key={dialog.n}
          open={dialog.open}
          title={t("codeConfirmTitle")}
          confirm={t("codeConfirm")}
          pending={code.pending}
          error={code.error && !GONE_REFUSALS.has(code.error.code) ? code.error : null}
          onClose={closeDialog}
          onConfirm={() => void makeCode(true)}
        >
          <p>{t("codeConfirmBody")}</p>
        </ConfirmDialog>
      ) : null}
      {dialog?.kind === "archive" ? (
        <ConfirmDialog
          key={dialog.n}
          open={dialog.open}
          title={t("archiveConfirmTitle")}
          confirm={t("archiveConfirm")}
          pending={status.pending}
          error={status.error && !GONE_REFUSALS.has(status.error.code) ? status.error : null}
          onClose={closeDialog}
          onConfirm={() => void setStatus("archived")}
        >
          <p>{t("archiveConfirmBody")}</p>
        </ConfirmDialog>
      ) : null}
    </Card>
  );
}
