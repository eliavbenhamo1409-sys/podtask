"use client";

/**
 * "My rubrics" (spec §5): saved, reusable rubrics. Each starts from a focus
 * preset; the weights must sum to 100 to be saved. Published assignments keep
 * their own snapshot, so editing a saved rubric never changes them.
 */
import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "@/lib/i18n/navigation";
import { CRITERIA, PRESETS, isValidWeights, presetWeights, sumWeights } from "@/lib/pedagogy";
import { archiveRubric, saveRubric } from "@/lib/lecturer/platform-client";
import type { SavedRubric } from "@/lib/lecturer/platform-types";
import { WeightsEditor, type WeightsValue } from "./weights-editor";
import s from "./workspace.module.css";

interface Editing {
  id: string | null;
  name: string;
  value: WeightsValue;
}

export function RubricsManager({ rubrics, presetOverrides }: { rubrics: SavedRubric[]; presetOverrides: unknown }) {
  const t = useTranslations("platformLecturer.rubrics");
  const te = useTranslations("platformLecturer.errors");
  const locale = (useLocale() === "en" ? "en" : "he") as "he" | "en";
  const router = useRouter();
  const [editing, setEditing] = useState<Editing | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function startNew() {
    setError(null);
    setEditing({ id: null, name: "", value: { presetKey: "knowledge_understanding", weights: presetWeights("knowledge_understanding", presetOverrides, isValidWeights) } });
  }

  async function save() {
    if (!editing) return;
    if (!editing.name.trim()) {
      setError(t("nameRequired"));
      return;
    }
    if (sumWeights(editing.value.weights) !== 100) {
      setError(te("weights_must_sum_to_100"));
      return;
    }
    setBusy(true);
    const r = await saveRubric({ id: editing.id, name: editing.name, presetKey: editing.value.presetKey, weights: editing.value.weights, details: {} });
    setBusy(false);
    if (!r.ok) {
      setError(te.has(r.error.code) ? te(r.error.code) : te("unexpected_error"));
      return;
    }
    setEditing(null);
    router.refresh();
  }

  async function archive(id: string) {
    if (!window.confirm(t("archiveConfirm"))) return;
    const r = await archiveRubric(id);
    if (!r.ok) setError(te.has(r.error.code) ? te(r.error.code) : te("unexpected_error"));
    else router.refresh();
  }

  return (
    <div className={s.stack}>
      {editing ? (
        <section className={s.card} aria-labelledby="rb-edit">
          <h2 id="rb-edit" className={s.cardTitle}>{editing.id ? t("editTitle") : t("newTitle")}</h2>
          <div className={s.stack} style={{ marginTop: 16 }}>
            <label className={s.field}>
              <span className={s.label}>{t("name")}</span>
              <input className="input" value={editing.name} maxLength={120} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
            </label>
            <WeightsEditor locale={locale} value={editing.value} presetOverrides={presetOverrides} defaultOpen onChange={(value) => setEditing({ ...editing, value })} />
            <div className={s.row}>
              <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void save()}>
                {busy ? t("saving") : t("save")}
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => setEditing(null)}>
                {t("cancel")}
              </button>
              {error ? <span className={s.error} role="alert">{error}</span> : null}
            </div>
          </div>
        </section>
      ) : (
        <div className={s.row}>
          <button type="button" className="btn btn-primary" onClick={startNew}>
            {t("create")}
          </button>
          {error ? <span className={s.error} role="alert">{error}</span> : null}
        </div>
      )}

      {rubrics.length === 0 ? (
        <div className={s.empty}>{t("empty")}</div>
      ) : (
        <ul className={s.list}>
          {rubrics.map((r) => (
            <li key={r.id} className={s.listItem}>
              <span className={s.listMain}>
                <span className={s.listName}>{r.name}</span>
                <span className={s.meta}>
                  {(r.presetKey ? PRESETS.find((p) => p.key === r.presetKey)?.label[locale] : t("custom")) + " · "}
                  {CRITERIA.filter((c) => (r.weights[c.key] ?? 0) > 0)
                    .map((c) => `${c.label[locale]} ${r.weights[c.key]}%`)
                    .join(" · ")}
                </span>
              </span>
              <span className={s.row}>
                <button type="button" className={s.linkButton} onClick={() => setEditing({ id: r.id, name: r.name, value: { presetKey: r.presetKey, weights: r.weights } })}>
                  {t("edit")}
                </button>
                <button type="button" className={s.linkButton} onClick={() => void archive(r.id)}>
                  {t("archive")}
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
