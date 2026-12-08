"use client";

/**
 * One question set as a reviewer needs it: the lead-in and the questions as
 * a student hears them, the words that stay on screen in a simulation, what
 * a full answer includes (with the moment of the clip that establishes it),
 * the evaluator's notes, the help, and the set's own review and publication.
 *
 * Mounted on a clip's page for each set the clip offers, and on a set's own
 * page. Both read the same view (`content.set_view`), so they never differ.
 */
import { useId } from "react";
import { useTranslations } from "next-intl";
import { useEuQuery } from "@/lib/english-unit/client/provider";
import type { EuQuestionSetRow } from "@/lib/english-unit/types";
import { PlayIcon } from "@/components/podtask/icons";
import { Button, Card, En, Notice, Skeleton, SrOnly } from "@/components/english-unit/ui/ui";
import { clock, ContentControls, StatusPanel, StatusPills } from "./content-parts";
import styles from "./content.module.css";

// Set 1 is answered from the clip alone, and its help only says where to look or listen (VIDEO-LIBRARY.md, sections 4 and 6).
const CHECKLIST_C1 = ["setC.questions1", "setC.elements", "setC.help1", "common.sensitive", "common.keywords"] as const;
const CHECKLIST_C2 = ["setC.questions2", "setC.elements", "setC.help2", "common.sensitive", "common.keywords"] as const;
const CHECKLIST_AB = ["setAB.questions", "setAB.elements", "setAB.help", "common.sensitive", "common.keywords"] as const;

function AnswerKey({ set, onSeek }: { set: EuQuestionSetRow; onSeek?: (at: number) => void }) {
  const t = useTranslations("euContent.set");
  const key = set.answer_key;
  if (!key) return <p className={styles.muted}>{t("noAnswerKey")}</p>;
  return (
    <div className={styles.block}>
      <h4 className={styles.blockTitle}>{t("answerKey")}</h4>
      <ol className={styles.keyList}>
        {key.questions.map((question, index) => (
          <li key={index}>
            <p className={styles.keyFor}>{t("forQuestion", { n: index + 1 })}</p>
            <ul className={styles.elements}>
              {question.expected.map((element) => (
                <li key={element.id} className={styles.element}>
                  <div className={styles.elementHead}>
                    <En as="p">{element.element}</En>
                    {element.open ? <span className={styles.tag}>{t("open")}</span> : null}
                    {element.video_time && onSeek ? (
                      <Button tone="quiet" size="small" icon={<PlayIcon size={14} />} onClick={() => onSeek(element.video_time!.from)}>
                        <SrOnly>{t("playFrom")} </SrOnly>
                        <span dir="ltr">
                          {clock(element.video_time.from)}–{clock(element.video_time.to)}
                        </span>
                      </Button>
                    ) : element.video_time ? (
                      <span className={styles.tag} dir="ltr">
                        {clock(element.video_time.from)}–{clock(element.video_time.to)}
                      </span>
                    ) : null}
                  </div>
                  {element.alternatives.length > 0 ? (
                    <div className={styles.alternatives}>
                      <span className={styles.muted}>{t("alternatives")}</span>
                      <ul>
                        {element.alternatives.map((alternative) => (
                          <En as="li" key={alternative}>
                            {alternative}
                          </En>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
            {question.notes ? (
              <p className={styles.notes}>
                <span className={styles.muted}>{t("notes")} </span>
                <En>{question.notes}</En>
              </p>
            ) : null}
          </li>
        ))}
      </ol>
      {key.guidance.length > 0 ? (
        <>
          <h4 className={styles.blockTitle}>{t("guidance")}</h4>
          <ul className={styles.bullets}>
            {key.guidance.map((line) => (
              <En as="li" key={line}>
                {line}
              </En>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}

function Support({ set }: { set: EuQuestionSetRow }) {
  const t = useTranslations("euContent.set");
  const support = set.support;
  if (!support) return null;
  return (
    <details className={styles.more}>
      <summary>{t("support")}</summary>
      <div className={styles.block}>
        <h4 className={styles.blockTitle}>{t("simpler")}</h4>
        <ol className={styles.bullets}>
          {support.simpler.map((line, index) => (
            <En as="li" key={index}>
              {line}
            </En>
          ))}
        </ol>
        {support.ideas.length > 0 ? (
          <>
            <h4 className={styles.blockTitle}>{t("ideas")}</h4>
            <ul className={styles.bullets}>
              {support.ideas.map((line) => (
                <En as="li" key={line}>
                  {line}
                </En>
              ))}
            </ul>
          </>
        ) : null}
        {support.language.length > 0 ? (
          <>
            <h4 className={styles.blockTitle}>{t("language")}</h4>
            <ul className={styles.chips}>
              {support.language.map((line) => (
                <En as="li" key={line}>
                  {line}
                </En>
              ))}
            </ul>
          </>
        ) : null}
      </div>
    </details>
  );
}

export function SetPanel({ setId, onSeek }: { setId: string; onSeek?: (at: number) => void }) {
  const t = useTranslations("euContent.set");
  const titleId = useId();
  const query = useEuQuery("content.set_view", { set_id: setId });

  if (query.loading) {
    return (
      <Card className={styles.panel} aria-busy="true">
        <Skeleton width="40%" height={22} />
        <Skeleton height={64} />
        <Skeleton height={120} />
      </Card>
    );
  }
  if (!query.data) {
    return (
      <Notice
        tone="error"
        action={
          <Button tone="secondary" size="small" onClick={() => void query.refresh()} pending={query.fetching}>
            {t("retry")}
          </Button>
        }
      >
        {t("notLoaded")}
      </Notice>
    );
  }

  const { set, status, reviews } = query.data;
  const title = set.part === "C" && set.set_no ? t("setNo", { no: set.set_no }) : set.key;
  return (
    <Card as="section" className={styles.panel} aria-labelledby={titleId}>
      <div className={styles.panelHead}>
        <h3 className={styles.panelTitle} id={titleId}>
          {title}
          {set.part === "C" && set.set_no ? <span className={styles.panelSub}>{t(`setKind.${set.set_no}`)}</span> : null}
        </h3>
        <StatusPills review={set.review_status} publication={set.publication_status} bank={set.bank} levels={set.levels} />
        <p className={styles.meta}>
          <En className={styles.code}>{set.key}</En>
          {" · "}
          {t("version", { n: set.content_version })}
          {set.sensitive ? ` · ${t("sensitive")}` : ""}
        </p>
      </div>

      <div className={styles.block}>
        <h4 className={styles.blockTitle}>{t("asHeard")}</h4>
        <En as="p">{set.intro}</En>
        <ol className={styles.questions}>
          {set.questions.map((question, index) => (
            <li key={index}>
              <En as="p">{question}</En>
              {set.keywords && set.keywords[index].length > 0 ? (
                <p className={styles.keywords}>
                  <span className={styles.muted}>{t("keywords")} </span>
                  {set.keywords[index].map((word) => (
                    <En key={word} className={styles.keyword}>
                      {word}
                    </En>
                  ))}
                </p>
              ) : null}
            </li>
          ))}
        </ol>
      </div>

      <AnswerKey set={set} onSeek={onSeek} />
      <Support set={set} />

      <StatusPanel status={status} reviews={reviews} />
      <ContentControls
        kind="set"
        row={set}
        fetching={query.fetching}
        refresh={query.refresh}
        checklist={set.part !== "C" ? CHECKLIST_AB : set.set_no === 2 ? CHECKLIST_C2 : CHECKLIST_C1}
        publishNote={set.part === "C" ? t("publishWithClip") : undefined}
      />
    </Card>
  );
}
