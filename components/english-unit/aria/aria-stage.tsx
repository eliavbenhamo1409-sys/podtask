"use client";

/**
 * Aria's presence: the product's neural mind, driven only by what is really
 * happening.
 *
 *   idle          nothing is happening
 *   listening     the microphone is recording
 *   processing    something is really being worked on (an upload, a save)
 *   speaking      sound is really coming out (between the speech engine's
 *                 start and end events, or while the live voice's audio
 *                 is above its speech threshold)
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
import { MIND_OF, type AriaState } from "./aria-state";
import styles from "./aria.module.css";

export type { AriaState } from "./aria-state";

const NeuralMind = dynamic(() => import("@/components/podtask/neural-mind").then((module) => module.NeuralMind), { ssr: false });

const MIND: Readonly<Record<AriaState, MindState>> = MIND_OF;

/**
 * `size` is a CSS length (a number is pixels), so that the stage can follow
 * the screen's width without a script. `level` is the live voice's level
 * while it plays (0..~0.25): the mind breathes with it; without it,
 * speaking breathes on its own.
 */
export function AriaStage({ state = "idle", size = 200, tone = "night", level, className }: { state?: AriaState; size?: number | string; tone?: MindTone; level?: number; className?: string }) {
  return (
    <div className={cx(styles.stage, className)} style={{ inlineSize: size, blockSize: size }} data-state={state} data-tone={tone} aria-hidden>
      <span className={styles.ring} />
      <NeuralMind size={size} state={MIND[state]} tone={tone} level={level} />
      {state === "completed" ? (
        <span className={styles.done}>
          <CheckBadge size={44} />
        </span>
      ) : null}
    </div>
  );
}
