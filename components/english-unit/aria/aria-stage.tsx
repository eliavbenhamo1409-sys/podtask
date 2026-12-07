"use client";

/**
 * Aria's presence: the product's neural mind, driven only by what is really
 * happening.
 *
 *   idle          nothing is happening
 *   listening     the microphone is recording
 *   processing    something is really being worked on (an upload, a save)
 *   speaking      sound is really coming out (between the speech engine's
 *                 start and end events)
 *   reconnecting  the connection dropped and a request is being tried again
 *   completed     the session is over (the yellow check)
 *
 * The mind never cycles by itself here (`ambient` is not used), so it can
 * never look busy when nothing is going on. The canvas is loaded after the
 * page and sits on a still ring of the same size, so nothing moves when it
 * arrives; with reduced motion the mind draws one still frame.
 */
import dynamic from "next/dynamic";
import { CheckBadge } from "@/components/podtask/check-badge";
import type { MindState, MindTone } from "@/components/podtask/neural-mind";
import { cx } from "@/components/english-unit/ui/ui";
import styles from "./aria.module.css";

const NeuralMind = dynamic(() => import("@/components/podtask/neural-mind").then((module) => module.NeuralMind), { ssr: false });

export type AriaState = "idle" | "listening" | "processing" | "speaking" | "reconnecting" | "completed";

const MIND: Record<AriaState, MindState> = {
  idle: "idle",
  listening: "listening",
  processing: "thinking",
  speaking: "speaking",
  reconnecting: "idle",
  completed: "idle",
};

/** `size` is a CSS length (a number is pixels), so that the stage can follow the screen's width without a script. */
export function AriaStage({ state = "idle", size = 200, tone = "night", className }: { state?: AriaState; size?: number | string; tone?: MindTone; className?: string }) {
  return (
    <div className={cx(styles.stage, className)} style={{ inlineSize: size, blockSize: size }} data-state={state} data-tone={tone} aria-hidden>
      <span className={styles.ring} />
      <NeuralMind size={size} state={MIND[state]} tone={tone} />
      {state === "completed" ? (
        <span className={styles.done}>
          <CheckBadge size={44} />
        </span>
      ) : null}
    </div>
  );
}
