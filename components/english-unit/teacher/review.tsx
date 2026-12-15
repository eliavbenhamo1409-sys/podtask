"use client";

/**
 * One answer, for the teacher who reviews it (spec §20; acceptance item 20:
 * she listens to the evidence, updates the score and sees the history of
 * changes): what is in force now, the recording and its transcript, the
 * questions, the system's assessment with everything it rests on, her
 * decision, and every decision made before hers.
 *
 * The system's assessment is a draft until a teacher decides on it, and it
 * is never changed or hidden: a teacher's score stands next to it, and the
 * history keeps every decision. She gives grades and facts; the number is
 * the engine's (`review/decide.ts`), never computed here.
 *
 * The page reads `teacher.response_view` when it opens, and again only when
 * she asks (reload, a recording link that expired, after her decision). That
 * view hands over her student's recording and transcript, and the server
 * writes every read to the access log: it is never cached, prefetched or
 * refreshed in the background.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/lib/i18n/navigation";
import { EuClientError } from "@/lib/english-unit/client/errors";
import { useEu } from "@/lib/english-unit/client/provider";
import { euRoutes } from "@/lib/english-unit/client/routes";
import type { EuEvaluationRow, ResponseResult, TeacherResponseView, UiLocale } from "@/lib/english-unit/types";
import { BackIcon } from "@/components/podtask/icons";
import { TabLabel } from "@/components/english-unit/shell/shell-parts";
import { ProblemState, StateScreen } from "@/components/english-unit/shell/states";
import { Button, ButtonLink, Card, En, Eyebrow, Notice, Pill, flipInRtl, focusInView } from "@/components/english-unit/ui/ui";
import { TeacherError, useClassWords, useRefusalText } from "./parts";
import { DecisionPanel, RerunPanel, type RerunStatus } from "./review-decision";
import { useReviewWords, type ReviewWords } from "./review-words";
import { TeacherReviewSkeleton } from "./skeletons";
import styles from "./teacher.module.css";

/* ------------------------------ reading the answer ------------------------------ */

interface Handover {
  /** The answer this page shows, or null until it has been read. */
  data: TeacherResponseView | null;
  /** The last read failed (with `data`: a reload failed, and the earlier read is still shown). */
  error: EuClientError | null;
  /** A read is on its way. */
  loading: boolean;
  /** Reads the answer again: a new handover, logged like the first. */
  reload(): void;
}

/**
 * The answer, read once per opening of the page and once per `reload()`.
 * React runs a new page's effects twice in development; the read on its way
 * is kept, so that it is still one read (and one line in the access log).
 */
function useResponseHandover(responseId: string): Handover {
  const { call } = useEu();
  const [round, setRound] = useState(0);
  const [state, setState] = useState<{ key: string; data: TeacherResponseView | null; error: EuClientError | null }>({ key: "", data: null, error: null });
  const reading = useRef<{ key: string; promise: Promise<TeacherResponseView> } | null>(null);
  const key = `${responseId}#${round}`;

  useEffect(() => {
    let live = true;
    if (reading.current?.key !== key) reading.current = { key, promise: call("teacher.response_view", { response_id: responseId }) };
    reading.current.promise.then(
      (data) => {
        if (live) setState({ key, data, error: null });
      },
      (caught: unknown) => {
        const error = caught instanceof EuClientError ? caught : new EuClientError("unknown", 0);
        if (live) setState((current) => ({ key, data: current.data, error }));
      },
    );
    return () => {
      live = false;
    };
  }, [call, key, responseId]);

  const reload = useCallback(() => setRound((n) => n + 1), []);
  // Another answer's data is never shown under this answer's address.
  const data = state.data && state.data.response.id === responseId ? state.data : null;
  return { data, error: state.error, loading: state.key !== key, reload };
}

export function TeacherReviewScreen({ responseId }: { responseId: string }) {
  const t = useTranslations("euTeacher.review.answer");
  const handover = useResponseHandover(responseId);
  if (!handover.data) {
    if (handover.error && !handover.loading) {
      if (handover.error.status === 404) {
        return (
          <StateScreen
            title={t("notFound.title")}
            body={t("notFound.body")}
            action={
              <ButtonLink tone="quiet" href={euRoutes.teacherReviews()}>
                {t("notFound.action")}
              </ButtonLink>
            }
          />
        );
      }
      return <ProblemState error={handover.error} onRetry={handover.reload} retrying={handover.loading} />;
    }
    return <TeacherReviewSkeleton />;
  }
  return <Review view={handover.data} handover={handover} />;
}

/* ------------------------------ the page ------------------------------ */

interface Said {
  text: string;
  tone: "info" | "error";
  n: number;
}

function Review({ view, handover }: { view: TeacherResponseView; handover: Handover }) {
  const t = useTranslations("euTeacher.review");
  const refusal = useRefusalText();
  const { reload } = handover;
  const [said, setSaid] = useState<Said | null>(null);
  const saidRef = useRef<HTMLDivElement>(null);

  const tell = useCallback((text: string, tone: Said["tone"] = "info") => setSaid((current) => ({ text, tone, n: (current?.n ?? 0) + 1 })), []);
  // What her action did is said where she can hear it: the message takes focus.
  useEffect(() => {
    if (said) focusInView(saidRef.current);
  }, [said]);

  const onSaved = useCallback(
    (inForce: ResponseResult | null) => {
      const score = inForce?.score ?? null;
      if (score?.status === "zero") tell(t("decide.savedZero"));
      else if (inForce && inForce.display !== null) tell(t("decide.saved", { score: inForce.display }));
      else tell(t("decide.savedNone"));
      reload();
    },
    [reload, t, tell],
  );
  const onStale = useCallback(
    (error: EuClientError) => {
      tell(refusal(error));
      reload();
    },
    [refusal, reload, tell],
  );
  const onRerun = useCallback(
    (status: RerunStatus) => {
      tell(t(`rerun.${status}`));
      if (status === "evaluated") reload();
    },
    [reload, t, tell],
  );

  // A decision or a run answers the answer as it is now: a new read resets the forms.
  const formKey = `${view.evaluation?.id ?? "none"}:${view.reviews.length}:${view.response.status}`;

  return (
    <div className={styles.page}>
      <Head view={view} />

      <div ref={saidRef} tabIndex={-1} className={styles.said}>
        {said ? (
          <Notice key={said.n} tone={said.tone} live>
            {said.text}
          </Notice>
        ) : null}
        {handover.error ? <TeacherError error={handover.error} /> : null}
      </div>

      <div className={styles.twoCol}>
        <Standing view={view} />
        {view.response.review_requested ? <Request asked={view.response.review_requested} /> : null}
      </div>

      <div className={styles.reviewLayout}>
        <div className={styles.reviewMain}>
          <Recording key={view.recordings.map((file) => file.url).join(" ")} view={view} handover={handover} />
          <Transcript evaluation={view.evaluation} />
          <Questions view={view} />
          <Assessment view={view} />
        </div>
        <div className={styles.reviewSide}>
          <DecisionPanel key={formKey} view={view} busy={handover.loading} onSaved={onSaved} onStale={onStale} />
          <RerunPanel key={`rerun:${formKey}`} view={view} onDone={onRerun} onStale={onStale} />
        </div>
      </div>

      <History view={view} />
    </div>
  );
}

function Head({ view }: { view: TeacherResponseView }) {
  const t = useTranslations("euTeacher.review");
  const words = useReviewWords();
  const names = useClassWords();
  return (
    <div className={styles.head}>
      <Link href={euRoutes.teacherReviews()} className={styles.back}>
        <BackIcon className={flipInRtl} aria-hidden />
        <TabLabel>{t("answer.back")}</TabLabel>
      </Link>
      <Eyebrow>{t("answer.eyebrow")}</Eyebrow>
      <h1 className={styles.title} dir="auto">
        {names.name(view.student.name)}
      </h1>
      <span className={styles.pills}>
        <Pill tone="teal">{words.response(view.response.response)}</Pill>
        <Pill>{words.kind(view.session.kind)}</Pill>
        {view.session.mode === "learning" ? <Pill>{t("mode.learning")}</Pill> : null}
        <Pill>{names.level(view.session.unit_level)}</Pill>
        {view.response.attempt > 1 ? <Pill>{t("answer.attempt", { n: view.response.attempt })}</Pill> : null}
      </span>
      {view.response.submitted_at ? <p className={styles.hint}>{t("answer.submitted", { date: words.moment(view.response.submitted_at) })}</p> : null}
      <p className={styles.headLinks}>
        <Link href={euRoutes.teacherSession(view.session.id)} className={styles.inlineLink}>
          {t("answer.toSession")}
        </Link>
        <Link href={euRoutes.teacherStudent(view.student.id)} className={styles.inlineLink}>
          <span dir="auto">{t("answer.toStudent", { name: names.name(view.student.name) })}</span>
        </Link>
      </p>
      <p className={styles.note}>{t("answer.logged")}</p>
    </div>
  );
}

/* ------------------------------ what is in force ------------------------------ */

function zeroWords(words: ReviewWords, reasons: readonly string[]): string {
  return reasons.map((reason) => words.zero(reason)).join(", ");
}

/**
 * The score in force, in the words of where it comes from: a draft of the
 * system, the system's score approved, a teacher's score (the system's own
 * stays next to it), returned, or none yet.
 */
function Standing({ view }: { view: TeacherResponseView }) {
  const t = useTranslations("euTeacher.review.standing");
  const words = useReviewWords();
  const inForce = view.in_force;
  const evaluation = view.evaluation;
  const score = inForce?.score ?? null;

  let label: string;
  let body: string | null = null;
  let draft = false;
  // A learning answer is never scored: not "not yet".
  if (view.session.mode === "learning") label = t("learning");
  // Nothing in force and no evaluation: one is running, or none has run (it may never, without the student's consent).
  else if (!inForce || inForce.status === "pending") label = view.response.status === "evaluating" ? t("pending") : t("notRun");
  else if (inForce.returned) {
    label = t("returned");
    body = t("returnedBody");
  } else if (score && (score.status === "scored" || score.status === "zero")) {
    if (inForce.source === "teacher") {
      label = t("teacher");
      const system = evaluation?.score;
      body = system && system.status === "zero" ? t("systemWas", { score: 0 }) : system && system.final !== null ? t("systemWas", { score: words.precise(system.final) }) : t("systemHadNone");
    } else if (inForce.reviewed) label = t("approved");
    else {
      label = t("draft");
      body = t("draftBody");
      draft = true;
    }
  } else {
    label = t("none");
    body = t("noneBody");
  }

  return (
    <Card as="section" className={styles.panel} aria-labelledby="eu-review-standing">
      <h2 className={styles.panelTitle} id="eu-review-standing">
        {t("title")}
      </h2>
      <p className={styles.standingLabel}>
        {draft ? <Pill tone="sand">{label}</Pill> : <strong>{label}</strong>}
      </p>
      {score && score.status === "zero" ? (
        <p className={styles.standingScore}>{t("zero", { reasons: zeroWords(words, score.zeroReasons) })}</p>
      ) : inForce && score && inForce.display !== null ? (
        <>
          <p className={styles.standingScore}>
            <span className={styles.standingNumber}>{inForce.display}</span> {t("outOf100")}
          </p>
          {score.final !== null && score.points !== null ? <p className={styles.hint}>{t("precise", { score: words.precise(score.final), points: words.precise(score.points), max: score.maxPoints })}</p> : null}
        </>
      ) : null}
      {body ? <p className={styles.hint}>{body}</p> : null}
    </Card>
  );
}

function Request({ asked }: { asked: NonNullable<TeacherResponseView["response"]["review_requested"]> }) {
  const t = useTranslations("euTeacher.review.request");
  const words = useReviewWords();
  return (
    <Card as="section" className={styles.panel} aria-labelledby="eu-review-request">
      <h2 className={styles.panelTitle} id="eu-review-request">
        {t("title")}
      </h2>
      <p className={styles.hint}>{t("when", { date: words.moment(asked.at) })}</p>
      <p className={styles.subTitle}>{t("words")}</p>
      <blockquote className={styles.quote} dir="auto">
        {asked.reason}
      </blockquote>
    </Card>
  );
}

/* ------------------------------ the evidence ------------------------------ */

function Recording({ view, handover }: { view: TeacherResponseView; handover: Handover }) {
  const t = useTranslations("euTeacher.review");
  const words = useReviewWords();
  // A link the browser could not play (it expired, or the network failed): a new read makes new links.
  const [failed, setFailed] = useState(false);
  const total = view.recordings.length;
  const events = view.response.log.filter((event) => event.type !== "recording_started");
  const help = new Map<string, number>();
  for (const action of view.response.help) help.set(action, (help.get(action) ?? 0) + 1);

  return (
    <Card as="section" className={styles.panel} aria-labelledby="eu-review-recording">
      <h2 className={styles.panelTitle} id="eu-review-recording">
        {t("recording.title")}
      </h2>
      {total === 0 ? (
        <p className={styles.muted}>{t("recording.none")}</p>
      ) : (
        view.recordings.map((file, i) => {
          const duration = words.clock(file.duration_ms / 1000);
          const labelId = `eu-review-recording-${file.index}`;
          return (
            <figure key={file.index} className={styles.recording}>
              <figcaption id={labelId} className={styles.subTitle}>
                {total > 1 ? t("recording.file", { n: i + 1, total, duration }) : t("recording.one", { duration })}
              </figcaption>
              <audio className={styles.audio} controls preload="metadata" src={file.url} aria-labelledby={labelId} onError={() => setFailed(true)} />
            </figure>
          );
        })
      )}
      {failed ? (
        <Notice
          tone="warn"
          live
          action={
            <Button size="small" tone="secondary" pending={handover.loading} onClick={handover.reload}>
              {t("answer.reload")}
            </Button>
          }
        >
          {t("recording.failed")}
        </Notice>
      ) : null}

      <h3 className={styles.subTitle}>{t("recording.help")}</h3>
      {help.size === 0 ? (
        <p className={styles.muted}>{t("recording.helpNone")}</p>
      ) : (
        <ul className={styles.plainList}>
          {[...help.entries()].map(([action, count]) => (
            <li key={action}>
              {t.has(`recording.helpAction.${action}`) ? t(`recording.helpAction.${action}`) : action}
              {count > 1 ? ` ×${count}` : ""}
            </li>
          ))}
        </ul>
      )}

      {events.length > 0 ? (
        <>
          <h3 className={styles.subTitle}>{t("recording.events")}</h3>
          <ul className={styles.plainList}>
            {events.map((event, i) => (
              <li key={`${event.type}-${event.at}-${i}`}>
                {t("recording.eventAt", {
                  time: words.moment(event.at),
                  event: t.has(`recording.event.${event.type}`) ? t(`recording.event.${event.type}`) : event.type,
                })}
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </Card>
  );
}

function Transcript({ evaluation }: { evaluation: EuEvaluationRow | null }) {
  const t = useTranslations("euTeacher.review.transcript");
  const words = useReviewWords();
  const segments = evaluation?.transcript ?? [];
  return (
    <Card as="section" className={styles.panel} aria-labelledby="eu-review-transcript">
      <h2 className={styles.panelTitle} id="eu-review-transcript">
        {t("title")}
      </h2>
      {segments.length === 0 ? (
        <p className={styles.muted}>{t("none")}</p>
      ) : (
        <>
          <p className={styles.hint}>{t("auto")}</p>
          <ol className={styles.transcript}>
            {segments.map((segment) => (
              <li key={segment.id} className={styles.segment}>
                <span className={styles.segmentTime}>{t("at", { from: words.clock(segment.from), to: words.clock(segment.to) })}</span>
                <En>{segment.text}</En>
              </li>
            ))}
          </ol>
        </>
      )}
    </Card>
  );
}

function Questions({ view }: { view: TeacherResponseView }) {
  const t = useTranslations("euTeacher.review.set");
  const words = useReviewWords();
  const locale = useLocale() as UiLocale;
  const { set, clip } = view;
  const key = set.answer_key;
  return (
    <Card as="section" className={styles.panel} aria-labelledby="eu-review-set">
      <h2 className={styles.panelTitle} id="eu-review-set">
        {t("title")}
      </h2>
      {set.topic ? <p className={styles.hint}>{t("topic", { topic: set.topic[locale] })}</p> : null}
      {clip ? (
        <div className={styles.clip}>
          <p>
            {t("clip")}: <En>{clip.title}</En>
          </p>
          <p className={styles.hint}>
            {t("creator")}: <En>{clip.creator}</En>
          </p>
          <p className={styles.hint}>{clip.end === null ? t("rangeToEnd", { start: words.clock(clip.start) }) : t("range", { start: words.clock(clip.start), end: words.clock(clip.end) })}</p>
          <a className={styles.external} href={clip.source_url} target="_blank" rel="noopener noreferrer">
            {t("watch")}
          </a>
        </div>
      ) : null}
      {set.intro ? <En as="p">{set.intro}</En> : null}
      <ol className={styles.questions}>
        {set.questions.map((question, i) => (
          <li key={i}>
            <span className={styles.questionLabel}>{t("question", { n: i + 1 })}</span>
            <En as="p">{question}</En>
          </li>
        ))}
      </ol>
      {key ? (
        <details className={styles.more}>
          <summary>{t("key")}</summary>
          <div className={styles.moreBody}>
            {key.questions.map((question, i) => (
              <div key={i} className={styles.keyQuestion}>
                <p className={styles.subTitle}>{t("keyQuestion", { n: i + 1 })}</p>
                <ul className={styles.plainList}>
                  {question.expected.map((element) => (
                    <li key={element.id}>
                      <En>{element.element}</En>
                      {element.alternatives.length > 0 ? (
                        <span className={styles.hint}>
                          {" "}
                          {t("keyOr")}: <En>{element.alternatives.join("; ")}</En>
                        </span>
                      ) : null}
                    </li>
                  ))}
                </ul>
                {question.notes ? <En as="p">{question.notes}</En> : null}
              </div>
            ))}
            {key.guidance.length > 0 ? (
              <>
                <p className={styles.subTitle}>{t("keyGuidance")}</p>
                <ul className={styles.plainList}>
                  {key.guidance.map((line, i) => (
                    <li key={i}>
                      <En>{line}</En>
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
          </div>
        </details>
      ) : null}
    </Card>
  );
}

/* ------------------------------ the system's assessment ------------------------------ */

function Assessment({ view }: { view: TeacherResponseView }) {
  const t = useTranslations("euTeacher.review.assessment");
  const words = useReviewWords();
  const evaluation = view.evaluation;
  const inForce = view.in_force;
  const draft = evaluation !== null && inForce !== null && inForce.source === "evaluation" && !inForce.reviewed && !inForce.returned;

  return (
    <Card as="section" className={styles.panel} aria-labelledby="eu-review-assessment">
      <div className={styles.panelHead}>
        <h2 className={styles.panelTitle} id="eu-review-assessment">
          {t("title")}
        </h2>
        {draft ? <Pill tone="sand">{t("draftPill")}</Pill> : null}
      </div>
      {evaluation === null ? (
        <p className={styles.muted}>{view.session.mode === "learning" ? t("learning") : view.response.status === "evaluating" ? t("evaluating") : t("none")}</p>
      ) : (
        <AssessmentBody view={view} evaluation={evaluation} draft={draft} words={words} />
      )}
    </Card>
  );
}

function AssessmentBody({ view, evaluation, draft, words }: { view: TeacherResponseView; evaluation: EuEvaluationRow; draft: boolean; words: ReviewWords }) {
  const t = useTranslations("euTeacher.review.assessment");
  const score = evaluation.score;
  // The proposed zero conditions are said on their own, above; every other flag is listed.
  const flags = [...new Set([...evaluation.review_flags, ...score.reviewFlags])].filter((flag) => !flag.startsWith("proposed_zero:"));
  const audio = evaluation.audio;
  const coverage = evaluation.coverage;
  const elements = new Map((view.set.answer_key?.questions ?? []).flatMap((question) => question.expected.map((element) => [element.id, element.element] as const)));

  return (
    <>
      <p className={styles.hint}>{t("run", { run: evaluation.run, date: words.moment(evaluation.created_at) })}</p>
      {draft ? <p className={styles.hint}>{t("draftNote")}</p> : null}
      <p className={styles.standingScore}>
        {score.status === "zero" ? t("zeroApplied", { reasons: zeroWords(words, score.zeroReasons) }) : score.status === "scored" && score.final !== null ? t("score", { score: words.precise(score.final) }) : score.status === "not_assessed" ? t("notAssessed") : t("noScore")}
      </p>
      {evaluation.proposed_zero.length > 0 ? <Notice tone="warn">{t("proposed", { reasons: zeroWords(words, evaluation.proposed_zero) })}</Notice> : null}

      <h3 className={styles.subTitle}>{t("criteria")}</h3>
      <p className={styles.hint}>{t("criteriaCaption")}</p>
      <ul className={styles.criteria}>
        {view.rubric.criteria.map((criterion) => {
          const result = score.criteria[criterion.key];
          const finding = evaluation.criteria?.[criterion.key] ?? null;
          const band = result?.band ? view.rubric.criteria.find((c) => c.key === criterion.key)?.bands.find((b) => b.band === result.band) : undefined;
          const name = words.criterion(criterion.key);
          return (
            <li key={criterion.key} className={styles.criterion}>
              <div className={styles.criterionHead}>
                <span className={styles.criterionName}>
                  <En as="strong">{name}</En>
                  <span className={styles.hint}>
                    {t("weight")}: {t("weightValue", { weight: criterion.weight })}
                  </span>
                </span>
                <span className={styles.criterionGrade}>
                  {result && result.score !== null ? (
                    <>
                      <span className={styles.gradeNumber}>{result.score}</span>
                      {band ? <span className={styles.hint}>{t("bandValue", { n: band.band.replace("band_", ""), min: band.min, max: band.max })}</span> : null}
                    </>
                  ) : (
                    <span className={styles.muted}>{t("notGraded")}</span>
                  )}
                </span>
              </div>
              {words.criterionMeans(criterion.key) ? <p className={styles.hint}>{words.criterionMeans(criterion.key)}</p> : null}
              {finding ? (
                <details className={styles.more}>
                  <summary>{t("why", { criterion: name })}</summary>
                  <div className={styles.moreBody}>
                    {finding.rationale ? (
                      <>
                        <p className={styles.subTitle}>{t("rationale")}</p>
                        <p dir="auto">{finding.rationale}</p>
                      </>
                    ) : null}
                    <p className={styles.hint}>
                      {t("uncertainty", { level: t(`uncertaintyLevel.${finding.uncertainty}`) })} · {t(`basis.${finding.basis}`)}
                    </p>
                    {finding.evidence.length > 0 ? (
                      <>
                        <p className={styles.subTitle}>{t("evidence")}</p>
                        <ul className={styles.evidence}>
                          {finding.evidence.map((quote, i) => (
                            <li key={i} className={quote.verified ? styles.verified : styles.unverified}>
                              <En>“{quote.quote}”</En>
                              <span className={styles.evidenceMark}>{quote.verified ? t("verified") : t("unverified")}</span>
                            </li>
                          ))}
                        </ul>
                      </>
                    ) : null}
                    {finding.audio_moments.length > 0 ? (
                      <>
                        <p className={styles.subTitle}>{t("moments")}</p>
                        <ul className={styles.plainList}>
                          {finding.audio_moments.map((moment, i) => (
                            <li key={i}>
                              <span className={styles.segmentTime}>{words.clock(moment.at)}</span> <span dir="auto">{moment.note}</span>
                            </li>
                          ))}
                        </ul>
                      </>
                    ) : null}
                  </div>
                </details>
              ) : null}
              <details className={styles.more}>
                <summary>{t("descriptors", { criterion: name })}</summary>
                <dl className={styles.bands}>
                  {criterion.bands.map((b) => (
                    <div key={b.band}>
                      <dt>{t("bandValue", { n: b.band.replace("band_", ""), min: b.min, max: b.max })}</dt>
                      <dd>
                        {b.descriptor.map((line, i) => (
                          <En as="p" key={i}>
                            {line}
                          </En>
                        ))}
                      </dd>
                    </div>
                  ))}
                </dl>
              </details>
            </li>
          );
        })}
      </ul>

      <h3 className={styles.subTitle}>{t("coverage")}</h3>
      {coverage ? (
        <>
          <p>{coverage.questions_answered === null ? t("answeredUnknown") : t("answered", { count: coverage.questions_answered, of: view.set.questions.length })}</p>
          <ul className={styles.plainList}>
            {coverage.questions.map((question, i) => (
              <li key={i}>
                <strong>{question.addressed ? t("addressed", { n: i + 1 }) : t("notAddressed", { n: i + 1 })}</strong>
                {question.note ? (
                  <span dir="auto" className={styles.hint}>
                    {" "}
                    {question.note}
                  </span>
                ) : null}
                {question.evidence.length > 0 ? (
                  <ul className={styles.evidence}>
                    {question.evidence.map((quote, j) => (
                      <li key={j} className={quote.verified ? styles.verified : styles.unverified}>
                        <En>“{quote.quote}”</En>
                        <span className={styles.evidenceMark}>{quote.verified ? t("verified") : t("unverified")}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </li>
            ))}
          </ul>
          {coverage.elements_met.length > 0 ? (
            <>
              <p className={styles.subTitle}>{t("elementsMet")}</p>
              <ul className={styles.plainList}>
                {coverage.elements_met.map((id) => (
                  <li key={id}>
                    <En>{elements.get(id) ?? id}</En>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          {coverage.inaccuracies.length > 0 ? (
            <>
              <p className={styles.subTitle}>{t("inaccuracies")}</p>
              <ul className={styles.evidence}>
                {coverage.inaccuracies.map((quote, i) => (
                  <li key={i} className={quote.verified ? styles.verified : styles.unverified}>
                    <En>“{quote.quote}”</En>
                    <span className={styles.evidenceMark}>{quote.verified ? t("verified") : t("unverified")}</span>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </>
      ) : (
        <p className={styles.muted}>{t("answeredUnknown")}</p>
      )}

      {score.status === "scored" ? (
        <>
          <h3 className={styles.subTitle}>{t("deductions")}</h3>
          {score.deductions.length === 0 ? (
            <p className={styles.muted}>{t("noDeductions")}</p>
          ) : (
            <ul className={styles.plainList}>
              {score.deductions.map((deduction) => (
                <li key={deduction.rule}>
                  <DeductionText rule={deduction.rule} percent={deduction.percent} seconds={audio.answer_seconds} />
                </li>
              ))}
            </ul>
          )}
        </>
      ) : null}

      {flags.length > 0 ? (
        <>
          <h3 className={styles.subTitle}>{t("flags")}</h3>
          <ul className={styles.plainList}>
            {flags.map((flag) => (
              <li key={flag}>{words.coded("flag", flag)}</li>
            ))}
          </ul>
        </>
      ) : null}
      {score.notes.length > 0 ? (
        <>
          <h3 className={styles.subTitle}>{t("notes")}</h3>
          <ul className={styles.plainList}>
            {score.notes.map((note) => (
              <li key={note}>{words.coded("note", note)}</li>
            ))}
          </ul>
        </>
      ) : null}

      {evaluation.second_pass ? <SecondPass pass={evaluation.second_pass} view={view} words={words} /> : null}

      <h3 className={styles.subTitle}>{t("audio")}</h3>
      <ul className={styles.plainList}>
        <li>
          {t("quality", { quality: t(`qualityLevel.${audio.quality}`) })}
          {audio.quality_reasons.length > 0 ? ` (${audio.quality_reasons.map((reason) => words.coded("qualityReason", reason)).join(", ")})` : ""}
        </li>
        <li>{t("recorded", { duration: words.clock(audio.recorded_seconds) })}</li>
        <li>{audio.speech_span ? t("span", { first: words.clock(audio.speech_span.first), last: words.clock(audio.speech_span.last) }) : t("noSpeech")}</li>
        {audio.voiced_seconds !== null ? <li>{t("voiced", { duration: words.clock(audio.voiced_seconds) })}</li> : null}
        <li>{audio.answer_seconds !== null ? t("length", { seconds: words.precise(audio.answer_seconds) }) : t("lengthUnknown")}</li>
        {audio.languages.length > 0 ? <li>{t("languages", { list: audio.languages.map((language) => t("language", { code: language.code, share: words.percent(language.share) })).join(", ") })}</li> : null}
        {audio.transcript_agreement !== null ? <li>{t("agreement", { percent: words.percent(audio.transcript_agreement) })}</li> : null}
      </ul>

      <details className={styles.more}>
        <summary>{t("versions")}</summary>
        <div className={styles.moreBody}>
          <p className={styles.hint} dir="ltr" lang="en">
            {t("versionsBody", { rubric: evaluation.versions.rubric_id, engine: evaluation.versions.engine, prompt: evaluation.versions.prompt })}
          </p>
          {Object.keys(evaluation.versions.models).length > 0 ? (
            <p className={styles.hint} dir="ltr" lang="en">
              {t("models", {
                list: Object.entries(evaluation.versions.models)
                  .map(([role, model]) => `${role}: ${model}`)
                  .join(", "),
              })}
            </p>
          ) : null}
        </div>
      </details>
    </>
  );
}

function DeductionText({ rule, percent, seconds }: { rule: string; percent: number; seconds: number | null }) {
  const t = useTranslations("euTeacher.review");
  // The length the rule read, in whole seconds as the engine counts them (`wholeSeconds`).
  const whole = seconds === null ? 0 : Math.floor(seconds + 1e-9);
  return <>{t.has(`deduction.${rule}`) ? t(`deduction.${rule}`, { percent, seconds: whole }) : rule}</>;
}

function SecondPass({ pass, view, words }: { pass: NonNullable<EuEvaluationRow["second_pass"]>; view: TeacherResponseView; words: ReviewWords }) {
  const t = useTranslations("euTeacher.review.assessment");
  const reasons = pass.reason ? pass.reason.split(",").filter(Boolean) : [];
  return (
    <>
      <h3 className={styles.subTitle}>{t("second")}</h3>
      <p>{!pass.ran ? t("secondMissing") : pass.agrees === true ? t("secondAgrees") : pass.agrees === false ? t("secondDisagrees") : t("secondRan")}</p>
      {reasons.length > 0 ? (
        <p className={styles.hint}>
          {t("secondWhy")}: {reasons.map((reason) => words.coded("secondReason", reason)).join("; ")}
        </p>
      ) : null}
      {pass.criteria ? (
        <>
          <p className={styles.subTitle}>{t("secondGrades")}</p>
          <ul className={styles.plainList}>
            {view.rubric.criteria.map((criterion) => {
              const grade = pass.criteria?.[criterion.key] ?? null;
              return (
                <li key={criterion.key}>
                  <En>{words.criterion(criterion.key)}</En>: {grade === null ? t("notGraded") : grade}
                </li>
              );
            })}
          </ul>
        </>
      ) : null}
    </>
  );
}

/* ------------------------------ the history ------------------------------ */

function History({ view }: { view: TeacherResponseView }) {
  const t = useTranslations("euTeacher.review.history");
  const words = useReviewWords();
  const current = view.evaluation?.id ?? null;
  return (
    <Card as="section" className={styles.panel} aria-labelledby="eu-review-history">
      <h2 className={styles.panelTitle} id="eu-review-history">
        {t("title")}
      </h2>
      {view.reviews.length === 0 ? (
        <p className={styles.muted}>{t("empty")}</p>
      ) : (
        <div className={styles.tableRegion} role="region" aria-labelledby="eu-review-history" tabIndex={0}>
          <table className={styles.table}>
            <caption>{t("caption")}</caption>
            <thead>
              <tr>
                <th scope="col">{t("when")}</th>
                <th scope="col">{t("who")}</th>
                <th scope="col">{t("decision")}</th>
                <th scope="col">{t("result")}</th>
                <th scope="col">{t("reason")}</th>
              </tr>
            </thead>
            <tbody>
              {view.reviews.map((review) => {
                const result =
                  review.decision === "approved"
                    ? t("kept")
                    : review.decision === "returned" || !review.score
                      ? t("none")
                      : review.score.status === "zero"
                        ? t("zero")
                        : review.score.final !== null
                          ? t("score", { score: words.precise(review.score.final) })
                          : t("none");
                return (
                  <tr key={review.id}>
                    <td className={styles.when}>{words.moment(review.created_at)}</td>
                    <td dir="auto">{review.reviewer_name?.trim() || t("unnamed")}</td>
                    <th scope="row">
                      <span className={styles.cellList}>
                        <span>{t(`decided.${review.decision}`)}</span>
                        {review.evaluation_id !== current ? <span className={styles.nameMeta}>{t("earlier")}</span> : null}
                      </span>
                    </th>
                    <td>{result}</td>
                    <td dir="auto" className={styles.reasonCell}>
                      {review.reason ?? <span className={styles.muted}>{t("noReason")}</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
