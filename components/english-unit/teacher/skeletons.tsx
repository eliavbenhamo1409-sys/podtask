/**
 * The shapes of a teacher's pages while their data is on its way: shown the
 * moment a link is followed, in the layout the page will have.
 */
import { Card, Skeleton } from "@/components/english-unit/ui/ui";
import styles from "./teacher.module.css";

function Head({ back = false }: { back?: boolean }) {
  return (
    <div className={styles.head}>
      {back ? <Skeleton width={110} height={20} /> : null}
      <Skeleton width={90} height={14} />
      <Skeleton width={260} height={34} />
      <Skeleton width="min(520px, 90%)" height={18} />
    </div>
  );
}

export function TeacherHomeSkeleton() {
  return (
    <div className={styles.page} aria-busy>
      <Head />
      <div className={styles.homeLayout}>
        <div className={styles.group}>
          <Skeleton width={160} height={24} />
          <div className={styles.classList}>
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} height={78} radius={20} />
            ))}
          </div>
        </div>
        <Card className={styles.panel}>
          <Skeleton width={140} height={22} />
          <Skeleton height={48} radius={12} />
          <Skeleton height={56} radius={12} />
          <Skeleton height={56} radius={12} />
          <Skeleton width={160} height={48} radius={12} />
        </Card>
      </div>
    </div>
  );
}

export function TeacherReviewsSkeleton() {
  return (
    <div className={styles.page} aria-busy>
      <Head />
      <Card className={styles.panel}>
        <Skeleton width={180} height={22} />
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} height={52} />
        ))}
      </Card>
    </div>
  );
}

export function TeacherReviewSkeleton() {
  return (
    <div className={styles.page} aria-busy>
      <Head back />
      <div className={styles.twoCol}>
        <Skeleton height={150} radius={20} />
        <Skeleton height={150} radius={20} />
      </div>
      <div className={styles.reviewLayout}>
        <div className={styles.reviewMain}>
          <Card className={styles.panel}>
            <Skeleton width={140} height={22} />
            <Skeleton height={54} radius={27} />
          </Card>
          <Card className={styles.panel}>
            <Skeleton width={120} height={22} />
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} height={20} />
            ))}
          </Card>
        </div>
        <div className={styles.reviewSide}>
          <Card className={styles.panel}>
            <Skeleton width={150} height={22} />
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} height={48} radius={12} />
            ))}
            <Skeleton width={170} height={52} radius={12} />
          </Card>
        </div>
      </div>
    </div>
  );
}

export function TeacherActivitySkeleton() {
  return (
    <div className={styles.page} aria-busy>
      <Head />
      <div className={styles.filters}>
        <Skeleton width="min(420px, 90%)" height={44} radius={999} />
      </div>
      <Card className={styles.panel}>
        <Skeleton width={120} height={22} />
        {[0, 1, 2, 3, 4].map((i) => (
          <Skeleton key={i} height={52} />
        ))}
      </Card>
    </div>
  );
}

export function TeacherStudentSkeleton() {
  return (
    <div className={styles.page} aria-busy>
      <Head back />
      <div className={styles.stats}>
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} height={84} radius={12} />
        ))}
      </div>
      <Card className={styles.panel}>
        <Skeleton width={220} height={22} />
        <Skeleton height={48} radius={12} />
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} height={36} />
        ))}
      </Card>
      <Card className={styles.panel}>
        <Skeleton width={180} height={22} />
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} height={52} />
        ))}
      </Card>
    </div>
  );
}

export function TeacherReportSkeleton() {
  return (
    <div className={styles.page} aria-busy>
      <Head back />
      <Card className={styles.panel}>
        <Skeleton width={160} height={14} />
        <Skeleton width={260} height={30} />
        <Skeleton height={64} radius={12} />
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} height={36} />
        ))}
      </Card>
    </div>
  );
}

export function TeacherSessionSkeleton() {
  return (
    <div className={styles.page} aria-busy>
      <Head back />
      <Card className={styles.panel}>
        <Skeleton width={120} height={22} />
        <Skeleton width={200} height={40} />
        <Skeleton width="min(520px, 90%)" height={18} />
      </Card>
      <Card className={styles.panel}>
        <Skeleton width={120} height={22} />
        {[0, 1].map((i) => (
          <Skeleton key={i} height={52} />
        ))}
      </Card>
      <Card className={styles.panel}>
        <Skeleton width={180} height={22} />
        <Skeleton height={48} radius={12} />
        <Skeleton height={48} radius={12} />
      </Card>
    </div>
  );
}

export function TeacherClassSkeleton() {
  return (
    <div className={styles.page} aria-busy>
      <Head back />
      <div className={styles.stats}>
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} height={84} radius={12} />
        ))}
      </div>
      <Card className={styles.panel}>
        <Skeleton width={200} height={22} />
        {[0, 1, 2, 3, 4].map((i) => (
          <Skeleton key={i} height={36} />
        ))}
      </Card>
      <Card className={styles.panel}>
        <Skeleton width={180} height={22} />
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} height={52} />
        ))}
      </Card>
    </div>
  );
}
