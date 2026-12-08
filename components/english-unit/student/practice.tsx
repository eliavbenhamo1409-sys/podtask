"use client";

/**
 * A part's practice page: what the part is in the exam, how the student
 * wants to practise it (with a practice score, or learning with free help),
 * the topic or clip when there is a choice, and one button.
 *
 * The facts about the part come from the exam's structure; the choices come
 * from the server (`student.practice_view`), which lists only content the
 * student can really get.
 */
import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/lib/i18n/navigation";
import { useEuAction, useEuQuery, type EuPrefetched } from "@/lib/english-unit/client/provider";
import { euRoutes } from "@/lib/english-unit/client/routes";
import { useStartSession } from "@/lib/english-unit/client/use-start-session";
import type { ExamPart, PracticeView, SessionStartInput, UiLocale } from "@/lib/english-unit/types";
import { BackIcon } from "@/components/podtask/icons";
import { NoticeDialog } from "@/components/english-unit/legal/notice-dialog";
import { ProblemState } from "@/components/english-unit/shell/states";
import { Button, ButtonLink, Card, Choices, En, Eyebrow, Notice, Pill, flipInRtl } from "@/components/english-unit/ui/ui";
import { unavailableKey } from "./part-words";
import { PracticeSkeleton } from "./skeletons";
import styles from "./student.module.css";

type Mode = "practice" | "learning";

const FACTS: Record<ExamPart, readonly string[]> = { A: ["sets", "both", "length"], B: ["project", "time", "both"], C: ["clip", "sets", "both"] };

function clipLength(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

function Practice({ view }: { view: PracticeView }) {
  const t = useTranslations("eu.practice");
  const parts = useTranslations("eu.parts");
  const locale = useLocale() as UiLocale;
  const starter = useStartSession();
  const finish = useEuAction("student.session_finish", { invalidates: ["student.practice_view", "student.home"] });
  const [mode, setMode] = useState<Mode>("practice");
  const [topic, setTopic] = useState<string>("");
  const [clip, setClip] = useState<string>("");
  const [noticeOpen, setNoticeOpen] = useState(false);
  const [starting, setStarting] = useState(false);

  const part = view.part;
  const needsNotice = view.card.blockers.includes("notice_not_read");
  const available = view.card.available;

  function request(): SessionStartInput {
    const input: SessionStartInput = { kind: "part", mode, part };
    if (part === "A" && topic !== "") input.topic = topic;
    if (part === "C" && clip !== "") input.video_id = clip;
    return input;
  }

  async function start() {
    if (needsNotice) {
      setNoticeOpen(true);
      return;
    }
    setStarting(true);
    // A practice of this part that was left open is closed first: she asked for a new one.
    if (view.resume) await finish.run({ session_id: view.resume.session_id });
    const ok = await starter.start(request());
    if (!ok) setStarting(false);
  }

  return (
    <div className={styles.page}>
      <div className={styles.pageHead}>
        <Link href={euRoutes.home()} className={styles.back}>
          <BackIcon className={flipInRtl} aria-hidden />
          {t("back")}
        </Link>
        <Eyebrow>
          <En>{`Part ${part}`}</En> · {parts("points", { points: view.card.points })} · {t("level", { level: view.unit_level })}
        </Eyebrow>
        <h1 className={styles.pageTitle}>{parts(`${part}.title`)}</h1>
        <p className={styles.pageLead}>{parts(`${part}.desc`)}</p>
      </div>

      {view.resume ? (
        <Notice
          title={t("resume.title")}
          action={
            <ButtonLink size="small" href={euRoutes.session(view.resume.session_id)}>
              {t("resume.action")}
            </ButtonLink>
          }
        >
          {t("resume.body")}
        </Notice>
      ) : null}

      <div className={styles.twoCol}>
        <Card as="section" className={styles.panel} aria-labelledby="eu-practice-start">
          <h2 className={styles.panelTitle} id="eu-practice-start">
            {t("start.title")}
          </h2>

          {!available ? (
            <Notice tone="warn">{parts(`unavailable.${unavailableKey(view.card.blockers)}`)}</Notice>
          ) : (
            <>
              <div>
                <Choices<Mode>
                  legend={t("mode.legend")}
                  value={mode}
                  onChange={setMode}
                  options={[
                    { value: "practice", label: t("mode.practice") },
                    { value: "learning", label: t("mode.learning") },
                  ]}
                />
                <p className={styles.modeHint}>{t(`mode.hint.${mode}`)}</p>
              </div>

              {part === "A" && view.topics.length > 0 ? (
                <Choices<string>
                  legend={t("topic.legend")}
                  value={topic}
                  onChange={setTopic}
                  options={[{ value: "", label: t("topic.any") }, ...view.topics.map((item) => ({ value: item.id, label: item.label[locale] }))]}
                />
              ) : null}

              {part === "C" && view.clips.length > 0 ? (
                <Choices<string>
                  legend={t("clip.legend")}
                  value={clip}
                  onChange={setClip}
                  options={[
                    { value: "", label: t("clip.any") },
                    ...view.clips.map((item) => ({
                      value: item.video_id,
                      label: (
                        <>
                          <En>{item.title}</En>
                          {item.seconds > 0 ? <span>{` · ${clipLength(item.seconds)}`}</span> : null}
                        </>
                      ),
                    })),
                  ]}
                />
              ) : null}

              {part === "B" ? (
                <p className={styles.modeHint}>
                  {view.project.exists && view.project.title ? t("project.has", { title: view.project.title }) : t("project.none")}{" "}
                  <Link href={euRoutes.project()} className={styles.inlineLink}>
                    {view.project.exists ? t("project.edit") : t("project.link")}
                  </Link>
                </p>
              ) : null}

              {view.goal ? (
                <p className={styles.modeHint}>
                  <strong>{t("goal")}</strong> {view.goal.statement[locale]}
                </p>
              ) : null}

              {starter.error || finish.error ? (
                <Notice tone="error" live>
                  {t("start.failed")}
                </Notice>
              ) : null}

              <div className={styles.startRow}>
                <Button size="large" onClick={() => void start()} pending={starting || starter.pending}>
                  {view.resume ? t("start.new") : t("start.action")}
                </Button>
                <span className={styles.startMeta}>{t("minutes", { minutes: view.minutes })}</span>
              </div>
            </>
          )}
        </Card>

        <Card as="section" className={styles.panel} aria-labelledby="eu-practice-facts">
          <h2 className={styles.panelTitle} id="eu-practice-facts">
            {t("facts.title")}
          </h2>
          <ul className={styles.facts}>
            {FACTS[part].map((fact) => (
              <li key={fact}>
                <span>{t(`facts.${part}.${fact}`)}</span>
              </li>
            ))}
          </ul>
          <p className={styles.partState}>
            {view.card.answers === 0 ? parts("state.none") : <span>{parts("state.count", { answers: view.card.answers })}</span>}
            {view.card.level ? <Pill tone="teal">{parts(`level.${view.card.level}`)}</Pill> : null}
          </p>
        </Card>
      </div>

      <NoticeDialog
        open={noticeOpen}
        onClose={() => setNoticeOpen(false)}
        onAcknowledged={() => {
          setNoticeOpen(false);
        }}
      />
    </div>
  );
}

export function PracticeScreen({ part, initial }: { part: ExamPart; initial: Promise<EuPrefetched<"student.practice_view">> }) {
  const query = useEuQuery("student.practice_view", { part }, { initial });
  if (query.error) return <ProblemState error={query.error} onRetry={() => void query.refresh()} retrying={query.fetching} />;
  if (!query.data) return <PracticeSkeleton />;
  return <Practice key={part} view={query.data} />;
}
