"use client";

/**
 * Aria's live voice in the room, under her: the student's switch, whether
 * Aria hears her, one line on how the voice is doing, and Aria's words as
 * captions.
 *
 * The captions follow her as she speaks, on screen only (they change many
 * times a second); each finished utterance also goes to a polite region,
 * once, for a screen reader or a braille display. Her speaking and listening
 * are shown by the mind and never announced, so a screen reader does not
 * talk over her. A voice that cannot be opened says so in one calm line:
 * the room goes on as before, with the questions read aloud and the
 * recorder.
 */
import { useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";
import { MessageIcon, MicIcon, MicOffIcon } from "@/components/podtask/icons";
import { AriaStage } from "@/components/english-unit/aria/aria-stage";
import type { AriaState } from "@/components/english-unit/aria/aria-state";
import { Button, En } from "@/components/english-unit/ui/ui";
import type { Mic } from "./use-devices";
import type { LiveRoom } from "./use-live-voice";
import styles from "./room.module.css";

/** Problems the student can do nothing about: no "try again". */
const FINAL = new Set(["not_supported", "not_configured", "no_ai_consent"]);

/** Aria's mind, breathing with her live voice while it plays; otherwise the stage as it always was. */
export function LiveAriaStage({ live, state, size }: { live: LiveRoom; state: AriaState; size: string }) {
  const level = useSyncExternalStore(live.room.subscribeLevel, live.room.getLevel, () => 0);
  return <AriaStage state={state} size={size} level={live.snapshot.speaking ? level : undefined} />;
}

export function LivePanel({ live, mic, noticeNeeded, onNotice, compact, finished }: { live: LiveRoom; mic: Mic; noticeNeeded: boolean; onNotice(): void; compact: boolean; finished: boolean }) {
  const t = useTranslations("euSession.live");
  const { snapshot, on, offered, needsMic, joining, waiting, room } = live;

  if (noticeNeeded) {
    return (
      <div className={styles.live} data-compact={compact ? "true" : undefined} data-eu-navy={compact ? undefined : ""}>
        <p className={styles.liveLine}>{t("notice")}</p>
        <Button tone="secondary" size="small" onClick={onNotice}>
          {t("readNotice")}
        </Button>
      </div>
    );
  }
  // Over: nothing to switch on, once her goodbye is done.
  if (!offered || (finished && snapshot.status === "off")) return null;

  const connected = snapshot.status === "live";
  const opening = snapshot.status === "connecting" || snapshot.status === "reconnecting";
  const problem = snapshot.status === "failed" ? (snapshot.problem ?? "voice_unavailable") : null;

  let line: string | null = null;
  if (!on) line = null;
  else if (waiting) line = t("willJoin");
  else if (needsMic) line = t("needsMic");
  else if (problem) line = t(`problem.${problem}`);
  else if (joining || snapshot.status === "connecting") line = t("connecting");
  else if (snapshot.status === "reconnecting") line = t("reconnecting");
  else if (connected) line = snapshot.deaf ? t("deaf") : t("talk");

  return (
    <div className={styles.live} data-compact={compact ? "true" : undefined} data-eu-navy={compact ? undefined : ""}>
      <div className={styles.liveControls}>
        <button type="button" className={styles.liveSwitch} aria-pressed={on} onClick={() => live.setOn(!on)}>
          <MessageIcon size={18} aria-hidden />
          {t("switch")}
          <span className={styles.liveDot} aria-hidden />
        </button>
        {on && (connected || opening) ? (
          <button type="button" className={styles.liveSwitch} aria-pressed={!snapshot.deaf} onClick={() => room.setHearing(snapshot.deaf)}>
            {snapshot.deaf ? <MicOffIcon size={18} aria-hidden /> : <MicIcon size={18} aria-hidden />}
            {t("hearing")}
          </button>
        ) : null}
      </div>
      <p className={styles.liveLine} role="status">
        {line ?? " "}
      </p>
      {on && needsMic ? (
        <Button tone="secondary" size="small" icon={<MicIcon size={18} />} onClick={() => void mic.open()} pending={mic.status === "opening"}>
          {t("micOn")}
        </Button>
      ) : null}
      {on && problem === "notice_not_read" ? (
        <Button tone="secondary" size="small" onClick={onNotice}>
          {t("readNotice")}
        </Button>
      ) : on && problem && !FINAL.has(problem) ? (
        <Button tone="secondary" size="small" onClick={() => room.retry()}>
          {t("retry")}
        </Button>
      ) : null}
      {connected && snapshot.caption !== "" ? (
        <En as="p" className={styles.caption}>
          <span aria-hidden>{snapshot.caption}</span>
        </En>
      ) : null}
      <div className={styles.visuallyHidden} role="log" aria-live="polite" aria-label={t("captionsLabel")}>
        {snapshot.said ? <En>{snapshot.said}</En> : null}
      </div>
    </div>
  );
}
