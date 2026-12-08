"use client";

/**
 * The frame of a teacher's area (spec §20: for the oral English unit only,
 * not a general LMS): the Podtask mark, "English Unit", the area's tabs once
 * there is more than one page, her name, a link to the content library when
 * her account edits content too, and the language switch.
 *
 * The bar never waits for data; each page below has its own skeleton.
 */
import { Suspense, type ReactNode } from "react";
import Image from "next/image";
import { useTranslations } from "next-intl";
import { Link, usePathname } from "@/lib/i18n/navigation";
import type { EuPrefetched } from "@/lib/english-unit/client/provider";
import { euRoutes } from "@/lib/english-unit/client/routes";
import { En, Skeleton } from "@/components/english-unit/ui/ui";
import { AccountName, AreaLinks, LanguageSwitch, TabLabel } from "./shell-parts";
import styles from "./shell.module.css";

type WhoAmI = Promise<EuPrefetched<"account.whoami">>;

/**
 * The tabs of the area, in the order of spec §20. A tab is listed only when
 * its page exists. `also`: the pages below it (a student is reached from her
 * class, a session from the activity list).
 */
const TABS: ReadonlyArray<{ key: "classes" | "activity" | "reviews"; href: string; also: readonly string[] }> = [
  { key: "classes", href: euRoutes.teacher(), also: [`${euRoutes.teacher()}/classes/`, `${euRoutes.teacher()}/students/`] },
  { key: "activity", href: euRoutes.teacherActivity(), also: [`${euRoutes.teacher()}/sessions/`] },
  { key: "reviews", href: euRoutes.teacherReviews(), also: [`${euRoutes.teacherReviews()}/`] },
];

function TeacherNav() {
  const t = useTranslations("euTeacher.nav");
  const pathname = usePathname();
  // One page is not a choice: the tabs appear with the second one.
  if (TABS.length < 2) return null;
  return (
    <nav className={styles.nav} aria-label={t("label")}>
      {TABS.map((tab) => {
        const current = pathname === tab.href || tab.also.some((below) => pathname.startsWith(below));
        return (
          <Link key={tab.key} href={tab.href} className={styles.navLink} aria-current={current ? "page" : undefined}>
            <TabLabel>{t(tab.key)}</TabLabel>
          </Link>
        );
      })}
    </nav>
  );
}

export function TeacherShell({ children, whoami }: { children: ReactNode; whoami: WhoAmI }) {
  const t = useTranslations("euShell");
  const nav = useTranslations("euTeacher.nav");
  return (
    <div className={`${styles.shell} ${styles.teacherArea}`}>
      <a className={styles.skip} href="#eu-main">
        {t("skip")}
      </a>
      <header className={styles.bar}>
        <div className={styles.barInner}>
          <Link href={euRoutes.teacher()} className={styles.brand} aria-label={nav("home")}>
            <Image src="/podtask-mark.svg" alt="" width={30} height={30} unoptimized priority />
            <En className={styles.brandUnit}>{t("unit")}</En>
          </Link>
          <TeacherNav />
          <div className={styles.end}>
            <Suspense fallback={<Skeleton width={96} height={28} radius={999} />}>
              <AccountName whoami={whoami} />
              <AreaLinks current="teacher" whoami={whoami} />
            </Suspense>
            <LanguageSwitch />
          </div>
        </div>
      </header>
      <main id="eu-main" className={styles.main} tabIndex={-1}>
        {children}
      </main>
      <footer className={styles.foot}>{t("notOfficial")}</footer>
    </div>
  );
}
