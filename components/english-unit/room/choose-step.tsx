"use client";

/**
 * Choosing one of two sets. Aria reads both, the one being read is marked,
 * and each has one button. In practice and learning the student may ask for
 * two other sets; the exam form is locked (the server refuses a swap there).
 */
import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { UiLocale } from "@/lib/english-unit/types";
import { RefreshIcon, VolumeIcon } from "@/components/podtask/icons";
import { Button, Card, Pill } from "@/components/english-unit/ui/ui";
import { SetText, useReadOnEntry, useStepFocus } from "./room-parts";
import type { BarRender, ChooseStepView, RoomTools } from "./room-tools";
import styles from "./room.module.css";

/** Lines per set when a set is read as written: the lead-in and its two questions. */
const LINES_PER_SET = 3;

export function ChooseStep({ tools, step, bar }: { tools: RoomTools; step: ChooseStepView; bar: BarRender }) {
  const t = useTranslations("euSession.choose");
  const locale = useLocale() as UiLocale;
  const { view, voice, voiceState, busy } = tools;
  const titleRef = useStepFocus<HTMLHeadingElement>();
  const [picked, setPicked] = useState<string | null>(null);
  // In the exam the lines are heard once; a replay is help, and the exam has none.
  const [heard, setHeard] = useState(false);
  // Exam lines are the simulation's fixed script: they do not map line by line onto the cards.
  const scripted = view.mode === "exam";
  // Keywords only while the questions can be heard; a device that cannot read them shows the wording.
  const show = view.question_text === "keywords" && voiceState !== "unavailable" ? "keywords" : "shown";
  const line = voice.speaking && !scripted ? voice.line : null;

  useReadOnEntry(tools, step.say, true, () => setHeard(true));

  async function choose(setId: string) {
    setPicked(setId);
    voice.speaker.prime();
    await tools.act("choose", "student.set_choose", { session_id: view.id, set_id: setId });
  }

  function listen() {
    voice.speaker.prime();
    void tools.say(step.say);
  }

  return (
    <>
      <div className={styles.body}>
        <h2 ref={titleRef} tabIndex={-1} className={styles.stepTitle}>
          {t("title")}
        </h2>
        <p className={styles.lead}>{t("lead")}</p>
        <div className={styles.options}>
          {step.options.map((option, index) => {
            const first = index * LINES_PER_SET;
            const reading = line !== null && line >= first && line < first + LINES_PER_SET ? line - first : null;
            const labelId = `eu-option-${index}`;
            return (
              <Card as="article" key={option.set_id} className={styles.option} data-reading={reading !== null ? "true" : undefined} aria-labelledby={labelId}>
                <div className={styles.cardHead}>
                  <h3 id={labelId} className={styles.cardLabel}>
                    {t("option", { n: index + 1 })}
                  </h3>
                  {option.topic ? <Pill tone="sand">{option.topic[locale]}</Pill> : null}
                </div>
                <div className={styles.optionText}>
                  <SetText set={option} show={show} reading={reading} />
                </div>
                <Button tone="secondary" block onClick={() => choose(option.set_id)} pending={busy === "choose" && picked === option.set_id} disabled={busy !== null && busy !== "choose"}>
                  {t("pick", { n: index + 1 })}
                </Button>
              </Card>
            );
          })}
        </div>
        {scripted ? null : (
          <div>
            <Button tone="text" icon={<RefreshIcon />} onClick={() => void tools.act("swap", "student.set_swap", { session_id: view.id })} pending={busy === "swap"} disabled={busy !== null && busy !== "swap"}>
              {t("swap")}
            </Button>
          </div>
        )}
      </div>
      {bar({
        centre:
          scripted && heard ? undefined : (
            <Button tone="secondary" icon={<VolumeIcon />} onClick={listen} disabled={voice.speaking || voiceState === "unavailable"}>
              {voice.speaking ? t("reading") : t("listen")}
            </Button>
          ),
        hint: voiceState === "unavailable" ? t("noVoice") : voiceState === "blocked" ? t("blocked") : undefined,
      })}
    </>
  );
}
