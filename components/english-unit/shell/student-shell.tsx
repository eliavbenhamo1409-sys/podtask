"use client";

/**
 * The frame of the student's area: the Podtask mark, "English Unit", the
 * student's level and name, and (once there is more than one page to go to)
 * the three tabs. Nothing else: the unit is deliberately narrow.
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
import { SettingsIcon } from "@/components/podtask/icons";
import { En, Pill, Skeleton } from "@/components/english-unit/ui/ui";
import { LanguageSwitch, TabLabel, WhoAmIProvider } from "./shell-parts";
import styles from "./shell.module.css";

type WhoAmI = Promise<EuPrefetched<"account.whoami">>;

/** The tabs of the student's area. A tab is listed only when its page exists. */
const TABS: ReadonlyArray<{ key: "overview" | "simulation" | "project" | "progress"; href: string; exact: boolean }> = [
  { key: "overview", href: euRoutes.home(), exact: true },
  { key: "project", href: euRoutes.project(), exact: false },
  { key: "progress", href: euRoutes.progress(), exact: false },
  { key: "simulation", href: euRoutes.simulation(), exact: false },
];

function StudentNav() {
  const t = useTranslations("euShell.nav");
  const pathname = usePathname();
  // One page is not a choice: the tabs appear with the second one.
  if (TABS.length < 2) return null;
  return (
    <nav className={styles.nav} aria-label={t("label")}>
      {TABS.map((tab) => {
        const current = tab.exact ? pathname === tab.href : pathname.startsWith(tab.href);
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
 * Her level, and her name as the way to her settings. Before she has told
 * the unit her level there is nothing to set, so the name is not a link.
 */
function Account({ whoami }: { whoami: WhoAmI }) {
  const t = useTranslations("euShell");
  const pathname = usePathname();
  const who = useEuQuery("account.whoami", {}, { initial: whoami, staleMs: 5 * 60_000 });
  if (who.loading) return <Skeleton width={96} height={28} radius={999} />;
  if (!who.data) return null;
  const name = who.data.name?.trim() || null;
  const student = who.data.student;
  const onboarded = !!student && student.onboarded;
  const person = name ? (
    <>
      <span className={styles.avatar} aria-hidden>
        {name.slice(0, 1)}
      </span>
      <span className={styles.whoName}>{name}</span>
    </>
  ) : null;
  return (
    <div className={styles.who}>
      {onboarded ? <Pill tone="teal">{t("level", { level: student.unit_level })}</Pill> : null}
      {onboarded ? (
        <Link
          href={euRoutes.settings()}
          className={styles.whoLink}
          aria-current={pathname === euRoutes.settings() ? "page" : undefined}
          // The name is what the link shows; its accessible name says where it goes and keeps the name in it.
          aria-label={name ? t("settingsOf", { name }) : t("settings")}
        >
          {person}
          <SettingsIcon size={18} aria-hidden />
        </Link>
      ) : (
        person
      )}
    </div>
  );
}

export function StudentShell({ children, whoami }: { children: ReactNode; whoami: WhoAmI }) {
  const t = useTranslations("euShell");
  return (
    <div className={styles.shell}>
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
            <Suspense fallback={<Skeleton width={96} height={28} radius={999} />}>
              <Account whoami={whoami} />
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
