"use client";

/** Pieces every area's bar shares: a tab's label with its pending state, the person's name, the links to her other areas, and the language switch. */
import { createContext, useContext, useSyncExternalStore, type ReactNode } from "react";
import { useLinkStatus } from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useEuQuery, type EuPrefetched } from "@/lib/english-unit/client/provider";
import { euRoutes } from "@/lib/english-unit/client/routes";
import { localStore, otherAreas, readArea, writeArea, type EuArea, type EuAreaName } from "@/lib/english-unit/area-choice";
import type { EuRole } from "@/lib/english-unit/types";
import { Link, usePathname } from "@/lib/i18n/navigation";
import { GlobeIcon } from "@/components/podtask/icons";
import { Skeleton, Spinner } from "@/components/english-unit/ui/ui";
import styles from "./shell.module.css";

/**
 * Where an account that is not (only) a student belongs in the unit: a
 * teacher's area first, then the content library. Null for a student.
 * A teacher's account also holds the student role (`sql-store.ts`): the
 * unit's address takes her to her own area unless she chose to practise
 * (`lib/english-unit/area-choice.ts`, `useChosenArea`).
 */
export function areaFor(roles: readonly EuRole[]): string | null {
  if (roles.includes("teacher")) return euRoutes.teacher();
  if (roles.includes("content_admin") || roles.includes("eu_admin")) return euRoutes.content();
  return null;
}

type WhoAmI = Promise<EuPrefetched<"account.whoami">>;

const WhoAmIContext = createContext<WhoAmI | null>(null);

/**
 * Hands the account the layout's server render started reading to the page
 * below, so that a page that needs it (the home, to send a teacher to her
 * area) takes the same answer instead of asking again.
 */
export function WhoAmIProvider({ value, children }: { value: WhoAmI; children: ReactNode }) {
  return <WhoAmIContext.Provider value={value}>{children}</WhoAmIContext.Provider>;
}

/** The account's answer as the layout started reading it, or null outside an area's frame. */
export function useWhoAmIPromise(): WhoAmI | null {
  return useContext(WhoAmIContext);
}

/** The person's name in a staff area's bar, filled in when the account's answer arrives. */
export function AccountName({ whoami }: { whoami: WhoAmI }) {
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

// Read in this tab only: another tab's choice does not move a page that is already open.
const noSubscription = () => () => {};
const readChosen = () => readArea(localStore());
const notReadYet = () => undefined;

/**
 * The area this browser chose for the unit's address, at sign-in or through
 * a bar's link: null when none is recorded, undefined during the server's
 * render and hydration, which never see the browser's storage.
 */
export function useChosenArea(): EuArea | null | undefined {
  return useSyncExternalStore(noSubscription, readChosen, notReadYet);
}

const AREA_HREF: Record<EuAreaName, () => string> = {
  student: euRoutes.home,
  teacher: euRoutes.teacher,
  content: euRoutes.content,
};

/**
 * The links to the account's other areas: a teacher moves between her area
 * and practice, an editor to the content library. Following the link to
 * practice or to the teacher's area also records it as the area the unit's
 * address opens, as the login page's tab does.
 */
export function AreaLinks({ current, whoami }: { current: EuAreaName; whoami: WhoAmI }) {
  const t = useTranslations("euShell.areas");
  const who = useEuQuery("account.whoami", {}, { initial: whoami, staleMs: 5 * 60_000 });
  const areas = otherAreas(current, who.data?.roles ?? []);
  return (
    <>
      {areas.map((area) => (
        <Link
          key={area}
          href={AREA_HREF[area]()}
          className={`${styles.lang} ${styles.areaLink}`}
          onClick={area === "content" ? undefined : () => writeArea(localStore(), area)}
        >
          <TabLabel>{t(area)}</TabLabel>
        </Link>
      ))}
    </>
  );
}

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
      <span className={styles.langName}>{t("switch")}</span>
    </Link>
  );
}
