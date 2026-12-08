"use client";

/**
 * The notice a student reads before her first recording: what is recorded,
 * who can listen, what her teacher sees, how AI is used, what Aria
 * remembers, what happens to her project, what is never done, how long
 * things are kept and what each deletion leaves, and that this is practice.
 * Confirming it is her own act and is recorded on the server
 * (`student.notice_ack`) with the notice's version; a changed notice has to
 * be read again.
 */
import { useId } from "react";
import { useTranslations } from "next-intl";
import { useEuAction } from "@/lib/english-unit/client/provider";
import type { ConsentState } from "@/lib/english-unit/types";
// The notice's text (the unit's `legal` messages) and its version change together: the version is the engine's own constant.
import { CONSENT_NOTICE_VERSION } from "@/supabase/functions/_shared/english-unit/consent.ts";
import { Button, Dialog, Notice } from "@/components/english-unit/ui/ui";
import styles from "./legal.module.css";

const ITEMS = ["recorded", "listen", "teacher", "ai", "voice", "remember", "project", "never", "kept", "practice"] as const;

/** The notice's items, word for word: in the dialog, and on the page a guardian opens from a student's link. */
export function NoticeItems() {
  const t = useTranslations("euLegal.notice");
  return (
    <dl className={styles.items}>
      {ITEMS.map((item) => (
        <div key={item} className={styles.item}>
          <dt>{t(`items.${item}.title`)}</dt>
          <dd>{t(`items.${item}.body`)}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * `acknowledged`: she already confirmed this version (the settings page lets
 * her read it again), so the dialog only closes.
 */
export function NoticeDialog({
  open,
  onClose,
  onAcknowledged,
  acknowledged = false,
}: {
  open: boolean;
  onClose(): void;
  onAcknowledged(consent: ConsentState): void;
  acknowledged?: boolean;
}) {
  const t = useTranslations("euLegal.notice");
  const shell = useTranslations("euShell");
  const introId = useId();
  const ack = useEuAction("student.notice_ack", {
    invalidates: ["student.home", "student.practice_view", "student.simulation_view", "student.settings_view", "student.project_view"],
  });

  async function confirm() {
    const consent = await ack.run({});
    if (consent) onAcknowledged(consent);
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t("title")}
      closeLabel={shell("close")}
      // The body is long: the dialog is described by its opening line, and the items are read as she moves through them.
      describedBy={introId}
      footer={
        acknowledged ? (
          <Button tone="quiet" onClick={onClose}>
            {shell("close")}
          </Button>
        ) : (
          <>
            <Button tone="quiet" onClick={onClose}>
              {t("later")}
            </Button>
            <Button onClick={confirm} pending={ack.pending}>
              {t("ack")}
            </Button>
          </>
        )
      }
    >
      <p className={styles.intro} id={introId}>
        {t("intro")}
      </p>
      <NoticeItems />
      <p className={styles.version}>{t("version", { version: CONSENT_NOTICE_VERSION })}</p>
      {ack.error ? (
        <Notice tone="error" live>
          {t("failed")}
        </Notice>
      ) : null}
    </Dialog>
  );
}
