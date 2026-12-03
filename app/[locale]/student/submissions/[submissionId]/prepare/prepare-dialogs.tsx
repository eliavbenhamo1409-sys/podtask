"use client";

/**
 * The windows the prep page opens over itself, so the page itself stays
 * short and calm: the full integrity notice (what the consent screen showed),
 * the camera-exemption request (what the mic-test screen showed inline) and
 * the tips (what the lobby showed). Native <dialog>: focus stays inside,
 * Escape closes.
 */

import { useEffect, useRef, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/lib/i18n/navigation";
import {
  BookIcon,
  BulbIcon,
  MessageIcon,
  QuestionIcon,
  ShieldIcon,
  VolumeIcon,
  XIcon,
} from "@/components/podtask/icons";
import { CAMERA_EXEMPTION_REASONS, type CameraExemptionReason } from "@/lib/integrity/types";

function PrepDialog({
  open,
  onClose,
  labelledBy,
  className,
  children,
}: {
  open: boolean;
  onClose: () => void;
  labelledBy: string;
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      className={className ? `pp-dialog ${className}` : "pp-dialog"}
      aria-labelledby={labelledBy}
      onClose={onClose}
      onClick={(e) => {
        // A click on the backdrop (the dialog box itself, outside the panel) closes it.
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="pp-dialog-panel">{children}</div>
    </dialog>
  );
}

function CloseButton({ onClose }: { onClose: () => void }) {
  const t = useTranslations("ocean.prepare");
  return (
    <button type="button" className="pp-dialog-x" onClick={onClose} aria-label={t("close")}>
      <XIcon size={18} />
    </button>
  );
}

export function ConsentDialog({
  open,
  onClose,
  cameraOn,
  activityMonitoring,
  overlapCheck,
  paragraph2,
  version,
}: {
  open: boolean;
  onClose: () => void;
  cameraOn: boolean;
  activityMonitoring: boolean;
  overlapCheck: boolean;
  paragraph2: string;
  version: string;
}) {
  const t = useTranslations();
  const monitored = cameraOn || activityMonitoring;
  const how = [
    { icon: <MessageIcon size={20} />, title: t("forestPrep.howOwnTitle"), body: t("consent.p1") },
    { icon: <ShieldIcon size={20} />, title: t("forestPrep.howFairTitle"), body: paragraph2 },
    { icon: <BulbIcon size={20} />, title: t("forestPrep.howThinkTitle"), body: t("consent.p3") },
  ];
  return (
    <PrepDialog open={open} onClose={onClose} labelledBy="pp-consent-title" className="is-wide">
      <header className="pp-dialog-head">
        <div>
          <h2 id="pp-consent-title" className="pp-dialog-title">
            {t("forestPrep.consentTitle")}
          </h2>
          <p className="pp-dialog-sub">{t("forestPrep.consentSubtitle")}</p>
        </div>
        <CloseButton onClose={onClose} />
      </header>
      <div className="pp-dialog-body">
        <p className="pp-dialog-promise">
          <ShieldIcon size={18} aria-hidden />
          <span>{t("consent.noAutoVerdict")}</span>
        </p>
        <section>
          <h3 className="pp-dialog-h">{t("forestPrep.howTitle")}</h3>
          <ul className="pp-dialog-how">
            {how.map((row) => (
              <li key={row.title}>
                <span className="pp-dialog-icon" aria-hidden="true">
                  {row.icon}
                </span>
                <span>
                  <strong>{row.title}</strong>
                  <span>{row.body}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
        {monitored ? (
          <section>
            <h3 className="pp-dialog-h">{t("consent.monitorTitle")}</h3>
            <p>
              {cameraOn && activityMonitoring
                ? t("consent.monitorBodyBoth")
                : cameraOn
                  ? t("consent.monitorBodyCamera")
                  : t("consent.monitorBodyTabs")}
            </p>
            <div className="pp-dialog-cols">
              <div>
                <h4>{t("consent.cannotTitle")}</h4>
                <ul className="pp-dots">
                  {activityMonitoring ? <li>{t("consent.cannotTabs")}</li> : null}
                  {cameraOn ? <li>{t("consent.cannotCamera")}</li> : null}
                  <li>{t("consent.cannotProof")}</li>
                </ul>
              </div>
              <div>
                <h4>{t("consent.storedTitle")}</h4>
                <ul className="pp-dots">
                  {activityMonitoring ? <li>{t("consent.storedTabs")}</li> : null}
                  {cameraOn ? <li>{t("consent.storedCamera")}</li> : null}
                  <li>{t("consent.storedNoVideo")}</li>
                </ul>
              </div>
            </div>
          </section>
        ) : null}
        <section>
          <h3 className="pp-dialog-h">{t("consent.disclosureTitle")}</h3>
          <div className="pp-dialog-cols">
            <div>
              <h4>{t("consent.collectedTitle")}</h4>
              <ul className="pp-dots">
                <li>{t("consent.collectedAudio")}</li>
                <li>{t("consent.collectedTiming")}</li>
                {activityMonitoring ? <li>{t("consent.collectedActivity")}</li> : null}
                {cameraOn ? <li>{t("consent.collectedCamera")}</li> : null}
                {overlapCheck ? <li>{t("consent.collectedDocument")}</li> : null}
              </ul>
            </div>
            <div>
              <h4>{t("consent.accessTitle")}</h4>
              <p>{t("consent.accessBody")}</p>
              <h4>{t("consent.retentionTitle")}</h4>
              <p>{t("consent.retentionBody")}</p>
            </div>
          </div>
          <p className="pp-dialog-fine">
            {t("consent.legalNote")}{" "}
            <Link href="/student/help" className="pp-link">
              {t("consent.privacyLink")}
            </Link>
          </p>
          <p className="pp-dialog-fine mono">
            {t("consent.versionNote", { version: version.replace(/-/g, "‑") })}
          </p>
        </section>
      </div>
      <footer className="pp-dialog-foot">
        <button type="button" className="btn btn-primary" onClick={onClose}>
          {t("ocean.prepare.close")}
        </button>
      </footer>
    </PrepDialog>
  );
}

export type ExemptionState = "idle" | "saving" | "done" | "error";

export function ExemptionDialog({
  open,
  onClose,
  reason,
  onReason,
  note,
  onNote,
  state,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  reason: CameraExemptionReason;
  onReason: (r: CameraExemptionReason) => void;
  note: string;
  onNote: (n: string) => void;
  state: ExemptionState;
  onSubmit: () => void;
}) {
  const t = useTranslations();
  return (
    <PrepDialog open={open} onClose={onClose} labelledBy="pp-exempt-title">
      <header className="pp-dialog-head">
        <div>
          <h2 id="pp-exempt-title" className="pp-dialog-title">
            {t("micTest.exemptionTitle")}
          </h2>
          <p className="pp-dialog-sub">{t("micTest.exemptionBody")}</p>
        </div>
        <CloseButton onClose={onClose} />
      </header>
      <div className="pp-dialog-body pp-exempt">
        <label htmlFor="pp-exemption-reason">{t("micTest.exemptionReason")}</label>
        <select
          id="pp-exemption-reason"
          className="pp-select"
          value={reason}
          onChange={(e) => onReason(e.target.value as CameraExemptionReason)}
        >
          {CAMERA_EXEMPTION_REASONS.map((r) => (
            <option key={r} value={r}>
              {t(`micTest.exemption_${r}`)}
            </option>
          ))}
        </select>
        <label htmlFor="pp-exemption-note">{t("micTest.exemptionNote")}</label>
        <textarea
          id="pp-exemption-note"
          className="pp-textarea"
          maxLength={200}
          value={note}
          onChange={(e) => onNote(e.target.value)}
        />
        {state === "error" ? (
          <p role="alert" className="pp-error">
            {t("micTest.exemptionError")}
          </p>
        ) : null}
      </div>
      <footer className="pp-dialog-foot">
        <button type="button" className="btn btn-quiet" onClick={onClose} disabled={state === "saving"}>
          {t("common.cancel")}
        </button>
        <button
          type="button"
          className="btn btn-primary"
          onClick={onSubmit}
          disabled={state === "saving"}
        >
          {state === "saving" ? t("consent.saving") : t("micTest.exemptionSubmit")}
        </button>
      </footer>
    </PrepDialog>
  );
}

/** The lobby's tips, one click away instead of always on the page. */
export function TipsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useTranslations();
  const tips = [
    { icon: <VolumeIcon size={20} />, title: "tipQuietTitle", body: "tipQuietBody" },
    { icon: <MessageIcon size={20} />, title: "tipThinkTitle", body: "tipThinkBody" },
    { icon: <BookIcon size={20} />, title: "tipOwnWordsTitle", body: "tipOwnWordsBody" },
    { icon: <QuestionIcon size={20} />, title: "tipStuckTitle", body: "tipStuckBody" },
  ] as const;
  return (
    <PrepDialog open={open} onClose={onClose} labelledBy="pp-tips-title">
      <header className="pp-dialog-head">
        <h2 id="pp-tips-title" className="pp-dialog-title">
          {t("forestPrep.tipsTitle")}
        </h2>
        <CloseButton onClose={onClose} />
      </header>
      <div className="pp-dialog-body">
        <ul className="pp-dialog-how">
          {tips.map((tip) => (
            <li key={tip.title}>
              <span className="pp-dialog-icon" aria-hidden="true">
                {tip.icon}
              </span>
              <span>
                <strong>{t(`forestPrep.${tip.title}`)}</strong>
                <span>{t(`forestPrep.${tip.body}`)}</span>
              </span>
            </li>
          ))}
        </ul>
        <p className="pp-dialog-fine">{t("forestPrep.lobbyFooterNote")}</p>
      </div>
      <footer className="pp-dialog-foot">
        <button type="button" className="btn btn-primary" onClick={onClose}>
          {t("ocean.prepare.close")}
        </button>
      </footer>
    </PrepDialog>
  );
}
