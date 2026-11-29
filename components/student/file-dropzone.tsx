"use client";

import { useCallback, useState, useRef } from "react";
import { useTranslations } from "next-intl";
import { motion, AnimatePresence } from "framer-motion";
import { Chip } from "@/components/podtask/chip";
import { CheckBadge } from "@/components/podtask/check-badge";
import {
  DocIcon,
  FileTextIcon,
  FileUpIcon,
  ShieldIcon,
  UploadIcon,
  XIcon,
} from "@/components/podtask/icons";
import { useOcean, useTheme } from "@/components/providers/theme-provider";
import { cn, formatBytes } from "@/lib/utils";

const MAX_BYTES = 25 * 1024 * 1024;
const ALLOWED = [
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/msword",
  "text/plain",
];

export interface SelectedFile {
  name: string;
  size: number;
  type: string;
  file: File;
}

interface FileDropzoneProps {
  onFile: (file: SelectedFile | null) => void;
  selected: SelectedFile | null;
  progress: number;
  uploading: boolean;
}

export function FileDropzone({
  onFile,
  selected,
  progress,
  uploading,
}: FileDropzoneProps) {
  const t = useTranslations();
  const { theme } = useTheme();
  const forest = theme === "forest";
  // Ocean (DESIGN.md) restyles the forest markup; only its inner parts differ.
  const ocean = useOcean();
  const [drag, setDrag] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleFile = useCallback(
    (file: File | undefined) => {
      if (!file) return;
      setError(null);
      if (file.size > MAX_BYTES) {
        setError(t("upload.errorTooLarge"));
        return;
      }
      const isAllowed =
        ALLOWED.includes(file.type) ||
        /\.(pdf|docx|doc|txt)$/i.test(file.name);
      if (!isAllowed) {
        setError(t("upload.errorUnsupported"));
        return;
      }
      onFile({ name: file.name, size: file.size, type: file.type, file });
    },
    [onFile, t],
  );

  if (selected && forest) {
    return (
      <ForestSelectedFile
        selected={selected}
        progress={progress}
        uploading={uploading}
        onRemove={() => onFile(null)}
        ocean={ocean}
      />
    );
  }

  if (selected) {
    const done = progress >= 100;
    const ext = /\.([a-z0-9]{1,4})$/i.exec(selected.name)?.[1]?.toUpperCase();
    return (
      <motion.div
        layout
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        className="card"
        style={{ padding: 24, marginTop: 32 }}
        role="status"
        aria-live="polite"
        aria-busy={!done}
      >
        <div className="row" style={{ gap: 16 }}>
          <div
            style={{
              width: 56,
              height: 56,
              borderRadius: 16,
              background: "rgb(var(--white))",
              border: "1px solid rgb(var(--line))",
              boxShadow: "0 1px 2px rgba(16,24,40,0.06)",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              gap: 3,
              color: "rgb(var(--ink-2))",
              flexShrink: 0,
            }}
          >
            <DocIcon size={22} />
            {ext && (
              <span
                style={{
                  fontSize: 9,
                  fontWeight: 800,
                  letterSpacing: "0.08em",
                  lineHeight: 1,
                  color: "rgb(var(--muted))",
                }}
              >
                {ext}
              </span>
            )}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div
              style={{ fontWeight: 800, fontSize: 16, overflowWrap: "anywhere" }}
            >
              <bdi>{selected.name}</bdi>
            </div>
            <div
              className="text-muted"
              style={{ fontSize: 13, marginTop: 2 }}
            >
              {done ? (
                <>
                  <bdi>{formatBytes(selected.size)}</bdi> ·{" "}
                  <span style={{ color: "rgb(var(--ink))", fontWeight: 600 }}>
                    {t("upload.ready")}
                  </span>
                </>
              ) : (
                t("upload.uploadingPercent", { percent: progress })
              )}
            </div>
          </div>
          <UploadRing progress={progress} label={t("status.uploading")} />
          <button
            type="button"
            className="btn btn-ghost"
            disabled={uploading}
            onClick={() => onFile(null)}
            aria-label={t("common.cancel")}
          >
            <XIcon />
          </button>
        </div>
      </motion.div>
    );
  }

  return (
    <>
      <motion.div
        layout
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        className={cn("dropzone", drag && "drag", forest && "jr-dropzone")}
        style={forest ? { cursor: "pointer" } : { marginTop: 32, cursor: "pointer" }}
        role="button"
        tabIndex={0}
        aria-label={
          forest && ocean
            ? `${t("forestJourney.upload.drop")}, ${t("forestJourney.upload.choose")}. ${t("forestJourney.upload.hint")}`
            : forest
            ? `${t("forestJourney.upload.drop")}, ${t("forestJourney.upload.choose")}`
            : `${t("upload.dropHere")}, ${t("upload.orClick")}`
        }
        onClick={() => inputRef.current?.click()}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          handleFile(e.dataTransfer.files[0]);
        }}
      >
        {forest && ocean ? (
          <>
            <span className="oj-dz-icon" aria-hidden>
              <FileUpIcon size={30} />
            </span>
            <div className="jr-dz-title">{t("forestJourney.upload.drop")}</div>
            {/* Visual only: the whole zone is the control and opens the picker. */}
            <span className="btn btn-primary jr-dz-btn" aria-hidden>
              {t("forestJourney.upload.choose")}
            </span>
            <div className="oj-dz-formats" aria-hidden>
              <span className="oj-dz-format">PDF</span>
              <span className="oj-dz-format">DOCX</span>
              <span className="oj-dz-format">TXT</span>
              <span className="oj-dz-size">{t("upload.maxSize")}</span>
            </div>
          </>
        ) : forest ? (
          <>
            <FileUpIcon size={40} className="jr-dz-icon" aria-hidden />
            <div className="jr-dz-title">{t("forestJourney.upload.drop")}</div>
            {/* Visual only: the whole zone is the control and opens the picker. */}
            <span className="btn btn-primary jr-dz-btn" aria-hidden>
              {t("forestJourney.upload.choose")}
            </span>
            <div className="jr-dz-hint">{t("forestJourney.upload.hint")}</div>
          </>
        ) : (
          <>
            <div style={{ position: "relative", display: "inline-block" }}>
              <div
                style={{
                  width: 96,
                  height: 96,
                  borderRadius: "50%",
                  background:
                    "linear-gradient(135deg, rgba(125,211,252,0.3), rgba(253,164,175,0.3))",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  margin: "0 auto",
                  boxShadow:
                    "0 10px 30px rgba(14,165,233,0.18), inset 0 2px 0 rgba(255,255,255,0.6)",
                }}
              >
                <div
                  style={{
                    width: 64,
                    height: 64,
                    borderRadius: "50%",
                    background: "white",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    color: "rgb(var(--cyan))",
                  }}
                >
                  <UploadIcon size={28} />
                </div>
              </div>
            </div>
            <div
              style={{
                fontSize: 20,
                fontWeight: 800,
                marginTop: 20,
                letterSpacing: "-0.01em",
              }}
            >
              {t("upload.dropHere")}
            </div>
            <div className="text-muted" style={{ fontSize: 14, marginTop: 8 }}>
              {t("upload.orClick")}
            </div>
            <div
              className="row"
              style={{ gap: 12, marginTop: 24, justifyContent: "center", flexWrap: "wrap" }}
            >
              <Chip>PDF</Chip>
              <Chip>DOCX</Chip>
              <Chip>TXT</Chip>
              <Chip>{t("upload.maxSize")}</Chip>
            </div>
          </>
        )}
        <input
          ref={inputRef}
          type="file"
          hidden
          accept=".pdf,.doc,.docx,.txt,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
          onChange={(e) => handleFile(e.target.files?.[0])}
        />
      </motion.div>

      <AnimatePresence>
        {error && (
          <motion.div
            role="alert"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className={forest ? "jr-dz-error" : "card"}
            style={forest ? undefined : {
              marginTop: 20,
              padding: 18,
              background: "rgba(255,241,245,0.7)",
              boxShadow: "none",
              borderRadius: 18,
              color: "rgb(var(--pink-deep))",
              fontSize: 14,
              fontWeight: 600,
            }}
          >
            {error}
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

/**
 * Forest theme: the chosen file as one row with its upload state and a link
 * that removes it (the dropzone comes back, so another file can be chosen).
 */
function ForestSelectedFile({
  selected,
  progress,
  uploading,
  onRemove,
  ocean = false,
}: {
  selected: SelectedFile;
  progress: number;
  uploading: boolean;
  onRemove: () => void;
  /** Ocean: a file tile with its extension and the yellow check when uploaded. */
  ocean?: boolean;
}) {
  const t = useTranslations();
  const done = progress >= 100;
  const ext = ocean ? /\.([a-z0-9]{1,4})$/i.exec(selected.name)?.[1]?.toUpperCase() : undefined;
  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className={cn("jr-file", ocean && "oj-file")}
      data-done={ocean && done ? "true" : undefined}
      role="status"
      aria-live="polite"
      aria-busy={!done}
    >
      <span className="jr-file-icon" aria-hidden>
        <FileTextIcon size={ocean ? 24 : 30} />
        {ext ? <span className="oj-file-ext">{ext}</span> : null}
      </span>
      <div className="jr-file-meta">
        <div className="jr-file-name">
          <bdi>{selected.name}</bdi>
        </div>
        <div className="jr-file-sub">
          {done ? (
            ocean ? (
              <>
                <bdi className="mono">{formatBytes(selected.size)}</bdi>
                <span aria-hidden> · </span>
                <span className="oj-file-ready">{t("ocean.journey.upload.fileReady")}</span>
              </>
            ) : (
              <bdi>{formatBytes(selected.size)}</bdi>
            )
          ) : (
            t("forestJourney.upload.uploading", { percent: progress })
          )}
        </div>
      </div>
      <UploadRing progress={progress} label={t("status.uploading")} forest ocean={ocean} />
      <span className="jr-file-sep" aria-hidden />
      <button
        type="button"
        className="jr-link"
        disabled={uploading}
        onClick={onRemove}
      >
        {t("forestJourney.upload.remove")}
      </button>
    </motion.div>
  );
}

const RING_R = 13;
const RING_C = 2 * Math.PI * RING_R;

/** Progress ring that fills while uploading, then closes into a solid check seal. */
function UploadRing({
  progress,
  label,
  forest = false,
  ocean = false,
}: {
  progress: number;
  label: string;
  forest?: boolean;
  /** Ocean: the ring closes into the yellow check (DESIGN.md §3). */
  ocean?: boolean;
}) {
  const done = progress >= 100;
  const tone = forest ? "rgb(var(--ok))" : "rgb(var(--ink))";
  if (ocean) {
    return (
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={progress}
        aria-label={label}
        className="oj-ring"
        data-done={done ? "true" : undefined}
      >
        {done ? (
          <CheckBadge size={32} className="oj-ring-check" />
        ) : (
          <svg width={32} height={32} viewBox="0 0 32 32" aria-hidden className="oj-ring-svg">
            <circle cx={16} cy={16} r={RING_R} fill="none" stroke="rgb(var(--line))" strokeWidth={2.5} />
            <circle
              cx={16}
              cy={16}
              r={RING_R}
              fill="none"
              stroke="rgb(var(--cyan))"
              strokeWidth={2.5}
              strokeLinecap="round"
              strokeDasharray={RING_C}
              strokeDashoffset={RING_C * (1 - Math.min(progress, 100) / 100)}
              style={{ transition: "stroke-dashoffset .15s" }}
            />
          </svg>
        )}
      </div>
    );
  }
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={progress}
      aria-label={label}
      style={{ position: "relative", width: 32, height: 32, flexShrink: 0 }}
    >
      <svg
        width={32}
        height={32}
        viewBox="0 0 32 32"
        aria-hidden
        style={{ transform: "rotate(-90deg)" }}
      >
        <circle
          cx={16}
          cy={16}
          r={RING_R}
          fill="none"
          stroke="rgb(var(--line))"
          strokeWidth={2.5}
        />
        <circle
          cx={16}
          cy={16}
          r={RING_R}
          fill="none"
          stroke={tone}
          strokeWidth={2.5}
          strokeLinecap="round"
          strokeDasharray={RING_C}
          strokeDashoffset={RING_C * (1 - Math.min(progress, 100) / 100)}
          style={{ transition: "stroke-dashoffset .15s" }}
        />
      </svg>
      <AnimatePresence>
        {done && (
          <motion.span
            initial={{ scale: 0.6, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ type: "spring", stiffness: 520, damping: 26 }}
            style={{
              position: "absolute",
              inset: 0,
              borderRadius: "50%",
              background: tone,
              color: "rgb(var(--white))",
              display: "grid",
              placeItems: "center",
              boxShadow: forest ? "none" : "0 6px 16px rgba(16,24,40,0.22)",
            }}
          >
            <svg
              width={15}
              height={15}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={3}
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden
            >
              <motion.path
                d="M20 6 9 17l-5-5"
                initial={{ pathLength: 0 }}
                animate={{ pathLength: 1 }}
                transition={{ duration: 0.28, delay: 0.08, ease: "easeOut" }}
              />
            </svg>
          </motion.span>
        )}
      </AnimatePresence>
    </div>
  );
}

/**
 * Forest theme: the "before you start" column next to the dropzone on the
 * assignment upload and self-practice screens (three numbered tips and who
 * gets to see the document).
 */
export function ForestUploadGuide({ variant }: { variant: "assignment" | "self" }) {
  const tf = useTranslations("forestJourney.upload");
  const ocean = useOcean();
  if (ocean && variant === "self") return <OceanSelfGuide />;
  const tip = variant === "self" ? "selfTip" : "tip";
  const privacy = variant === "self" ? "selfPrivacy" : "privacy";
  return (
    <aside className="jr-guide" aria-labelledby="jr-guide-title">
      <h2 id="jr-guide-title" className="jr-guide-title">
        {tf("beforeTitle")}
      </h2>
      <ol className="jr-numbered">
        {[1, 2, 3].map((n) => (
          <li key={n}>
            <span className="jr-num" aria-hidden>
              {n}
            </span>
            <div>
              <div className="jr-num-title">{tf(`${tip}${n}Title`)}</div>
              <p>{tf(`${tip}${n}Body`)}</p>
            </div>
          </li>
        ))}
      </ol>
      <div className="jr-privacy">
        <ShieldIcon size={24} aria-hidden />
        <div>
          <div className="jr-privacy-title">{tf(`${privacy}Title`)}</div>
          <p>{tf(`${privacy}Body`)}</p>
        </div>
      </div>
    </aside>
  );
}

/**
 * Ocean, self practice: how a practice session works (upload, talk, feedback
 * with the yellow check), one practical tip and who sees the document.
 */
function OceanSelfGuide() {
  const tf = useTranslations("forestJourney.upload");
  const th = useTranslations("ocean.home.practice");
  const to = useTranslations("ocean.journey.self");
  return (
    <aside className="jr-guide oj-guide" aria-labelledby="jr-guide-title">
      <h2 id="jr-guide-title" className="jr-guide-title">
        {to("howTitle")}
      </h2>
      <ol className="jr-numbered oj-how">
        {([1, 2, 3] as const).map((n) => (
          <li key={n}>
            {n === 3 ? (
              <CheckBadge size={32} className="oj-how-check" />
            ) : (
              <span className="jr-num" aria-hidden>
                {n}
              </span>
            )}
            <div>
              <div className="jr-num-title">{th(`step${n}`)}</div>
              <p>{to(`how${n}Body`)}</p>
            </div>
          </li>
        ))}
      </ol>
      <div className="oj-tip">
        <div className="oj-tip-title">{tf("selfTip2Title")}</div>
        <p>{tf("selfTip2Body")}</p>
      </div>
      <div className="jr-privacy">
        <ShieldIcon size={24} aria-hidden />
        <div>
          <div className="jr-privacy-title">{tf("selfPrivacyTitle")}</div>
          <p>{tf("selfPrivacyBody")}</p>
        </div>
      </div>
    </aside>
  );
}
