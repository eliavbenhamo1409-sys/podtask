"use client";

/**
 * The frame of the content library: the Podtask mark, "English Unit", the
 * library's tab, the person's name and the language switch. Access is the
 * server's to decide: a page whose view is refused shows "no access".
 */
import { Suspense, type ReactNode } from "react";
import Image from "next/image";
import { useTranslations } from "next-intl";
import { Link, usePathname } from "@/lib/i18n/navigation";
import { useEuQuery, type EuPrefetched } from "@/lib/english-unit/client/provider";
import { euRoutes } from "@/lib/english-unit/client/routes";
import { En, Skeleton } from "@/components/english-unit/ui/ui";
import { LanguageSwitch, TabLabel } from "./shell-parts";
import styles from "./shell.module.css";

type WhoAmI = Promise<EuPrefetched<"account.whoami">>;

function Account({ whoami }: { whoami: WhoAmI }) {
  const who = useEuQuery("account.whoami", {}, { initial: whoami, staleMs: 5 * 60_000 });
  if (who.loading) return <Skeleton width={96} height={28} radius={999} />;
  const name = who.data?.name?.trim() || null;
  if (!name) return null;
  return (
    <div className={styles.who}>
      <span className={styles.avatar} aria-hidden>
        {name.slice(0, 1)}
      </span>
      <span className={styles.whoName}>{name}</span>
    </div>
  );
}

export function ContentShell({ children, whoami }: { children: ReactNode; whoami: WhoAmI }) {
  const t = useTranslations("euShell");
  const nav = useTranslations("euContent.nav");
  const pathname = usePathname();
  const library = euRoutes.content();
  return (
    <div className={styles.shell}>
      <a className={styles.skip} href="#eu-main">
        {t("skip")}
      </a>
      <header className={styles.bar}>
        <div className={styles.barInner}>
          <Link href={library} className={styles.brand} aria-label={nav("home")}>
            <Image src="/podtask-mark.svg" alt="" width={30} height={30} unoptimized priority />
            <En className={styles.brandUnit}>{t("unit")}</En>
          </Link>
          <nav className={styles.nav} aria-label={nav("label")}>
            <Link href={library} className={styles.navLink} aria-current={pathname === library ? "page" : undefined}>
              <TabLabel>{nav("library")}</TabLabel>
            </Link>
          </nav>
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
    </div>
  );
}
