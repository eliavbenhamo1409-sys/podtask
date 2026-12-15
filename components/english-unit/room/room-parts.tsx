"use client";

/**
 * Small pieces the room's steps share: a set as the student sees it, the
 * microphone's level, and the two things every step does when it appears
 * (moves focus to its title, and is presented once: by Aria's live voice
 * when she is in the room, otherwise read aloud by the screen).
 */
import { useEffect, useRef } from "react";
import type { StepPresenter } from "@/lib/english-unit/client/live-voice-core";
import type { MicRecorder } from "@/lib/english-unit/client/recorder";
import type { SpeakOutcome } from "@/lib/english-unit/client/speech";
import type { SetPromptView } from "@/lib/english-unit/types";
import { En, Pill, cx } from "@/components/english-unit/ui/ui";
import type { RoomTools } from "./room-tools";
import styles from "./room.module.css";

/**
 * The lead-in and the two questions of a set, or only their keywords when
 * the exam shows keywords. `reading` marks the line Aria is reading now
 * (0 the lead-in, 1 and 2 the questions).
 */
export function SetText({ set, show, reading = null }: { set: SetPromptView; show: "shown" | "keywords"; reading?: number | null }) {
  const keywords = show === "keywords" ? set.keywords : null;
  return (
    <>
      {keywords ? null : (
        <En as="p" className={cx(styles.intro, reading === 0 && styles.reading)}>
          {set.intro}
        </En>
      )}
      {/* English questions read left to right, with each number on the left of its question. */}
      <ol className={styles.questions} lang="en" dir="ltr">
        {[0, 1].map((index) => (
          <li key={index} className={cx(styles.question, reading === index + 1 && styles.reading)}>
            <span className={styles.questionNo} aria-hidden>
              {index + 1}
            </span>
            {keywords ? (
              <span className={styles.keywords}>
                {keywords[index].map((word) => (
                  <Pill key={word}>
                    <En>{word}</En>
                  </Pill>
                ))}
              </span>
            ) : (
              <En>{set.questions[index]}</En>
            )}
          </li>
        ))}
      </ol>
    </>
  );
}

/**
 * The microphone's level as a bar that follows the voice. It is drawn
 * outside React (the bar's transform), so speaking re-renders nothing.
 * `onVoice` is called once, when a voice was clearly heard.
 */
export function LevelMeter({ recorder, active, onVoice, className }: { recorder: MicRecorder; active: boolean; onVoice?: () => void; className?: string }) {
  const fill = useRef<HTMLSpanElement>(null);
  const heard = useRef(onVoice);
  useEffect(() => {
    heard.current = onVoice;
  });

  useEffect(() => {
    const bar = fill.current;
    if (!bar) return;
    if (!active) {
      bar.style.transform = "scaleX(0)";
      return;
    }
    let loud = 0;
    let told = false;
    const draw = () => {
      const level = recorder.level;
      // Speech is quiet in numbers (about 0.02 to 0.3): a square root makes the bar move the way a voice sounds.
      bar.style.transform = `scaleX(${Math.min(1, Math.sqrt(level) * 1.8).toFixed(3)})`;
      loud = level > 0.03 ? loud + 1 : 0;
      if (!told && loud >= 4) {
        told = true;
        heard.current?.();
      }
    };
    // With reduced motion the bar still shows the level (it is information), only less often.
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const timer = setInterval(draw, 200);
      return () => clearInterval(timer);
    }
    let frame = 0;
    const loop = () => {
      draw();
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [active, recorder]);

  return (
    <span className={cx(styles.meter, className)} aria-hidden>
      <span ref={fill} className={styles.meterFill} />
    </span>
  );
}

/** Moves focus to a step's title when the step appears, so that a screen reader says where the student is. */
export function useStepFocus<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
  }, []);
  return ref;
}

/**
 * Presents a step once, when it appears, and stops when it goes.
 *
 * With Aria's live voice in the room she presents the step herself: once
 * she has had her turn (`RoomVoice.quiet`) the step settles as hers, and
 * nothing is read aloud. With no live voice (an exam, a voice that is off
 * or could not open) the screen reads the lines aloud, word for word, as
 * before. Either is left out when the student has meanwhile started an
 * answer or a reading of her own.
 *
 * A step that was hers, and that she had not presented when her voice
 * failed for good (the connection dropped and did not come back), is read
 * aloud by the screen then: no step is left with nobody to present it.
 * So is a learning step whose clip ends after her voice has failed: there
 * the questions are asked after the clip (`RoomVoice.stepRenewed`). Never
 * into a clip (the step is read when the clip stops), and not once the
 * student has started an answer or a reading of her own. A voice the
 * student switched off herself reads nothing: the step is written on the
 * screen, and "hear again" is hers to press.
 *
 * `onDone` runs when the screen read every line to the end. `onSettled`
 * runs once the step is ready for a conversation, with who presents it
 * (`StepPresenter`): Aria, the screen that has just read it, or nobody now
 * (it is written on the screen). A step that presents nothing on arrival
 * (`enabled` false, or no lines) settles at once as written.
 */
export function useReadOnEntry(tools: Pick<RoomTools, "say" | "voice" | "live" | "mic">, lines: readonly string[], enabled: boolean, onDone?: () => void, onSettled?: (presenter: StepPresenter) => void) {
  const { say } = tools;
  const { speaker } = tools.voice;
  const { room } = tools.live;
  const { recorder } = tools.mic;
  const text = lines.join("\n");
  const done = useRef(onDone);
  const settled = useRef(onSettled);
  useEffect(() => {
    done.current = onDone;
    settled.current = onSettled;
  });

  useEffect(() => {
    if (!enabled || text === "") {
      settled.current?.("written");
      return () => room.stepLeft();
    }
    let live = true;
    // The step was given to Aria to present, and the screen has not read it.
    let hers = false;
    // Her voice has failed for good and the step is not presented: the screen reads it, as in a room without her. Looked at when her voice changes, when the floor is freed and when the step is to be presented anew (`RoomVoice.subscribe`).
    const rescue = () => {
      // Not into a clip: the step is read when it stops. A step she has presented is left alone, unless its clip ends later.
      if (!live || !hers || room.getSnapshot().status !== "failed" || room.holds("clip") || room.presentedStep()) return;
      hers = false;
      if (recorder.isRecording || room.holds("recording") || speaker.getSnapshot().speaking) return;
      void say(text.split("\n")).then((outcome) => {
        if (!live || outcome !== "done") return;
        done.current?.();
        settled.current?.("screen");
      });
    };
    const unsubscribe = room.subscribe(rescue);
    void room
      .quiet()
      .then(async (): Promise<StepPresenter> => {
        if (!live || recorder.isRecording || speaker.getSnapshot().speaking) return "written";
        // Aria is in the room: the step is hers to present, in conversation.
        if (room.leads()) return "aria";
        const outcome: SpeakOutcome = await say(text.split("\n"));
        if (outcome !== "done") return "written";
        if (live) done.current?.();
        return "screen";
      })
      .then((presenter) => {
        if (!live) return;
        settled.current?.(presenter);
        hers = presenter === "aria";
        // Her voice may have failed while the step was settling.
        rescue();
      });
    return () => {
      live = false;
      unsubscribe();
      speaker.stop();
      // The step is left: a voice that joins from here on is not told of it.
      room.stepLeft();
    };
  }, [enabled, say, speaker, room, recorder, text]);
}
