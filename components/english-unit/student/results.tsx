"use client";

/**
 * A session's results, in the order a student reads them: the main result
 * and what kind of result it is, then each answer, then the four criteria
 * with what each one means. No graphs, no red, nothing about the person.
 * One action at the bottom: practise the next thing with Aria.
 *
 * An answer whose assessment has not run yet is assessed now, without
 * holding the page: the screen asks the server (`student.evaluate`) and
 * shows the answer as "being assessed" until the result is there.
 */
import { useEffect, useId, useState } from "react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { euErrorCode } from "@/lib/english-unit/client/errors";
import { useEu, useEuAction, useEuQuery, type EuPrefetched } from "@/lib/english-unit/client/provider";
import { euRoutes } from "@/lib/english-unit/client/routes";
import { useStartSession } from "@/lib/english-unit/client/use-start-session";
import type { CriterionView, ExamPart, ResponseResultView, ResultsView, UiLocale } from "@/lib/english-unit/types";
import { ArrowIcon, BackIcon } from "@/components/podtask/icons";
import { CheckBadge } from "@/components/podtask/check-badge";
import { ProblemState } from "@/components/english-unit/shell/states";
import { Button, ButtonLink, Card, En, Field, Notice, Pill, Spinner, TextArea, flipInRtl } from "@/components/english-unit/ui/ui";
import { Link } from "@/lib/i18n/navigation";
import { ResultsSkeleton } from "./skeletons";
import styles from "./student.module.css";

/** How long to wait before looking again at answers that are still being assessed, and how many times: two minutes in all, longer than a real assessment of a long answer takes. */
const POLL_MS = 4000;
const POLLS = 30;

/** Codes of a withheld total that a student needs to read (a practice is never a simulation; that needs no sentence). */
const WITHHELD_SHOWN = new Set(["part_c_not_answered", "responses_without_a_score", "content_not_approved"]);

/** Exam points as a student reads them: the engine keeps the exact value, the screen shows one decimal at most ("18.4", "25"). */
const POINTS_FORMAT = { maximumFractionDigits: 1 } as const;

export function ResultsScreen({ sessionId, initial }: { sessionId: string; initial?: Promise<EuPrefetched<"student.results_view">> }) {
  const query = useEuQuery("student.results_view", { session_id: sessionId }, { initial, staleMs: 5_000 });
  if (query.error) return <ProblemState error={query.error} onRetry={query.refresh} retrying={query.fetching} />;
  if (!query.data) return <ResultsSkeleton />;
  return <Results view={query.data} refresh={query.refresh} />;
}

function useAssessWaiting(view: ResultsView, refresh: () => Promise<void>) {
  const { call } = useEu();
  const waiting = view.responses.filter((response) => response.needs_evaluation).map((response) => response.response_id);
  const key = waiting.join(",");
  const pending = view.responses.some((response) => response.state === "pending");
  const [polls, setPolls] = useState(0);

  // Ask for the assessments that have not run, one after the other, then show what came back.
  useEffect(() => {
    if (key === "") return;
    let live = true;
    void (async () => {
      for (const id of key.split(",")) {
        try {
          await call("student.evaluate", { response_id: id });
        } catch {
          // The answer stays "being assessed"; the next visit asks again.
        }
      }
      if (live) await refresh();
    })();
    return () => {
      live = false;
    };
  }, [key, call, refresh]);

  // An answer still being assessed is looked at again a few times, whoever runs it: another tab, a
  // worker, or this page's own request. That request may outlive the effect that sent it (React runs
  // effects twice in development, and the second request finds the first one's claim and returns at
  // once), so its own refresh cannot be counted on. Looking is a read; the claim keeps the run single.
  useEffect(() => {
    if (!pending || polls >= POLLS) return;
    const timer = setTimeout(() => {
      setPolls((count) => count + 1);
      void refresh();
    }, POLL_MS);
    return () => clearTimeout(timer);
  }, [pending, polls, refresh]);
}

function Results({ view, refresh }: { view: ResultsView; refresh: () => Promise<void> }) {
  const t = useTranslations("eu.results");
  const parts = useTranslations("eu.parts");
  const format = useFormatter();
  useAssessWaiting(view, refresh);

  const header = view.session.kind === "part" && view.session.part ? t("title.part", { part: view.session.part }) : t(`title.${view.session.kind}`);
  const scored = view.responses.filter((response) => response.display !== null);
  const single = view.responses.length === 1 ? view.responses[0] : null;
  const learning = view.session.mode === "learning";
  const withheld = view.withheld.filter((code) => WITHHELD_SHOWN.has(code));

  // The main number: the exam total for a full simulation, one answer's score when the session had one answer, else the points assessed so far.
  let main: { number: string; outOf: string } | null = null;
  if (view.total !== null) main = { number: String(view.total), outOf: t("outOf100") };
  else if (single && single.display !== null) main = { number: String(single.display), outOf: t("outOf100") };
  else if (scored.length > 0) main = { number: format.number(view.assessed_points, POINTS_FORMAT), outOf: t("outOfPoints", { points: view.assessed_out_of }) };

  // Back to the section the session belongs to: a simulation's results to the simulation, everything else to practice.
  const back = view.session.kind === "simulation" ? { href: euRoutes.simulation(), label: t("backSimulation") } : { href: euRoutes.home(), label: t("back") };

  return (
    <div className={styles.page}>
      <Link href={back.href} className={styles.back}>
        <BackIcon className={flipInRtl} />
        {back.label}
      </Link>

      <section className={styles.result} aria-labelledby="eu-result-title">
        <div className={styles.resultText}>
          <p className={styles.resultKind}>
            {header}
            {view.session.part ? ` · ${parts(`${view.session.part}.title`)}` : ""}
          </p>
          <h1 id="eu-result-title" className={styles.resultTitle}>
            {!view.visible ? t("hidden.title") : learning ? t("learning.title") : main ? t(`kind.${view.kind}`) : t("waitingTitle")}
          </h1>
          <p className={styles.resultNote}>
            {!view.visible ? t("hidden.body") : learning ? t("learning.body") : t(`standing.${view.standing}`)}
          </p>
          {withheld.length > 0 ? (
            <ul className={styles.resultNote}>
              {withheld.map((code) => (
                <li key={code}>{t(`withheld.${code}`)}</li>
              ))}
            </ul>
          ) : null}
          {view.practice_material && !learning ? <p className={styles.resultNote}>{t("practiceMaterial")}</p> : null}
        </div>
        {main ? (
          <p className={styles.resultScore}>
            <span className={styles.resultNumber}>{main.number}</span>
            <span className={styles.resultOutOf}>{main.outOf}</span>
          </p>
        ) : view.visible && !learning ? (
          <CheckBadge size={56} />
        ) : null}
      </section>

      {view.responses.map((response) => (
        <AnswerResult key={response.response_id} response={response} />
      ))}

      <NextStep view={view} />
    </div>
  );
}

function AnswerResult({ response }: { response: ResponseResultView }) {
  const t = useTranslations("eu.results");
  const parts = useTranslations("eu.parts");
  const format = useFormatter();
  const titleId = useId();
  const showPoints = response.display !== null && response.points !== null;
  // Her teacher's grades are in force, or her teacher confirmed the system's. A returned evaluation gets no line: the state line already says a teacher will look.
  const teacherLine = response.source === "teacher" ? "teacherDecided" : response.teacher?.decision === "approved" ? "teacherApproved" : null;

  return (
    <Card as="section" className={styles.answer} aria-labelledby={titleId}>
      <div className={styles.answerHead}>
        <h2 id={titleId} className={styles.answerTitle}>
          {t("answer", { response: response.response })}
          <span className={styles.criterionWeight}> · {parts(`${response.part}.title`)}</span>
        </h2>
        {showPoints ? (
          <span className={styles.answerPoints}>
            {t("answerScore", { display: response.display ?? 0, points: format.number(response.points ?? 0, POINTS_FORMAT), max: response.max_points })}
          </span>
        ) : (
          <Pill tone={response.state === "not_assessed" ? "plain" : "sand"}>{t(`state.${response.state}`)}</Pill>
        )}
      </div>

      {response.set.intro || response.set.questions[0] ? (
        <div className={styles.questions}>
          {response.set.intro ? <En as="p">{response.set.intro}</En> : null}
          {response.set.questions.map((question, index) =>
            question ? (
              <En as="p" key={index}>
                {index + 1}. {question}
              </En>
            ) : null,
          )}
        </div>
      ) : null}

      <StateLine response={response} />

      {response.criteria ? (
        <div>
          <h3 className={styles.nextTitle}>{t("criteriaTitle")}</h3>
          <ul className={styles.criteria}>
            {response.criteria.map((criterion) => (
              <Criterion key={criterion.key} criterion={criterion} />
            ))}
          </ul>
        </div>
      ) : null}

      {response.deductions.length > 0 ? (
        <ul className={styles.detailBody}>
          {response.deductions.map((deduction) => (
            <li key={deduction.rule}>{t(`deduction.${deduction.rule}`, { percent: deduction.percent, seconds: response.answer_seconds ?? 0 })}</li>
          ))}
        </ul>
      ) : null}

      {response.feedback ? <Feedback feedback={response.feedback} /> : null}

      {response.assistance !== "independent" ? <p className={styles.criterionWhy}>{t(`assistance.${response.assistance}`)}</p> : null}

      {teacherLine ? <p className={styles.criterionWhy}>{t(teacherLine)}</p> : null}

      <div className={styles.answerActions}>
        {response.transcript && response.transcript.length > 0 ? (
          <details className={styles.detail}>
            <summary>{t("transcript")}</summary>
            <div className={styles.detailBody}>
              <En as="p">{response.transcript.map((segment) => segment.text).join(" ")}</En>
              <p className={styles.criterionWeight}>{t("transcriptNote")}</p>
            </div>
          </details>
        ) : null}
        <ReviewRequest response={response} />
      </div>
    </Card>
  );
}

/** What the state of an answer means, when it has no score to show (or a zero to explain). */
function StateLine({ response }: { response: ResponseResultView }) {
  const t = useTranslations("eu.results");
  switch (response.state) {
    case "pending":
      return (
        <p className={styles.waiting} role="status">
          <Spinner />
          {t("line.pending")}
        </p>
      );
    case "awaiting_teacher":
      return <p className={styles.criterionWhy}>{t("line.awaiting_teacher")}</p>;
    case "not_assessed":
      return <p className={styles.criterionWhy}>{t("line.not_assessed")}</p>;
    case "zero":
      return (
        <div className={styles.criterionWhy}>
          <p>{t("line.zero")}</p>
          {response.zero_reasons.length > 0 ? (
            <ul className={styles.detailBody}>
              {response.zero_reasons.map((reason) => (
                <li key={reason}>{t(`zero.${reason}`)}</li>
              ))}
            </ul>
          ) : null}
        </div>
      );
    case "scored":
      return null;
  }
}

function Criterion({ criterion }: { criterion: CriterionView }) {
  const t = useTranslations("eu.results");
  return (
    <li className={styles.criterion}>
      <div className={styles.criterionHead}>
        <span>
          <span className={styles.criterionName}>
            <En>{t(`criterion.${criterion.key}.name`)}</En>
          </span>{" "}
          <span className={styles.criterionWeight}>{t("weight", { weight: criterion.weight })}</span>
        </span>
        <span className={styles.criterionScore}>{criterion.score !== null ? t("criterionScore", { score: criterion.score }) : "—"}</span>
      </div>
      {criterion.score !== null ? (
        <span className={styles.meter} aria-hidden>
          <span className={styles.meterFill} style={{ inlineSize: `${Math.max(0, Math.min(100, criterion.score))}%` }} />
        </span>
      ) : null}
      <p className={styles.criterionWhy}>{t(`criterion.${criterion.key}.means`)}</p>
      {criterion.rationale ? <En as="p" className={styles.criterionWhy}>{criterion.rationale}</En> : null}
      {criterion.evidence.length > 0 ? (
        <div className={styles.detailBody}>
          <p className={styles.criterionWeight}>{t("evidence")}</p>
          {criterion.evidence.map((quote) => (
            <blockquote key={quote} className={styles.quote}>
              <En>“{quote}”</En>
            </blockquote>
          ))}
        </div>
      ) : null}
      {criterion.descriptor.length > 0 ? (
        <details className={styles.detail}>
          <summary>{t("descriptor")}</summary>
          <ul className={styles.detailBody}>
            {criterion.descriptor.map((point) => (
              <En as="li" key={point}>
                {point}
              </En>
            ))}
          </ul>
        </details>
      ) : null}
    </li>
  );
}

function Feedback({ feedback }: { feedback: NonNullable<ResponseResultView["feedback"]> }) {
  const t = useTranslations("eu.results.feedback");
  return (
    <section className={styles.feedback} lang={feedback.language} aria-label={t("title")}>
      <p className={styles.feedbackHead}>{t("title")}</p>
      {feedback.strengths.length > 0 ? (
        <div className={styles.feedbackGroup}>
          <h4>{t("strengths")}</h4>
          {feedback.strengths.map((point) => (
            <p key={point.text}>
              {point.text}
              {point.quote ? (
                <>
                  {" "}
                  <En>“{point.quote}”</En>
                </>
              ) : null}
            </p>
          ))}
        </div>
      ) : null}
      {feedback.focuses.length > 0 ? (
        <div className={styles.feedbackGroup}>
          <h4>{t("focuses")}</h4>
          {feedback.focuses.map((point) => (
            <p key={point.text}>{point.text}</p>
          ))}
        </div>
      ) : null}
      {feedback.example ? (
        <div className={styles.feedbackGroup}>
          <h4>{t("example")}</h4>
          {feedback.example.instead_of ? <En as="p">{t("insteadOf", { text: feedback.example.instead_of })}</En> : null}
          <En as="p">{t("try", { text: feedback.example.try })}</En>
        </div>
      ) : null}
      <div className={styles.feedbackGroup}>
        <h4>{t("next")}</h4>
        <p>{feedback.next_action.text}</p>
      </div>
    </section>
  );
}

/** Asking a teacher to look again at a score. Fair assessment includes a way to question it. */
function ReviewRequest({ response }: { response: ResponseResultView }) {
  const t = useTranslations("eu.results.review");
  const fieldId = useId();
  const [reason, setReason] = useState("");
  const action = useEuAction("student.review_request", { invalidates: ["student.results_view"] });
  if (response.review_requested) return <p className={styles.criterionWeight}>{t("sent")}</p>;
  // Only a score can be questioned: an answer waiting for a teacher is looked at by one anyway.
  if (!response.can_request_review || (response.state !== "scored" && response.state !== "zero")) return null;
  const trimmed = reason.trim();
  return (
    <details className={styles.detail}>
      <summary>{t("open")}</summary>
      <form
        className={styles.detailBody}
        onSubmit={(event) => {
          event.preventDefault();
          if (trimmed.length === 0) return;
          void action.run({ response_id: response.response_id, reason: trimmed });
        }}
      >
        <Field label={t("label")} hint={t("hint")} htmlFor={fieldId}>
          <TextArea id={fieldId} value={reason} onChange={(event) => setReason(event.target.value)} maxLength={1000} rows={3} aria-describedby={`${fieldId}-hint`} />
        </Field>
        {action.error ? (
          <Notice tone="error" live>
            {euErrorCode(action.error) === "network" ? t("network") : t("failed")}
          </Notice>
        ) : null}
        <div>
          <Button type="submit" tone="secondary" pending={action.pending} disabled={trimmed.length === 0}>
            {t("send")}
          </Button>
        </div>
      </form>
    </details>
  );
}

/** The one action: practise the next thing with Aria. */
function NextStep({ view }: { view: ResultsView }) {
  const t = useTranslations("eu.results.next");
  const locale = useLocale() as UiLocale;
  const starter = useStartSession();
  const { next } = view;
  const part: ExamPart | null = next.part ?? view.session.part;

  return (
    <Card as="section" className={styles.nextStep} aria-labelledby="eu-next-title">
      <div className={styles.nextText}>
        <h2 id="eu-next-title" className={styles.nextTitle}>
          {t("title")}
        </h2>
        <p className={styles.nextLine}>{next.statement ? next.statement[locale] : part ? t("part", { part }) : t("any")}</p>
        {starter.error ? (
          <Notice tone="error" live>
            {t("failed")}
          </Notice>
        ) : null}
      </div>
      {next.skill ? (
        <Button
          size="large"
          icon={<ArrowIcon className={flipInRtl} />}
          pending={starter.pending}
          onClick={() => void starter.start(part ? { kind: "focus", mode: "practice", skill: next.skill ?? undefined, part } : { kind: "focus", mode: "practice", skill: next.skill ?? undefined })}
        >
          {t("action")}
        </Button>
      ) : (
        <ButtonLink size="large" href={part ? euRoutes.practice(part) : euRoutes.home()} icon={<ArrowIcon className={flipInRtl} />}>
          {t("action")}
        </ButtonLink>
      )}
    </Card>
  );
}
