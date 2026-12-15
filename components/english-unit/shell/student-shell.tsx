"use client";

/**
 * The frame of the student's area, in three places that never mix: the
 * brand (the Podtask mark, "English Unit"); the four sections of her work,
 * one of a kind each (practice, the simulation, her project, her progress);
 * and her account (her name and level, the way to her settings) with the
 * interface language. Nothing else: the unit is deliberately narrow.
 *
 * The bar never waits for data. The account's corner fills in when the
 * server's answer arrives; the page below has its own skeleton.
 */
import { Suspense, type ReactNode } from "react";
import Image from "next/image";
import { useTranslations } from "next-intl";
import { Link, usePathname } from "@/lib/i18n/navigation";
import { useEuQuery, type EuPrefetched } from "@/lib/english-unit/client/provider";
import { euRoutes } from "@/lib/english-unit/client/routes";
import { En, Skeleton } from "@/components/english-unit/ui/ui";
import { AreaLinks, LanguageSwitch, TabLabel, WhoAmIProvider } from "./shell-parts";
import styles from "./shell.module.css";

type WhoAmI = Promise<EuPrefetched<"account.whoami">>;

/**
 * The sections of the student's area, each one kind of thing, each thing in
 * one of them: practice (the home, where the next step and the three parts
 * are, and a part's practice page), the full simulation, her project, her
 * progress. A tab is listed only when its page exists.
 */
const TABS: ReadonlyArray<{ key: "practice" | "simulation" | "project" | "progress"; href: string; also: readonly string[] }> = [
  { key: "practice", href: euRoutes.home(), also: [`${euRoutes.home()}/practice/`] },
  { key: "simulation", href: euRoutes.simulation(), also: [`${euRoutes.simulation()}/`] },
  { key: "project", href: euRoutes.project(), also: [`${euRoutes.project()}/`] },
  { key: "progress", href: euRoutes.progress(), also: [`${euRoutes.progress()}/`] },
];

function StudentNav() {
  const t = useTranslations("euShell.nav");
  const pathname = usePathname();
  // One page is not a choice: the tabs appear with the second one.
  if (TABS.length < 2) return null;
  return (
    <nav className={styles.nav} aria-label={t("label")}>
      {TABS.map((tab) => {
        const current = pathname === tab.href || tab.also.some((prefix) => pathname.startsWith(prefix));
        return (
          <Link key={tab.key} href={tab.href} className={styles.navLink} aria-current={current ? "page" : undefined}>
            <TabLabel>{t(tab.key)}</TabLabel>
          </Link>
        );
      })}
    </nav>
  );
}

/**
 * Her account, one control: her initial, her name and her level, as the way
 * to her settings. Before she has told the unit her level there is nothing
 * to set, so the name is not a link. The link's name holds what it shows
 * (WCAG 2.5.3) and says where it goes.
 */
function Account({ whoami }: { whoami: WhoAmI }) {
  const t = useTranslations("euShell");
  const pathname = usePathname();
  const who = useEuQuery("account.whoami", {}, { initial: whoami, staleMs: 5 * 60_000 });
  if (who.loading) return <AccountSkeleton />;
  if (!who.data) return null;
  const name = who.data.name?.trim() || null;
  const student = who.data.student;
  const onboarded = !!student && student.onboarded;
  const level = onboarded ? t("level", { level: student.unit_level }) : null;
  if (!name && !level) return null;
  const face = (
    <>
      <span className={styles.avatar} aria-hidden>
        {(name ?? level ?? "").slice(0, 1)}
      </span>
      <span className={styles.accountText}>
        {name ? <span className={styles.whoName}>{name}</span> : null}
        {level ? <span className={styles.accountLevel}>{level}</span> : null}
      </span>
    </>
  );
  if (!onboarded) return <div className={styles.account}>{face}</div>;
  return (
    <Link
      href={euRoutes.settings()}
      className={`${styles.account} ${styles.accountLink}`}
      aria-current={pathname === euRoutes.settings() ? "page" : undefined}
      aria-label={name ? t("accountLabel", { name, level: level ?? "" }) : t("settings")}
    >
      {face}
    </Link>
  );
}

function AccountSkeleton() {
  return <Skeleton width={150} height={40} radius={12} />;
}

export function StudentShell({ children, whoami }: { children: ReactNode; whoami: WhoAmI }) {
  const t = useTranslations("euShell");
  return (
    <div className={`${styles.shell} ${styles.studentArea}`}>
      <a className={styles.skip} href="#eu-main">
        {t("skip")}
      </a>
      <header className={styles.bar}>
        <div className={styles.barInner}>
          <Link href={euRoutes.home()} className={styles.brand} aria-label={t("home")}>
            <Image src="/podtask-mark.svg" alt="" width={30} height={30} unoptimized priority />
            <En className={styles.brandUnit}>{t("unit")}</En>
          </Link>
          <StudentNav />
          <div className={styles.end}>
            <Suspense fallback={<AccountSkeleton />}>
              <Account whoami={whoami} />
              <AreaLinks current="student" whoami={whoami} />
            </Suspense>
            <LanguageSwitch />
          </div>
        </div>
      </header>
      <main id="eu-main" className={styles.main} tabIndex={-1}>
        <WhoAmIProvider value={whoami}>{children}</WhoAmIProvider>
      </main>
      <footer className={styles.foot}>{t("notOfficial")}</footer>
    </div>
  );
}
