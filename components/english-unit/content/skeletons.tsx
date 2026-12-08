/** The content pages' shapes while their views are on their way: the page answers a click at once. */
import { Card, Skeleton } from "@/components/english-unit/ui/ui";
import styles from "./content.module.css";

function Head() {
  return (
    <div className={styles.head}>
      <Skeleton width={140} height={20} />
      <Skeleton width="55%" height={36} />
      <Skeleton width="35%" height={18} />
    </div>
  );
}

export function ContentLibrarySkeleton() {
  return (
    <div className={styles.page} aria-busy="true">
      <Head />
      <div className={styles.twoCol}>
        <Card className={styles.panel}>
          <Skeleton width="40%" height={22} />
          <Skeleton height={56} />
        </Card>
        <Card className={styles.panel}>
          <Skeleton width="40%" height={22} />
          <Skeleton height={56} />
        </Card>
      </div>
      <div className={styles.group}>
        <Skeleton width="30%" height={24} />
        {[0, 1, 2].map((key) => (
          <Skeleton key={key} height={96} radius={20} />
        ))}
      </div>
    </div>
  );
}

export function ContentVideoSkeleton() {
  return (
    <div className={styles.page} aria-busy="true">
      <Head />
      <div className={styles.clipLayout}>
        <div className={styles.stage}>
          <Skeleton height={0} style={{ aspectRatio: "16 / 9", blockSize: "auto" }} radius={0} />
          <Skeleton height={48} />
        </div>
        <div className={styles.details}>
          <Card className={styles.panel}>
            <Skeleton width="40%" height={22} />
            <Skeleton height={80} />
          </Card>
          <Card className={styles.panel}>
            <Skeleton width="40%" height={22} />
            <Skeleton height={200} />
          </Card>
        </div>
      </div>
    </div>
  );
}

export function ContentSetSkeleton() {
  return (
    <div className={styles.page} aria-busy="true">
      <Head />
      <Card className={styles.panel}>
        <Skeleton width="40%" height={22} />
        <Skeleton height={64} />
        <Skeleton height={160} />
      </Card>
    </div>
  );
}

export function ContentFormSkeleton() {
  return (
    <div className={styles.page} aria-busy="true">
      <Head />
      <Card className={styles.panel}>
        {[0, 1, 2, 3].map((key) => (
          <Skeleton key={key} height={64} />
        ))}
        <Skeleton width={140} height={44} radius={999} />
      </Card>
    </div>
  );
}
