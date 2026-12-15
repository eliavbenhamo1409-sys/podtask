import type { ReactNode } from "react";
import styles from "./shell.module.css";

/**
 * The frame of a session. The dashboard is gone on purpose: during a
 * conversation there is only the conversation.
 */
export function RoomShell({ children }: { children: ReactNode }) {
  return (
    <div className={styles.room}>
      <main id="eu-main" className={styles.roomMain} tabIndex={-1}>
        {children}
      </main>
    </div>
  );
}
