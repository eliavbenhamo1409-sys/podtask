"use client";

/**
 * A teacher's decision on the assessment in force, and a new run of the
 * assessment (spec §20: she updates a score with a documented reason; the
 * system's original score is never deleted; the official weights are not
 * hers to change).
 *
 * What she may decide follows from the answer as it is: a scored assessment
 * is approved, changed or returned; one without a score is assessed by her
 * or returned; with no recording nothing is graded by listening; an answer
 * of learning mode is never scored. She sends grades and facts. The score
 * is the engine's answer (`review/decide.ts`), shown as it comes back: no
 * number is computed here.
 */
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import type { EuClientError } from "@/lib/english-unit/client/errors";
import { useEuAction } from "@/lib/english-unit/client/provider";
import type { CriterionKey, EuEvaluationRow, ResponseResult, ReviewDecideInput, TeacherResponseView, ZeroConditionKey } from "@/lib/english-unit/types";
import { Button, Card, Choices, En, Field, Notice, TextArea, TextInput, focusInView } from "@/components/english-unit/ui/ui";
import { CheckField, ConfirmDialog, STALE_REFUSALS, TEACHER_VIEWS, TeacherError } from "./parts";
import { useReviewWords } from "./review-words";
import styles from "./teacher.module.css";

/** The engine's shortest reason (`REVIEW_REASON_MIN` in review/decide.ts). The server checks it again. */
const REASON_MIN = 10;
/** The engine's bound on a length a teacher states (`STATED_LENGTH_MAX_SECONDS`). Not a rule of the exam. */
const LENGTH_MAX_SECONDS = 3600;

type Decision = ReviewDecideInput["decision"];
type ZeroChoice = "confirm" | "reject";

interface Problems {
  decision?: string;
  grades?: Partial<Record<CriterionKey, string>>;
  questions?: string;
  length?: string;
  zero?: Partial<Record<ZeroConditionKey, string>>;
  reason?: string;
  /** Said under the button: nothing in the form is wrong, the form just changes nothing. */
  form?: string;
}

/** A refusal that says the page no longer shows the answer as it is, handled once: the page says it and reads the answer again. */
function useStaleRefusal(error: EuClientError | null, onStale: (error: EuClientError) => void): boolean {
  const handled = useRef<EuClientError | null>(null);
  const stale = error !== null && STALE_REFUSALS.has(error.code);
  useEffect(() => {
    if (!error || !stale || handled.current === error) return;
    handled.current = error;
    onStale(error);
  }, [error, onStale, stale]);
  return stale;
}

function Panel({ title, id, children }: { title: string; id: string; children: ReactNode }) {
  return (
    <Card as="section" className={styles.panel} aria-labelledby={id}>
      <h2 className={styles.panelTitle} id={id}>
        {title}
      </h2>
      {children}
    </Card>
  );
}

/* ------------------------------ the decision ------------------------------ */

export function DecisionPanel({ view, busy, onSaved, onStale }: { view: TeacherResponseView; busy: boolean; onSaved(inForce: ResponseResult | null): void; onStale(error: EuClientError): void }) {
  const t = useTranslations("euTeacher.review.decide");
  const evaluation = view.evaluation;
  let blocked: string | null = null;
  if (view.session.mode === "learning") blocked = t("learning");
  else if (view.response.status === "open") blocked = t("notSubmitted");
  else if (view.response.status === "evaluating") blocked = t("evaluating");
  else if (!evaluation) blocked = t("noEvaluation");
  if (blocked !== null || !evaluation) {
    return (
      <Panel title={t("title")} id="eu-review-decide">
        <p className={styles.muted}>{blocked}</p>
      </Panel>
    );
  }
  return <DecisionForm view={view} evaluation={evaluation} busy={busy} onSaved={onSaved} onStale={onStale} />;
}

function DecisionForm({ view, evaluation, busy, onSaved, onStale }: { view: TeacherResponseView; evaluation: EuEvaluationRow; busy: boolean; onSaved(inForce: ResponseResult | null): void; onStale(error: EuClientError): void }) {
  const t = useTranslations("euTeacher.review.decide");
  const words = useReviewWords();
  const id = useId();
  const keys = view.rubric.criteria.map((criterion) => criterion.key);
  const weights = new Map(view.rubric.criteria.map((criterion) => [criterion.key, criterion.weight]));
  const hasScore = evaluation.score.status === "scored" || evaluation.score.status === "zero";
  const recorded = view.recordings.length > 0;
  const options: Decision[] = hasScore ? (recorded ? ["approved", "adjusted", "returned"] : ["approved", "returned"]) : recorded ? ["assessed", "returned"] : ["returned"];
  const systemGrades = new Map<CriterionKey, number | null>(keys.map((key) => [key, evaluation.score.criteria[key]?.score ?? null]));
  const system = (key: CriterionKey): number | null => systemGrades.get(key) ?? null;
  const systemQuestions = evaluation.coverage?.questions_answered ?? null;
  const measured = evaluation.audio.answer_seconds;
  const proposed = evaluation.proposed_zero;
  const more = view.rubric.zero_conditions.filter((condition) => !proposed.includes(condition));
  const questionCount = view.set.questions.length;

  const decide = useEuAction("teacher.review_decide", { invalidates: TEACHER_VIEWS });
  const stale = useStaleRefusal(decide.error, onStale);
  const [decision, setDecision] = useState<Decision | null>(options.length === 1 ? options[0] : null);
  // A change starts from the system's grades; an assessment of her own starts empty.
  const [grades, setGrades] = useState<Record<string, string>>(() => Object.fromEntries(keys.map((key) => [key, hasScore && system(key) !== null ? String(system(key)) : ""])));
  const [questions, setQuestions] = useState<number | null>(systemQuestions);
  const [length, setLength] = useState("");
  const [zeroChoice, setZeroChoice] = useState<Partial<Record<ZeroConditionKey, ZeroChoice>>>({});
  const [extraZero, setExtraZero] = useState<ZeroConditionKey[]>([]);
  const [reason, setReason] = useState("");
  const [problems, setProblems] = useState<Problems>({});

  const grading = decision === "adjusted" || decision === "assessed";
  const reasonNeeded = decision === "adjusted" || decision === "returned";
  const confirmed = [...proposed.filter((condition) => zeroChoice[condition] === "confirm"), ...extraZero];
  const zeroing = confirmed.length > 0;
  const field = (name: string) => `${id}-${name}`;

  function check(): { input: ReviewDecideInput | null; found: Problems; first: string | null } {
    const found: Problems = {};
    let first: string | null = null;
    const note = (target: string) => {
      if (first === null) first = target;
    };
    if (decision === null) {
      found.decision = t("choose");
      note(field("decision"));
      return { input: null, found, first };
    }
    const input: ReviewDecideInput = { response_id: view.response.id, evaluation_id: evaluation.id, decision };
    const trimmed = reason.trim();

    if (grading) {
      const parsed = new Map<CriterionKey, number | null>();
      const gradeProblems: Partial<Record<CriterionKey, string>> = {};
      for (const key of keys) {
        const raw = (grades[key] ?? "").trim();
        if (raw === "") parsed.set(key, null);
        else if (/^\d{1,3}$/.test(raw) && Number(raw) <= 100) parsed.set(key, Number(raw));
        else {
          gradeProblems[key] = t("gradeError");
          note(field(`grade-${key}`));
        }
      }
      const given = (key: CriterionKey): number | null => parsed.get(key) ?? null;
      const complete = keys.every((key) => given(key) !== null);
      const gradesChanged = keys.some((key) => given(key) !== system(key));
      const lengthRaw = length.trim();
      const lengthValue = lengthRaw === "" ? null : Number(lengthRaw.replace(",", "."));
      if (lengthValue !== null && (!Number.isFinite(lengthValue) || lengthValue < 0 || lengthValue > LENGTH_MAX_SECONDS)) {
        found.length = t("lengthError");
      }
      const zeroProblems: Partial<Record<ZeroConditionKey, string>> = {};
      for (const condition of proposed) if (!zeroChoice[condition]) zeroProblems[condition] = t("zeroError");

      if (decision === "assessed" && !zeroing) {
        if (!complete && Object.keys(gradeProblems).length === 0) {
          for (const key of keys) if (given(key) === null) gradeProblems[key] = t("gradesMissing");
        }
        if (questions === null) found.questions = t("questionsError");
        if (measured === null && lengthValue === null && !found.length) found.length = t("lengthNeeded");
      }
      if (decision === "adjusted" && gradesChanged && !complete && Object.keys(gradeProblems).length === 0) {
        for (const key of keys) if (given(key) === null) gradeProblems[key] = t("gradesMissing");
      }
      for (const key of keys) if (gradeProblems[key]) note(field(`grade-${key}`));
      if (found.questions) note(field("questions"));
      if (found.length) note(field("length"));
      for (const condition of proposed) if (zeroProblems[condition]) note(field(`zero-${condition}`));
      if (Object.keys(gradeProblems).length > 0) found.grades = gradeProblems;
      if (Object.keys(zeroProblems).length > 0) found.zero = zeroProblems;

      const rejected = proposed.filter((condition) => zeroChoice[condition] === "reject");
      const facts: NonNullable<ReviewDecideInput["facts"]> = {};
      const questionsChanged = questions !== systemQuestions;
      if (questions !== null && (decision === "assessed" || questionsChanged)) facts.questions_answered = questions;
      if (lengthValue !== null && !found.length) facts.length_seconds = lengthValue;
      if (confirmed.length > 0) facts.confirmed_zero = confirmed;
      if (rejected.length > 0) facts.rejected_zero = rejected;
      if (Object.keys(facts).length > 0) input.facts = facts;
      if (complete && (decision === "assessed" || gradesChanged)) {
        input.criteria = Object.fromEntries(keys.map((key) => [key, given(key) ?? 0])) as Record<CriterionKey, number>;
      }
      if (decision === "adjusted" && !gradesChanged && !questionsChanged && lengthValue === null && confirmed.length === 0 && rejected.length === 0) {
        found.form = t("noChange");
      }
    }

    if (reasonNeeded && trimmed.length < REASON_MIN) {
      found.reason = t("reasonError");
      note(field("reason"));
    }
    if (trimmed) input.reason = trimmed;
    const wrong = Object.keys(found).length > 0;
    return { input: wrong ? null : input, found, first };
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (decide.pending || busy) return;
    const { input, found, first } = check();
    setProblems(found);
    if (!input) {
      if (first) focusIn(first);
      return;
    }
    const out = await decide.run(input);
    if (out) onSaved(out.in_force);
  }

  const gradeDescribed = (key: CriterionKey) => (problems.grades?.[key] ? `${field(`grade-${key}`)}-hint ${field(`grade-${key}`)}-error` : `${field(`grade-${key}`)}-hint`);

  return (
    <Card as="section" className={styles.panel} aria-labelledby={field("title")}>
      <h2 className={styles.panelTitle} id={field("title")}>
        {t("title")}
      </h2>
      <p className={styles.hint} id={field("intro")}>
        {t("intro")}
      </p>
      {!recorded ? <p className={styles.hint}>{hasScore ? t("noRecordingScored") : t("noRecordingUnscored")}</p> : null}
      <form className={styles.form} onSubmit={(event) => void submit(event)} noValidate>
        <fieldset className={styles.checks} id={field("decision")} aria-describedby={problems.decision ? field("decision-error") : undefined}>
          <legend className={styles.checksLegend}>{t("legend")}</legend>
          {options.map((option) => (
            <div key={option} className={styles.checkItem}>
              <label className={styles.check}>
                <input
                  type="radio"
                  name={field("decision-choice")}
                  value={option}
                  checked={decision === option}
                  aria-describedby={field(`decision-${option}-hint`)}
                  onChange={() => {
                    setDecision(option);
                    setProblems({});
                    decide.reset();
                  }}
                />
                <span>{t(`option.${option}.label`)}</span>
              </label>
              <p className={styles.checkHint} id={field(`decision-${option}-hint`)}>
                {t(`option.${option}.hint`)}
              </p>
            </div>
          ))}
          {problems.decision ? (
            <p className={styles.choiceError} id={field("decision-error")}>
              {problems.decision}
            </p>
          ) : null}
        </fieldset>

        {grading ? (
          <>
            {proposed.length > 0 ? (
              <fieldset className={styles.checks}>
                <legend className={styles.checksLegend}>{t("zeroProposed")}</legend>
                {proposed.map((condition) => (
                  <div key={condition} id={field(`zero-${condition}`)}>
                    <Choices<ZeroChoice>
                      legend={words.zero(condition)}
                      describedBy={problems.zero?.[condition] ? field(`zero-${condition}-error`) : undefined}
                      options={[
                        { value: "confirm", label: t("zeroConfirm") },
                        { value: "reject", label: t("zeroReject") },
                      ]}
                      value={zeroChoice[condition] ?? null}
                      onChange={(next) => setZeroChoice((current) => ({ ...current, [condition]: next }))}
                    />
                    {problems.zero?.[condition] ? (
                      <p className={styles.choiceError} id={field(`zero-${condition}-error`)}>
                        {problems.zero[condition]}
                      </p>
                    ) : null}
                  </div>
                ))}
              </fieldset>
            ) : null}

            <fieldset className={styles.checks}>
              <legend className={styles.checksLegend}>{t("grades")}</legend>
              <div className={styles.gradeGrid}>
                {keys.map((key) => {
                  const own = system(key);
                  const gradeId = field(`grade-${key}`);
                  return (
                    <Field
                      key={key}
                      htmlFor={gradeId}
                      alert={false}
                      label={<En>{words.criterion(key)}</En>}
                      hint={own !== null ? t("gradeHint", { weight: weights.get(key) ?? 0, system: own }) : t("gradeHintNone", { weight: weights.get(key) ?? 0 })}
                      error={problems.grades?.[key]}
                    >
                      <TextInput
                        id={gradeId}
                        className={styles.gradeInput}
                        inputMode="numeric"
                        autoComplete="off"
                        maxLength={3}
                        value={grades[key] ?? ""}
                        aria-invalid={problems.grades?.[key] ? true : undefined}
                        aria-describedby={gradeDescribed(key)}
                        onChange={(event) => setGrades((current) => ({ ...current, [key]: event.target.value }))}
                      />
                    </Field>
                  );
                })}
              </div>
            </fieldset>

            <div id={field("questions")}>
              <Choices<number>
                legend={t("questions")}
                describedBy={problems.questions ? `${field("questions-hint")} ${field("questions-error")}` : field("questions-hint")}
                options={Array.from({ length: questionCount + 1 }, (_, n) => ({ value: n, label: t("questionsCount", { count: n }) }))}
                value={questions}
                onChange={setQuestions}
              />
              <p className={styles.hint} id={field("questions-hint")}>
                {systemQuestions === null ? t("questionsHintNone") : t("questionsHint", { count: systemQuestions })}
              </p>
              {problems.questions ? (
                <p className={styles.choiceError} id={field("questions-error")}>
                  {problems.questions}
                </p>
              ) : null}
            </div>

            <Field htmlFor={field("length")} alert={false} label={t("length")} hint={measured === null ? t("lengthHint") : t("lengthMeasured", { seconds: words.precise(measured) })} error={problems.length}>
              <TextInput
                id={field("length")}
                className={styles.gradeInput}
                inputMode="decimal"
                autoComplete="off"
                maxLength={7}
                value={length}
                aria-invalid={problems.length ? true : undefined}
                aria-describedby={problems.length ? `${field("length")}-hint ${field("length")}-error` : `${field("length")}-hint`}
                onChange={(event) => setLength(event.target.value)}
              />
            </Field>

            {more.length > 0 ? (
              <fieldset className={styles.checks} aria-describedby={field("zero-more-hint")}>
                <legend className={styles.checksLegend}>{t("zeroMore")}</legend>
                <p className={styles.hint} id={field("zero-more-hint")}>
                  {t("zeroMoreHint")}
                </p>
                {more.map((condition) => (
                  <CheckField
                    key={condition}
                    label={words.zero(condition)}
                    checked={extraZero.includes(condition)}
                    onChange={(checked) => setExtraZero((current) => (checked ? [...current, condition] : current.filter((c) => c !== condition)))}
                  />
                ))}
              </fieldset>
            ) : null}
          </>
        ) : null}

        {decision !== null ? (
          <Field htmlFor={field("reason")} alert={false} label={t("reason")} hint={reasonNeeded ? t("reasonNeeded") : t("reasonOptional")} error={problems.reason}>
            <TextArea
              id={field("reason")}
              rows={3}
              maxLength={2000}
              dir="auto"
              value={reason}
              aria-invalid={problems.reason ? true : undefined}
              aria-describedby={problems.reason ? `${field("reason")}-hint ${field("reason")}-error` : `${field("reason")}-hint`}
              onChange={(event) => setReason(event.target.value)}
            />
          </Field>
        ) : null}

        {problems.form ? (
          <p className={styles.choiceError} role="alert">
            {problems.form}
          </p>
        ) : null}
        {decide.error && !stale ? <TeacherError error={decide.error} /> : null}
        <div className={styles.actions}>
          <Button type="submit" size="large" pending={decide.pending || busy}>
            {t("submit")}
          </Button>
        </div>
      </form>
    </Card>
  );
}

/** Focus on the first wrong field: the element itself, or the first input of its group. */
function focusIn(id: string): void {
  const target = document.getElementById(id);
  if (!target) return;
  focusInView(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement ? target : target.querySelector<HTMLInputElement>("input"));
}

/* ------------------------------ a new run ------------------------------ */

export type RerunStatus = "evaluated" | "busy" | "skipped";

/**
 * Runs the assessment of this answer: the first time (it never ran, or a run
 * died), or again, replacing the assessment in force. Again asks first, and
 * says that the earlier assessment and every decision stay in the history.
 * Offered only when the server says a run would do something (`can_rerun`).
 */
export function RerunPanel({ view, onDone, onStale }: { view: TeacherResponseView; onDone(status: RerunStatus): void; onStale(error: EuClientError): void }) {
  const t = useTranslations("euTeacher.review.rerun");
  const rerun = useEuAction("teacher.evaluation_rerun", { invalidates: TEACHER_VIEWS });
  const [asking, setAsking] = useState(false);
  // An answer that changed under the dialog: it closes, and the page says why and reads the answer again.
  const stale = useStaleRefusal(rerun.error, (error) => {
    setAsking(false);
    onStale(error);
  });
  if (!view.can_rerun) return null;
  const again = view.evaluation !== null;

  async function run() {
    const out = await rerun.run({ response_id: view.response.id });
    if (!out) return;
    setAsking(false);
    onDone(out.status);
  }

  return (
    <Panel title={t("title")} id="eu-review-rerun">
      <p className={styles.hint}>{again ? t("againBody") : t("firstBody")}</p>
      {!again && rerun.error && !stale ? <TeacherError error={rerun.error} /> : null}
      <div className={styles.actions}>
        <Button
          tone={again ? "secondary" : "primary"}
          pending={!again && rerun.pending}
          onClick={() => {
            if (!again) void run();
            else {
              rerun.reset();
              setAsking(true);
            }
          }}
        >
          {again ? t("again") : t("first")}
        </Button>
      </div>
      {again ? (
        <ConfirmDialog open={asking} title={t("confirmTitle")} confirm={t("confirm")} pending={rerun.pending} error={stale ? null : rerun.error} onConfirm={() => void run()} onClose={() => setAsking(false)}>
          <p>{t("againBody")}</p>
        </ConfirmDialog>
      ) : null}
    </Panel>
  );
}
