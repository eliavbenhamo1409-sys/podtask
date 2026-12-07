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
import { useLinkStatus } from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { Link, usePathname } from "@/lib/i18n/navigation";
import { useEuQuery, type EuPrefetched } from "@/lib/english-unit/client/provider";
import { euRoutes } from "@/lib/english-unit/client/routes";
import { GlobeIcon } from "@/components/podtask/icons";
import { En, Pill, Skeleton, Spinner } from "@/components/english-unit/ui/ui";
import styles from "./shell.module.css";

type WhoAmI = Promise<EuPrefetched<"account.whoami">>;

/** The tabs of the student's area. A tab is listed only when its page exists. */
const TABS: ReadonlyArray<{ key: "overview" | "project" | "progress"; href: string; exact: boolean }> = [{ key: "overview", href: euRoutes.home(), exact: true }];

function TabLabel({ children }: { children: ReactNode }) {
  const { pending } = useLinkStatus();
  return (
    <>
      {children}
      {pending ? <Spinner /> : null}
    </>
  );
}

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

function Account({ whoami }: { whoami: WhoAmI }) {
  const t = useTranslations("euShell");
  const who = useEuQuery("account.whoami", {}, { initial: whoami, staleMs: 5 * 60_000 });
  if (who.loading) return <Skeleton width={96} height={28} radius={999} />;
  if (!who.data) return null;
  const name = who.data.name?.trim() || null;
  const student = who.data.student;
  return (
    <div className={styles.who}>
      {student && student.onboarded ? <Pill tone="teal">{t("level", { level: student.unit_level })}</Pill> : null}
      {name ? (
        <>
          <span className={styles.avatar} aria-hidden>
            {name.slice(0, 1)}
          </span>
          <span className={styles.whoName}>{name}</span>
        </>
      ) : null}
    </div>
  );
}

function LanguageSwitch() {
  const t = useTranslations("euShell.language");
  const locale = useLocale();
  const pathname = usePathname();
  const other = locale === "he" ? "en" : "he";
  return (
    <Link href={pathname} locale={other} className={styles.lang} lang={other} aria-label={`${t("label")}: ${t("switch")}`}>
      <GlobeIcon size={16} aria-hidden />
      {t("switch")}
    </Link>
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
        {children}
      </main>
      <footer className={styles.foot}>{t("notOfficial")}</footer>
    </div>
  );
}
