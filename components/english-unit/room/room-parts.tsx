"use client";

/**
 * Small pieces the room's steps share: a set as the student sees it, the
 * microphone's level, and the two things every step does when it appears
 * (moves focus to its title, and reads its lines aloud once).
 */
import { useEffect, useRef } from "react";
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
 * Reads a step's lines aloud once, when it appears, and stops when it goes.
 * With Aria's live voice on, the reading waits until she has had her turn
 * (`RoomVoice.quiet`), and is left out when the student has meanwhile
 * started an answer or a reading of her own. `onDone` runs when every line
 * was read to the end. `onSettled` runs once the step is ready for a
 * conversation: after the reading ends in any way (`read` says whether every
 * line was heard), or at once when nothing is read.
 */
export function useReadOnEntry(tools: Pick<RoomTools, "say" | "voice" | "live" | "mic">, lines: readonly string[], enabled: boolean, onDone?: () => void, onSettled?: (read: boolean) => void) {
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
      settled.current?.(false);
      return () => room.stepLeft();
    }
    let live = true;
    void room
      .quiet()
      .then((): Promise<SpeakOutcome> | SpeakOutcome => {
        if (!live || recorder.isRecording || speaker.getSnapshot().speaking) return "stopped";
        return say(text.split("\n"));
      })
      .then((outcome) => {
        if (!live) return;
        if (outcome === "done") done.current?.();
        settled.current?.(outcome === "done");
      });
    return () => {
      live = false;
      speaker.stop();
      // The step is left: a voice that joins from here on is not told of it.
      room.stepLeft();
    };
  }, [enabled, say, speaker, room, recorder, text]);
}
