"use client";

/**
 * Choosing one of two sets. Each has one button. In practice and learning
 * the student may ask for two other sets; the exam form is locked (the
 * server refuses a swap there).
 *
 * With Aria's live voice in the room she offers the two sets herself and
 * asks which the student would like: the room's note gives her both as the
 * screen shows them. A choice the student says aloud runs the same code as
 * the buttons here (`chooseByVoice`), so the server checks it as it checks a
 * press. With no live voice (an exam, a voice that is off) the screen reads
 * both sets aloud and marks the one being read. "Hear again" reads them
 * word for word either way; other help waits for an answer.
 */
import { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { helpUsedNote, stepNote, type ChoiceOutcome, type HelpOutcome, type NoteStep, type SetChoice } from "@/lib/english-unit/client/live-voice-core";
import type { HelpAction, UiLocale } from "@/lib/english-unit/types";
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
  const { room } = tools.live;
  const titleRef = useStepFocus<HTMLHeadingElement>();
  const [picked, setPicked] = useState<string | null>(null);
  // In the exam the lines are heard once; a replay is help, and the exam has none.
  const [heard, setHeard] = useState(false);
  // Exam lines are the simulation's fixed script: they do not map line by line onto the cards.
  const scripted = view.mode === "exam";
  // Keywords only while the questions can be heard; a device that cannot read them shows the wording.
  const show = view.question_text === "keywords" && voiceState !== "unavailable" ? "keywords" : "shown";
  const line = voice.speaking && !scripted ? voice.line : null;

  // Aria is told both sets as the screen shows them: she offers them herself, or hears that the screen has read them.
  const noted: NoteStep = { kind: "choose", response: step.response, options: step.options };
  useReadOnEntry(
    tools,
    step.say,
    true,
    () => setHeard(true),
    (presenter) => room.stepSettled(stepNote(noted, presenter), stepNote(noted, presenter, true)),
  );

  /** A set's button. Resolves whether the server took the choice. */
  async function choose(setId: string): Promise<boolean> {
    setPicked(setId);
    return (await tools.act("choose", "student.set_choose", { session_id: view.id, set_id: setId })) !== null;
  }

  /** "Show two other sets". */
  async function swap(): Promise<boolean> {
    return (await tools.act("swap", "student.set_swap", { session_id: view.id })) !== null;
  }

  function press(setId: string) {
    // A press is the moment a browser allows speaking: what follows may be read aloud.
    voice.speaker.prime();
    void choose(setId);
  }

  function listen() {
    voice.speaker.prime();
    void tools.say(step.say).then((outcome) => {
      // Aria did not hear the reading: she is told it happened.
      if (outcome === "done") room.note(helpUsedNote("repeat_question", null));
    });
  }

  /**
   * The student told Aria which set she chooses, or asked for other sets:
   * exactly what the buttons do, with their guards (one change at a time,
   * and the server refuses a set it did not offer).
   */
  async function chooseByVoice(choice: SetChoice): Promise<ChoiceOutcome> {
    if (busy !== null) return { kind: "busy" };
    if (choice === "other") {
      if (scripted) return { kind: "failed" };
      return (await swap()) ? { kind: "swapped" } : { kind: "failed" };
    }
    const index = choice === "1" ? 0 : 1;
    const option = step.options[index];
    if (!option) return { kind: "no_such_option" };
    return (await choose(option.set_id)) ? { kind: "chosen", option: index + 1 } : { kind: "failed" };
  }

  /** Aria asks for help before a set is chosen: she may have both sets read again; anything else is for an answer. */
  async function helpByVoice(action: HelpAction): Promise<HelpOutcome> {
    if (action !== "repeat_question") return { kind: "no_answer" };
    if (voiceState === "unavailable") return { kind: "read_again", read: false };
    const outcome = await tools.say(step.say);
    if (outcome === "done") setHeard(true);
    return { kind: "read_again", read: outcome === "done" };
  }
  // What Aria asks of this step, in its latest version (the handlers outlive a render).
  const latest = useRef({ helpByVoice, chooseByVoice });
  useEffect(() => {
    latest.current = { helpByVoice, chooseByVoice };
  });
  useEffect(() => {
    const help = room.handleHelp((action) => latest.current.helpByVoice(action));
    const choice = room.handleChoice((choice) => latest.current.chooseByVoice(choice));
    return () => {
      help();
      choice();
    };
  }, [room]);

  return (
    <>
      <div className={styles.body}>
        <h2 ref={titleRef} tabIndex={-1} className={styles.stepTitle}>
          {t("title")}
        </h2>
        <p className={styles.lead}>{tools.live.leading ? t("leadLive") : t("lead")}</p>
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
                <Button tone="secondary" block onClick={() => press(option.set_id)} pending={busy === "choose" && picked === option.set_id} disabled={busy !== null && busy !== "choose"}>
                  {t("pick", { n: index + 1 })}
                </Button>
              </Card>
            );
          })}
        </div>
        {scripted ? null : (
          <div>
            <Button tone="text" icon={<RefreshIcon />} onClick={() => void swap()} pending={busy === "swap"} disabled={busy !== null && busy !== "swap"}>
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
