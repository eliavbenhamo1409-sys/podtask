"use client";

/** Pieces every area's bar shares: a tab's label with its pending state, and the language switch. */
import type { ReactNode } from "react";
import { useLinkStatus } from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { Link, usePathname } from "@/lib/i18n/navigation";
import { GlobeIcon } from "@/components/podtask/icons";
import { Spinner } from "@/components/english-unit/ui/ui";
import styles from "./shell.module.css";

/** A tab's words, with a spinner while its page is on its way: a click is answered at once. */
export function TabLabel({ children }: { children: ReactNode }) {
  const { pending } = useLinkStatus();
  return (
    <>
      {children}
      {pending ? <Spinner /> : null}
    </>
  );
}

export function LanguageSwitch() {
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
