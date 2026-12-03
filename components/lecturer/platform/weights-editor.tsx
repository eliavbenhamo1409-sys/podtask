"use client";

/**
 * The pedagogical focus picker (spec §5): three preset cards, then the six
 * criterion weights behind a disclosure (progressive disclosure). Choosing a
 * card sets all six weights at once; sliders and numbers allow customising;
 * the live total must be exactly 100, normalising is an explicit action, and
 * the lecturer can always return to the preset's weights.
 */
import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import {
  CRITERIA,
  PRESETS,
  isValidWeights,
  normalizeWeights,
  presetWeights,
  setWeight,
  sumWeights,
  weightsEqual,
  type PresetKey,
  type Weights,
} from "@/lib/pedagogy";
import { BookIcon, BulbIcon, HistoryIcon } from "@/components/podtask/icons";
import { CheckBadge } from "@/components/podtask/check-badge";
import s from "./workspace.module.css";

const ICONS = { book: BookIcon, route: HistoryIcon, spark: BulbIcon } as const;

export interface WeightsValue {
  presetKey: PresetKey | null;
  weights: Weights;
}

interface WeightsEditorProps {
  locale: "he" | "en";
  value: WeightsValue;
  presetOverrides: unknown;
  onChange: (next: WeightsValue) => void;
  /** Open the weights table from the start (the rubrics page). */
  defaultOpen?: boolean;
  disabled?: boolean;
}

export function WeightsEditor({ locale, value, presetOverrides, onChange, defaultOpen = false, disabled = false }: WeightsEditorProps) {
  const t = useTranslations("platformLecturer.weights");
  const [open, setOpen] = useState(defaultOpen);
  const tableId = useId();
  const total = sumWeights(value.weights);
  const base = value.presetKey ? presetWeights(value.presetKey, presetOverrides, isValidWeights) : null;
  const customized = !base || !weightsEqual(base, value.weights);

  function pick(key: PresetKey) {
    if (disabled) return;
    onChange({ presetKey: key, weights: presetWeights(key, presetOverrides, isValidWeights) });
  }

  return (
    <div className={s.stack}>
      <div className={s.grid3} role="radiogroup" aria-label={t("focusQuestion")}>
        {PRESETS.map((p) => {
          const Icon = ICONS[p.icon as keyof typeof ICONS] ?? BookIcon;
          const on = value.presetKey === p.key;
          return (
            <button
              key={p.key}
              type="button"
              role="radio"
              aria-checked={on}
              className={`${s.preset} ${on ? s.presetOn : ""}`}
              onClick={() => pick(p.key)}
              disabled={disabled}
            >
              {on ? <CheckBadge size={22} className={s.presetCheck} /> : null}
              <span className={s.presetIcon} aria-hidden>
                <Icon size={22} strokeWidth={1.7} />
              </span>
              <span className={s.presetName}>{p.label[locale]}</span>
              <span className={s.presetDesc}>{p.description[locale]}</span>
              <span className={s.presetFor}>
                {t("suitedFor")}: {p.suitedFor[locale]}
              </span>
            </button>
          );
        })}
      </div>

      <div className={s.totalBar}>
        <div className={s.row}>
          <span className={`${s.total} ${total !== 100 ? s.totalBad : ""}`} aria-live="polite">
            {t("total", { total })}
          </span>
          {customized ? <span className={s.badge}>{t("customized")}</span> : <span className={s.badge}>{t("presetWeights")}</span>}
        </div>
        <div className={s.row}>
          <button type="button" className={s.linkButton} aria-expanded={open} aria-controls={tableId} onClick={() => setOpen((v) => !v)}>
            {open ? t("hideWeights") : t("customize")}
          </button>
          {open && total !== 100 && total > 0 ? (
            <button type="button" className={s.linkButton} onClick={() => onChange({ ...value, weights: normalizeWeights(value.weights) })} disabled={disabled}>
              {t("normalize")}
            </button>
          ) : null}
          {open && customized && value.presetKey ? (
            <button type="button" className={s.linkButton} onClick={() => pick(value.presetKey as PresetKey)} disabled={disabled}>
              {t("reset")}
            </button>
          ) : null}
        </div>
      </div>

      {open ? (
        <div id={tableId} className={s.weights}>
          {CRITERIA.map((c) => {
            const w = value.weights[c.key] ?? 0;
            const inputId = `${tableId}-${c.key}`;
            return (
              <div key={c.key} className={`${s.weightRow} ${w === 0 ? s.weightOff : ""}`}>
                <label className={s.weightLabel} htmlFor={inputId}>
                  <span className={s.weightName}>{c.label[locale]}</span>
                  <span className={s.weightShort}>{w === 0 ? t("notAssessed") : c.short[locale]}</span>
                </label>
                <div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={w}
                    className={s.slider}
                    aria-label={c.label[locale]}
                    onChange={(e) => onChange({ ...value, weights: setWeight(value.weights, c.key, Number(e.target.value)) })}
                    disabled={disabled}
                  />
                  <div className={s.bar} aria-hidden>
                    <div className={s.barFill} style={{ width: `${Math.min(100, w)}%` }} />
                  </div>
                </div>
                <input
                  id={inputId}
                  type="number"
                  min={0}
                  max={100}
                  step={1}
                  inputMode="numeric"
                  className={`input ${s.number}`}
                  value={w}
                  onChange={(e) => onChange({ ...value, weights: setWeight(value.weights, c.key, Number(e.target.value)) })}
                  disabled={disabled}
                />
              </div>
            );
          })}
          <p className={s.hint}>{t("weightsNote")}</p>
        </div>
      ) : null}
    </div>
  );
}
