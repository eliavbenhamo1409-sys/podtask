"use client";

/**
 * The frame of the unit's public pages (today one: the page a guardian
 * opens from a student's link): the Podtask mark and "English Unit", the
 * language switch, and the line that this is not the official exam. No
 * account corner and no way into the student's area: whoever opens this
 * page has no account here.
 */
import { useSyncExternalStore, type ReactNode } from "react";
import Image from "next/image";
import { useLocale, useTranslations } from "next-intl";
import { usePathname } from "@/lib/i18n/navigation";
import { GlobeIcon } from "@/components/podtask/icons";
import { En } from "@/components/english-unit/ui/ui";
import styles from "./shell.module.css";

function onHashChange(notify: () => void): () => void {
  window.addEventListener("hashchange", notify);
  return () => window.removeEventListener("hashchange", notify);
}

/** What follows `#` in the address (a guardian's token), or null during the server's render, which never sees it. */
export function useAddressHash(): string | null {
  return useSyncExternalStore(
    onHashChange,
    () => window.location.hash,
    () => null,
  );
}

/**
 * The same page in the other language. A plain link, so that what follows
 * `#` goes along: the app's own link would drop it, and with it the token.
 */
function PublicLanguageSwitch() {
  const t = useTranslations("euShell.language");
  const locale = useLocale();
  const pathname = usePathname();
  const hash = useAddressHash() ?? "";
  const other = locale === "he" ? "en" : "he";
  return (
    <a href={`/${other}${pathname}${hash}`} className={styles.lang} lang={other} aria-label={`${t("label")}: ${t("switch")}`}>
      <GlobeIcon size={16} aria-hidden />
      {t("switch")}
    </a>
  );
}

export function PublicShell({ children }: { children: ReactNode }) {
  const t = useTranslations("euShell");
  return (
    <div className={styles.shell}>
      <a
        className={styles.skip}
        href="#eu-main"
        onClick={(event) => {
          // Moving focus without changing what follows `#`: on these pages that is a guardian's token.
          event.preventDefault();
          const main = document.getElementById("eu-main");
          main?.focus();
          main?.scrollIntoView();
        }}
      >
        {t("skip")}
      </a>
      <header className={styles.bar}>
        <div className={styles.barInner}>
          <span className={styles.brand}>
            <Image src="/podtask-mark.svg" alt="" width={30} height={30} unoptimized priority />
            <En className={styles.brandUnit}>{t("unit")}</En>
          </span>
          <div className={styles.end}>
            <PublicLanguageSwitch />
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
