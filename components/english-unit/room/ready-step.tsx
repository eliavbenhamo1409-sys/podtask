"use client";

/**
 * Before the first question: the equipment check, as three numbered steps
 * with one action each (the microphone, Aria's voice, begin). The step to
 * do now has the teal ring, a done step the yellow check.
 *
 * The voice check plays what will read the questions: the device's own
 * voice, or, before a simulation whose lines were recorded in advance, the
 * first line of its instructions in that recorded voice (`recordedSample`).
 *
 * A session that has begun and only needs its answer opened again (a call
 * that was cut short) shows one line and the same "begin" action.
 */
import { useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { MicIcon, VolumeIcon } from "@/components/podtask/icons";
import { CheckBadge } from "@/components/podtask/check-badge";
import { recordedSample } from "@/lib/english-unit/client/reading-plan";
import { Button, Card, En } from "@/components/english-unit/ui/ui";
import { LevelMeter, useStepFocus } from "./room-parts";
import { clockText, type BarRender, type ReadyStepView, type RoomTools } from "./room-tools";
import styles from "./room.module.css";

type CheckState = "upcoming" | "current" | "done";

function Check({ no, state, title, line, action }: { no: number; state: CheckState; title: string; line: ReactNode; action?: ReactNode }) {
  return (
    <li className={styles.check} data-state={state}>
      <span className={styles.checkNo} aria-hidden>
        {state === "done" ? <CheckBadge size={30} /> : no}
      </span>
      <span className={styles.checkText}>
        <span className={styles.checkTitle}>{title}</span>
        <span className={styles.checkLine}>{line}</span>
      </span>
      {action ? <span className={styles.checkAction}>{action}</span> : null}
    </li>
  );
}

export function ReadyStep({ tools, step, bar }: { tools: RoomTools; step: ReadyStepView; bar: BarRender }) {
  const t = useTranslations("euSession.ready");
  const device = useTranslations("euDevice");
  const { view, mic, voice, voiceState, busy } = tools;
  const titleRef = useStepFocus<HTMLHeadingElement>();
  const [heard, setHeard] = useState(false);
  const [testing, setTesting] = useState(false);
  const fresh = view.status === "created";
  const micOn = mic.status === "on";
  const voiceChecked = voiceState === "ok" || voiceState === "unavailable";

  async function begin() {
    // A press is the moment a browser allows speaking: the questions that follow may be read aloud.
    voice.speaker.prime();
    if (!micOn && !(await mic.open())) return;
    await tools.act("begin", "student.session_begin", { session_id: view.id });
  }

  async function testVoice() {
    voice.speaker.prime();
    setTesting(true);
    await tools.say([recordedSample(view) ?? device("voice.sample")]);
    setTesting(false);
  }

  const beginButton = (
    <Button size="large" onClick={begin} pending={busy === "begin"} disabled={fresh && !micOn}>
      {fresh ? t("begin") : t("continue")}
    </Button>
  );

  if (!fresh) {
    return (
      <>
        <div className={styles.body}>
          <h2 ref={titleRef} tabIndex={-1} className={styles.stepTitle}>
            {t("again.title")}
          </h2>
          <p className={styles.lead}>{t("again.line")}</p>
        </div>
        {bar({ centre: beginButton })}
      </>
    );
  }

  const micLine = micOn ? (heard ? device("mic.heard") : device("mic.speak")) : device(`mic.${mic.status}`);
  const voiceLine = device(`voice.${testing ? "playing" : voiceState}`);
  const timed = view.clock.limit_seconds;

  return (
    <>
      <div className={styles.body}>
        <h2 ref={titleRef} tabIndex={-1} className={styles.stepTitle}>
          {t("title")}
        </h2>
        <p className={styles.lead}>{timed ? t("leadTimed", { time: clockText(timed) }) : t("lead")}</p>
        <ol className={styles.checks}>
          <Check
            no={1}
            state={micOn ? "done" : "current"}
            title={device("mic.title")}
            line={micLine}
            action={
              micOn ? (
                <LevelMeter recorder={mic.recorder} active onVoice={() => setHeard(true)} />
              ) : (
                <Button tone="secondary" icon={<MicIcon size={18} />} onClick={() => void mic.open()} pending={mic.status === "opening"}>
                  {device(mic.status === "off" || mic.status === "opening" ? "mic.allow" : "mic.retry")}
                </Button>
              )
            }
          />
          <Check
            no={2}
            state={voiceChecked ? "done" : micOn ? "current" : "upcoming"}
            title={device("voice.title")}
            line={voiceLine}
            action={
              <Button tone="secondary" icon={<VolumeIcon />} onClick={testVoice} pending={testing}>
                {device(voiceChecked ? "voice.again" : "voice.test")}
              </Button>
            }
          />
          <Check no={3} state={micOn ? "current" : "upcoming"} title={t("beginTitle")} line={t(!tools.live.waiting ? "beginLine" : view.mode === "learning" ? "beginLineLive" : "beginLineLivePractice")} />
        </ol>
        {step.say.length > 0 ? (
          <Card className={styles.card}>
            <p className={styles.cardLabel}>{t("instructions")}</p>
            <ol className={styles.script}>
              {step.say.map((line) => (
                <En as="li" key={line}>
                  {line}
                </En>
              ))}
            </ol>
          </Card>
        ) : null}
      </div>
      {bar({ centre: beginButton, hint: micOn ? undefined : t("needMic") })}
    </>
  );
}
