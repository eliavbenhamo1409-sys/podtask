"use client";

import type { CSSProperties } from "react";
import { motion } from "framer-motion";
import { useTranslations } from "next-intl";
import { Link } from "@/lib/i18n/navigation";
import { Chip } from "@/components/podtask/chip";
import { Eyebrow } from "@/components/podtask/eyebrow";
import { GlowOrb } from "@/components/podtask/glow-orb";
import { Waveform } from "@/components/podtask/waveform";
import { useTheme } from "@/components/providers/theme-provider";
import {
  ArrowIcon,
  FilePlusIcon,
  HistoryIcon,
  MicIcon,
  SparkIcon,
  UploadIcon,
} from "@/components/podtask/icons";

// Resting heights (% of the strip) of the band's sound-wave watermark: the
// brand motif, centred bars, tallest in the middle third.
const BAND_WAVE = [
  18, 34, 52, 70, 44, 86, 60, 30, 72, 94, 56, 38, 66, 82, 48, 26, 58, 76, 40,
  22, 50, 68, 36, 20, 14,
];
// Three slightly different speeds so the loop never lines up visibly.
const BAND_WAVE_SPEED = [1, 1.18, 0.86];

export function SelfInitiatedHero() {
  const t = useTranslations();
  const { theme } = useTheme();

  if (theme === "forest") {
    // Quiet band: what self practice is, one primary action, one way back
    // to past conversations. No orb; the only motion is the faint wave
    // breathing slowly behind the text (styled on the dashboard only).
    return (
      <section className="fh-band" aria-labelledby="fh-band-title">
        <span className="fh-band-wave" aria-hidden="true">
          {BAND_WAVE.map((h, i) => (
            <span
              key={i}
              style={
                {
                  "--h": h,
                  "--k": BAND_WAVE_SPEED[i % BAND_WAVE_SPEED.length],
                  "--p": ((i * 0.11) % 1).toFixed(2),
                } as CSSProperties
              }
            />
          ))}
        </span>
        <div className="fh-band-text">
          <div className="eyebrow">{t("forestHome.self.eyebrow")}</div>
          <h2 id="fh-band-title" className="fh-band-title">
            {t("forestHome.self.title")}
          </h2>
          <p className="fh-band-body">{t("forestHome.self.body")}</p>
        </div>
        <div className="fh-band-actions">
          <Link href="/student/self/new" className="btn btn-primary btn-lg fh-band-cta">
            {t("forestHome.self.cta")}
            <FilePlusIcon size={22} aria-hidden />
          </Link>
          <Link href="/student/history" className="fh-band-link">
            {t("forestHome.self.past")}
            <HistoryIcon size={22} aria-hidden />
          </Link>
        </div>
      </section>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.55, delay: 0.05 }}
      className="card-hero card-pad"
      style={{ padding: 40, position: "relative", marginTop: 40 }}
    >
      <div className="grid-hero">
        <div>
          <Eyebrow icon={<SparkIcon size={14} />}>
            {t("self.eyebrow")}
          </Eyebrow>
          <h2 className="title" style={{ fontSize: 34, marginTop: 8 }}>
            {t("self.title")}
          </h2>
          <p className="subtitle" style={{ marginTop: 12, maxWidth: 520 }}>
            {t("self.subtitle")}
          </p>

          <ul
            className="text-muted"
            style={{
              listStyle: "none",
              padding: 0,
              marginTop: 20,
              display: "grid",
              gap: 10,
              fontSize: 14,
              fontWeight: 600,
              maxWidth: 520,
            }}
          >
            <li className="row" style={{ gap: 10 }}>
              <span style={{ color: "rgb(var(--cyan))" }}>
                <UploadIcon size={16} />
              </span>
              {t("self.step1")}
            </li>
            <li className="row" style={{ gap: 10 }}>
              <span style={{ color: "rgb(var(--cyan))" }}>
                <SparkIcon size={16} />
              </span>
              {t("self.step2")}
            </li>
            <li className="row" style={{ gap: 10 }}>
              <span style={{ color: "rgb(var(--cyan))" }}>
                <MicIcon size={16} />
              </span>
              {t("self.step3")}
            </li>
          </ul>

          <div className="row" style={{ gap: 12, marginTop: 28, flexWrap: "wrap" }}>
            <Link href="/student/self/new" className="btn btn-primary btn-lg">
                <UploadIcon size={18} />
                {t("self.cta")}
                <span className="icon-flip">
                  <ArrowIcon />
                </span>
              </Link>
            <Link href="/student/history" className="btn btn-secondary btn-lg">
                {t("self.viewPast")}
              </Link>
          </div>
        </div>

        <div
          className="grid-hero-visual"
          style={{
            position: "relative",
            height: 280,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <div
            style={{
              position: "absolute",
              inset: 0,
              background:
                "radial-gradient(circle at 50% 50%, rgba(125,211,252,0.18), transparent 70%)",
              borderRadius: "50%",
            }}
          />
          <GlowOrb size={200} spinDuration={14} float />
          <div
            style={{
              position: "absolute",
              bottom: 6,
              insetInlineStart: 0,
              insetInlineEnd: 0,
              textAlign: "center",
            }}
          >
            <Chip variant="cyan" className="text-[11px]">
              <Waveform />
              {t("self.hostHint")}
            </Chip>
          </div>
        </div>
      </div>
    </motion.div>
  );
}
