"use client";

/**
 * Whole-page states of the unit: nobody is signed in, a guest account is
 * signed in, the unit is not connected in this deployment, the account has no
 * access, something did not load. One explanation and at most one action each. Every screen shows the
 * same ones, by the error's code, so a problem reads the same everywhere.
 */
import type { ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { EuClientError } from "@/lib/english-unit/client/errors";
import { GUEST_ACCOUNT } from "@/lib/english-unit/guest";
import { euRoutes } from "@/lib/english-unit/client/routes";
import { usePathname } from "@/lib/i18n/navigation";
import { Button, ButtonLink } from "@/components/english-unit/ui/ui";
import styles from "./shell.module.css";

export function StateScreen({ title, body, action, mark }: { title: ReactNode; body?: ReactNode; action?: ReactNode; mark?: ReactNode }) {
  return (
    <section className={styles.state}>
      {mark}
      <h1 className={styles.stateTitle}>{title}</h1>
      {body ? <p className={styles.stateBody}>{body}</p> : null}
      {action ? <div className={styles.stateAction}>{action}</div> : null}
    </section>
  );
}

/** The state for a view that could not be loaded. `onRetry` is offered only where trying again can help. */
export function ProblemState({ error, onRetry, retrying }: { error: EuClientError; onRetry?: () => void; retrying?: boolean }) {
  const t = useTranslations("euShell.states");
  const locale = useLocale();
  const pathname = usePathname();
  // The sign-in page follows `next` for the unit's pages, so signing in brings her back here.
  const signIn = { pathname: "/login", query: { next: `/${locale}${pathname}` } };
  if (error.code === "not_signed_in") {
    return <StateScreen title={t("signIn.title")} body={t("signIn.body")} action={<ButtonLink href={signIn}>{t("signIn.action")}</ButtonLink>} />;
  }
  if (error.code === GUEST_ACCOUNT) {
    // Signed in with a guest account (the main site's "continue as guest"): the unit needs her own account.
    return <StateScreen title={t("guest.title")} body={t("guest.body")} action={<ButtonLink href={signIn}>{t("guest.action")}</ButtonLink>} />;
  }
  if (error.code === "not_connected") {
    return (
      <StateScreen
        title={t("notConnected.title")}
        body={t("notConnected.body")}
        action={
          onRetry ? (
            <Button tone="quiet" onClick={onRetry} pending={retrying}>
              {t("notConnected.action")}
            </Button>
          ) : null
        }
      />
    );
  }
  if (error.code === "not_onboarded") {
    // The unit does not know her level yet: the home screen asks, in two taps.
    return <StateScreen title={t("notOnboarded.title")} body={t("notOnboarded.body")} action={<ButtonLink href={euRoutes.home()}>{t("notOnboarded.action")}</ButtonLink>} />;
  }
  if (error.status === 403) {
    // A way on from a page this account may not open (a student at an editor's address); none on the home itself.
    return (
      <StateScreen
        title={t("noAccess.title")}
        body={t("noAccess.body")}
        action={
          pathname === euRoutes.home() ? null : (
            <ButtonLink tone="quiet" href={euRoutes.home()}>
              {t("noAccess.action")}
            </ButtonLink>
          )
        }
      />
    );
  }
  if (error.status === 404) {
    return (
      <StateScreen
        title={t("notFound.title")}
        body={t("notFound.body")}
        action={
          <ButtonLink tone="quiet" href={euRoutes.home()}>
            {t("notFound.action")}
          </ButtonLink>
        }
      />
    );
  }
  return (
    <StateScreen
      title={t("error.title")}
      body={t("error.body")}
      action={
        onRetry ? (
          <Button tone="quiet" onClick={onRetry} pending={retrying}>
            {t("error.action")}
          </Button>
        ) : null
      }
    />
  );
}
