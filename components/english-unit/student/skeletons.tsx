/**
 * What each student page shows while its view is on the way: the same boxes,
 * in the same places and sizes, so that the page does not move when the
 * content arrives. They are also the pages' `loading.tsx`, which is what
 * makes a click change the page at once.
 */
import { Card, Skeleton } from "@/components/english-unit/ui/ui";
import styles from "./student.module.css";

export function HomeSkeleton() {
  return (
    <div className={styles.page} aria-busy>
      <div className={styles.hero}>
        <div className={styles.heroText}>
          <Skeleton onNavy width="46%" height={44} />
          <Skeleton onNavy width="78%" height={22} />
          <Skeleton onNavy width={120} height={26} radius={999} />
          <Skeleton onNavy width={230} height={56} radius={16} />
        </div>
      </div>
      <div className={styles.parts}>
        {[0, 1, 2].map((index) => (
          <Card key={index} className={styles.part}>
            <Skeleton width={70} height={14} />
            <Skeleton width="60%" height={24} />
            <Skeleton width="92%" height={40} />
            <Skeleton width="50%" height={16} />
            <Skeleton width={150} height={44} radius={14} />
          </Card>
        ))}
      </div>
      <div className={styles.moreActions}>
        {[0, 1].map((index) => (
          <Card key={index} className={styles.simCard}>
            <div className={styles.simCardText}>
              <Skeleton width={160} height={24} />
              <Skeleton width={260} height={18} />
            </div>
            <Skeleton width={150} height={44} radius={14} />
          </Card>
        ))}
      </div>
    </div>
  );
}

export function PracticeSkeleton() {
  return (
    <div className={styles.page} aria-busy>
      <div className={styles.pageHead}>
        <Skeleton width={90} height={20} />
        <Skeleton width="38%" height={40} />
        <Skeleton width="64%" height={22} />
      </div>
      <div className={styles.twoCol}>
        <Card className={styles.panel}>
          <Skeleton width="40%" height={22} />
          <Skeleton width="100%" height={48} radius={14} />
          <Skeleton width="80%" height={48} radius={14} />
          <Skeleton width={220} height={56} radius={16} />
        </Card>
        <Card className={styles.panel}>
          <Skeleton width="50%" height={22} />
          <Skeleton width="94%" height={16} />
          <Skeleton width="88%" height={16} />
          <Skeleton width="72%" height={16} />
        </Card>
      </div>
    </div>
  );
}

export function SettingsSkeleton() {
  return (
    <div className={styles.page} aria-busy>
      <div className={styles.pageHead}>
        <Skeleton width={90} height={20} />
        <Skeleton width="30%" height={40} />
        <Skeleton width="58%" height={22} />
      </div>
      <div className={styles.settings}>
        <div className={styles.settingsCol}>
          <Card className={styles.panel}>
            <Skeleton width="36%" height={22} />
            {[0, 1, 2, 3].map((index) => (
              <Skeleton key={index} width="100%" height={48} radius={14} />
            ))}
            <Skeleton width={120} height={48} radius={14} />
          </Card>
          <Card className={styles.panel}>
            <Skeleton width="30%" height={22} />
            <Skeleton width="86%" height={16} />
            <Skeleton width={150} height={48} radius={14} />
          </Card>
        </div>
        <div className={styles.settingsCol}>
          <Card className={styles.panel}>
            <Skeleton width="40%" height={22} />
            <Skeleton width="92%" height={16} />
            <Skeleton width={170} height={48} radius={14} />
            <Skeleton width="88%" height={16} />
            <Skeleton width="70%" height={16} />
          </Card>
          <Card className={styles.panel}>
            <Skeleton width="28%" height={22} />
            <Skeleton width={200} height={48} radius={14} />
            <Skeleton width={220} height={48} radius={14} />
          </Card>
        </div>
      </div>
    </div>
  );
}

export function ResultsSkeleton() {
  return (
    <div className={styles.page} aria-busy>
      <div className={styles.result}>
        <div className={styles.resultText}>
          <Skeleton onNavy width={150} height={16} />
          <Skeleton onNavy width="52%" height={34} />
          <Skeleton onNavy width={130} height={64} />
          <Skeleton onNavy width="70%" height={18} />
        </div>
      </div>
      <Card className={styles.answer}>
        <Skeleton width="34%" height={24} />
        <Skeleton width="100%" height={68} radius={12} />
        {[0, 1, 2, 3].map((index) => (
          <Skeleton key={index} width="100%" height={54} radius={12} />
        ))}
      </Card>
    </div>
  );
}

export function ProgressSkeleton() {
  return (
    <div className={styles.page} aria-busy>
      <div className={styles.pageHead}>
        <Skeleton width={90} height={20} />
        <Skeleton width="30%" height={40} />
        <Skeleton width="64%" height={22} />
      </div>
      <Card className={styles.panel}>
        <Skeleton width="34%" height={22} />
        <Skeleton width="80%" height={20} />
      </Card>
      <div className={styles.block}>
        <Skeleton width="26%" height={22} />
        <div className={styles.parts}>
          {[0, 1, 2].map((index) => (
            <Card key={index} className={styles.part}>
              <Skeleton width={70} height={14} />
              <Skeleton width="60%" height={24} />
              <Skeleton width="80%" height={16} />
              <Skeleton width="50%" height={16} />
              <Skeleton width={110} height={44} radius={14} />
            </Card>
          ))}
        </div>
      </div>
      <Card className={styles.panel}>
        <Skeleton width="30%" height={22} />
        <Skeleton width="70%" height={16} />
        <div className={styles.skillGroups}>
          {[0, 1, 2, 3].map((group) => (
            <div key={group} className={group === 0 ? `${styles.skillGroup} ${styles.skillGroupWide}` : styles.skillGroup}>
              <Skeleton width="40%" height={20} />
              {[0, 1, 2].map((row) => (
                <Skeleton key={row} width="100%" height={44} radius={10} />
              ))}
            </div>
          ))}
        </div>
      </Card>
      <Card className={styles.panel}>
        <Skeleton width="32%" height={22} />
        {[0, 1, 2].map((row) => (
          <Skeleton key={row} width="100%" height={64} radius={10} />
        ))}
      </Card>
    </div>
  );
}

export function ProjectSkeleton() {
  return (
    <div className={styles.page} aria-busy>
      <div className={styles.pageHead}>
        <Skeleton width={90} height={20} />
        <Skeleton width="30%" height={40} />
        <Skeleton width="64%" height={22} />
      </div>
      <Skeleton width="100%" height={72} radius={14} />
      <div className={styles.projectGrid}>
        <Card className={styles.panel}>
          <Skeleton width="30%" height={22} />
          <div className={styles.detailFields}>
            <div className={styles.detailWide}>
              <Skeleton width="100%" height={72} radius={14} />
            </div>
            {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((index) => (
              <Skeleton key={index} width="100%" height={104} radius={14} />
            ))}
          </div>
          <Skeleton width={120} height={48} radius={14} />
        </Card>
        <div className={styles.settingsCol}>
          <Card className={styles.panel}>
            <Skeleton width="44%" height={22} />
            <Skeleton width="92%" height={16} />
            <Skeleton width="70%" height={16} />
          </Card>
          <Card className={styles.panel}>
            <Skeleton width="40%" height={22} />
            <Skeleton width="88%" height={16} />
            <Skeleton width="92%" height={16} />
            <Skeleton width={150} height={48} radius={14} />
          </Card>
        </div>
      </div>
    </div>
  );
}
