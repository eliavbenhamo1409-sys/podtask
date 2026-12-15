import { Skeleton } from "@/components/english-unit/ui/ui";
import styles from "./room.module.css";

/** The room's shape while the session loads: the same regions at the same sizes, so nothing moves when it arrives. */
export function RoomSkeleton() {
  return (
    <div className={styles.room} aria-busy="true">
      <div className={styles.stage}>
        <div className={styles.top}>
          <Skeleton width={180} height={22} onNavy />
          <Skeleton width={84} height={28} radius={999} onNavy />
        </div>
        <Skeleton width="clamp(112px, 20vw, 168px)" height="clamp(112px, 20vw, 168px)" radius={999} onNavy />
        <Skeleton width={220} height={16} onNavy />
      </div>
      <div className={styles.body}>
        <Skeleton width="40%" height={24} />
        <Skeleton height={160} radius={18} />
      </div>
      <div className={styles.bar}>
        <div className={styles.barRow}>
          <div className={styles.barStart}>
            <Skeleton width={110} height={44} radius={12} />
          </div>
          <div className={styles.barCentre}>
            <Skeleton width={72} height={72} radius={999} />
          </div>
          <div className={styles.barEnd}>
            <Skeleton width={120} height={44} radius={12} />
          </div>
        </div>
        <p className={styles.barHint}>{"\u00A0"}</p>
      </div>
    </div>
  );
}
