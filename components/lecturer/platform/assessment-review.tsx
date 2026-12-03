"use client";

/**
 * The proposed, evidence-based assessment and the lecturer's decision
 * (spec §14, §19): every active criterion with its score or an explicit
 * "not enough evidence", the student's own words behind it, and approve /
 * adjust (with a reason) / return. A partial assessment is never shown as a
 * final grade and cannot be approved as is.
 */
import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "@/lib/i18n/navigation";
import { CRITERIA, LEVEL_LABELS, type CriterionKey } from "@/lib/pedagogy";
import { CheckBadge } from "@/components/podtask/check-badge";
import { reviewAssessment } from "@/lib/lecturer/platform-client";
import s from "./workspace.module.css";

export interface PedagogyCriterion {
  key: CriterionKey;
  weight: number;
  active: boolean;
  status: "sufficient" | "limited" | "insufficient";
  score: number | null;
  provisionalScore: number | null;
  level: number | null;
  evidence: Array<{ questionId: string; text: string; verified: boolean }>;
  strengths: string[];
  improvements: string[];
  confidence: "high" | "medium" | "low" | "none";
}

export interface PedagogyBlock {
  criteria: PedagogyCriterion[];
  overall: { score: number | null; status: "complete" | "partial" | "insufficient"; assessedWeight: number; missing: CriterionKey[] };
  requiresHumanReview: boolean;
  reviewReasons: string[];
  scopeAudit?: { offScope: number; lines: string[] };
  rubric?: { version: number | null };
}

export interface ReviewState {
  decision: "approved" | "adjusted" | "returned";
  finalScore: number | null;
  proposedScore: number | null;
  reason: string | null;
  decidedAt: string;
}

export interface ReviewHistoryItem {
  decision: string;
  finalScore: number | null;
  reason: string | null;
  decidedAt: string;
}

export function AssessmentReview({
  interviewId,
  block,
  review,
  history,
  canReview,
}: {
  interviewId: string;
  block: PedagogyBlock;
  review: ReviewState | null;
  history: ReviewHistoryItem[];
  canReview: boolean;
}) {
  const t = useTranslations("platformLecturer.review");
  const te = useTranslations("platformLecturer.errors");
  const locale = (useLocale() === "en" ? "en" : "he") as "he" | "en";
  const router = useRouter();
  const complete = block.overall.status === "complete";
  const [decision, setDecision] = useState<"approved" | "adjusted" | "returned">(complete ? "approved" : "adjusted");
  const [finalScore, setFinalScore] = useState<string>(block.overall.score !== null ? String(block.overall.score) : "");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(!review);

  async function submit() {
    setError(null);
    if ((decision === "adjusted" || decision === "returned") && !reason.trim()) {
      setError(te("reason_required"));
      return;
    }
    const score = decision === "adjusted" ? Number(finalScore) : null;
    if (decision === "adjusted" && (!Number.isFinite(score) || (score as number) < 0 || (score as number) > 100)) {
      setError(te("invalid_score"));
      return;
    }
    setBusy(true);
    const r = await reviewAssessment({ interviewId, decision, finalScore: score, criteria: {}, reason });
    setBusy(false);
    if (!r.ok) {
      setError(te.has(r.error.code) ? te(r.error.code) : te("unexpected_error"));
      return;
    }
    setOpen(false);
    router.refresh();
  }

  const active = block.criteria.filter((c) => c.active);
  return (
    <div className={s.stack}>
      <div className={s.overall}>
        <div>
          <div className={s.overallMeta}>{t("proposed")}</div>
          <div className={s.overallScore}>{block.overall.score ?? "—"}</div>
        </div>
        <div className={s.overallMeta} style={{ maxWidth: 520 }}>
          {complete
            ? t("completeNote")
            : block.overall.status === "partial"
              ? t("partialNote", { weight: block.overall.assessedWeight })
              : t("insufficientNote")}
          {review ? (
            <div style={{ marginTop: 6, fontWeight: 700 }}>
              {review.decision === "returned" ? t("decisionReturned") : t("decisionFinal", { score: review.finalScore ?? "—" })}
            </div>
          ) : null}
        </div>
      </div>

      <div className={s.criteria}>
        {active.map((c) => {
          const def = CRITERIA.find((d) => d.key === c.key)!;
          const levelLabel = c.level !== null && c.level >= 1 ? LEVEL_LABELS[Math.min(4, Math.max(1, Math.round(c.level))) as 1 | 2 | 3 | 4][locale] : null;
          return (
            <article key={c.key} className={s.criterion} aria-label={def.label[locale]}>
              <div className={s.criterionHead}>
                <div>
                  <div className={s.listName}>{def.label[locale]}</div>
                  <div className={s.meta}>{t("weight", { weight: c.weight })}</div>
                </div>
                {c.status === "sufficient" ? (
                  <div style={{ textAlign: "end" }}>
                    <div className={s.score}>{c.score}</div>
                    <div className={s.meta}>
                      {levelLabel ? `${levelLabel} · ` : ""}
                      {t(`confidence_${c.confidence}`)}
                    </div>
                  </div>
                ) : (
                  <div className={s.scoreMuted}>{c.status === "limited" ? t("limited", { score: c.provisionalScore ?? "—" }) : t("insufficient")}</div>
                )}
              </div>
              {c.evidence.length ? (
                <div className={s.stack} style={{ gap: 8 }}>
                  {c.evidence.slice(0, 3).map((e, i) => (
                    <blockquote key={i} className={`${s.quote} ${e.verified ? "" : s.quoteUnverified}`}>
                      “{e.text}”{e.verified ? "" : ` (${t("unverified")})`}
                    </blockquote>
                  ))}
                </div>
              ) : (
                <p className={s.hint}>{t("noEvidence")}</p>
              )}
              {c.strengths.length || c.improvements.length ? (
                <div className={s.grid2}>
                  {c.strengths.length ? (
                    <div>
                      <div className={s.label}>{t("strengths")}</div>
                      <ul style={{ margin: "4px 0 0", paddingInlineStart: 18 }} className={s.hint}>
                        {c.strengths.map((x) => <li key={x}>{x}</li>)}
                      </ul>
                    </div>
                  ) : null}
                  {c.improvements.length ? (
                    <div>
                      <div className={s.label}>{t("improvements")}</div>
                      <ul style={{ margin: "4px 0 0", paddingInlineStart: 18 }} className={s.hint}>
                        {c.improvements.map((x) => <li key={x}>{x}</li>)}
                      </ul>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </article>
          );
        })}
      </div>

      {block.scopeAudit && block.scopeAudit.offScope > 0 ? (
        <div className={s.banner} role="note">
          <div>
            <div className={s.bannerTitle}>{t("scopeTitle", { n: block.scopeAudit.offScope })}</div>
            <div>{t("scopeBody")}</div>
            <ul style={{ margin: "6px 0 0", paddingInlineStart: 18 }}>
              {block.scopeAudit.lines.slice(0, 5).map((l) => <li key={l}>“{l}”</li>)}
            </ul>
          </div>
        </div>
      ) : null}

      {canReview ? (
        <section className={s.card} aria-labelledby="rv-form">
          <div className={s.row} style={{ justifyContent: "space-between" }}>
            <h3 id="rv-form" className={s.cardTitle}>{review ? t("changeTitle") : t("decideTitle")}</h3>
            {review && !open ? (
              <button type="button" className={s.linkButton} onClick={() => setOpen(true)}>
                {t("change")}
              </button>
            ) : null}
          </div>
          {open ? (
            <div className={s.stack} style={{ marginTop: 14 }}>
              <div className={s.segmented} role="radiogroup" aria-label={t("decideTitle")}>
                {(["approved", "adjusted", "returned"] as const).map((d) => (
                  <button
                    key={d}
                    type="button"
                    role="radio"
                    aria-checked={decision === d}
                    disabled={d === "approved" && !complete}
                    className={`${s.segment} ${decision === d ? s.segmentOn : ""}`}
                    onClick={() => setDecision(d)}
                  >
                    {t(`decide_${d}`)}
                  </button>
                ))}
              </div>
              {!complete ? <p className={s.hint}>{t("approveDisabled")}</p> : null}
              {decision === "adjusted" ? (
                <label className={s.field} style={{ maxWidth: 200 }}>
                  <span className={s.label}>{t("finalScore")}</span>
                  <input className="input" type="number" min={0} max={100} value={finalScore} onChange={(e) => setFinalScore(e.target.value)} />
                </label>
              ) : null}
              {decision !== "approved" ? (
                <label className={s.field}>
                  <span className={s.label}>{t("reason")}</span>
                  <textarea className={`input ${s.textarea}`} maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t("reasonPlaceholder")} />
                </label>
              ) : null}
              <div className={s.row}>
                <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void submit()}>
                  {busy ? t("saving") : t("submit")}
                </button>
                {error ? <span className={s.error} role="alert">{error}</span> : null}
              </div>
              <p className={s.hint}>{t("auditNote")}</p>
            </div>
          ) : review ? (
            <div className={s.row} style={{ marginTop: 10 }}>
              <CheckBadge size={22} />
              <span>{review.decision === "returned" ? t("decisionReturned") : t("decisionFinal", { score: review.finalScore ?? "—" })}</span>
              {review.reason ? <span className={s.hint}>· {review.reason}</span> : null}
            </div>
          ) : null}
          {history.length > 1 ? (
            <details style={{ marginTop: 12 }}>
              <summary className={s.hint}>{t("history", { n: history.length })}</summary>
              <ul className={s.list} style={{ marginTop: 8 }}>
                {history.map((h, i) => (
                  <li key={i} className={s.listItem}>
                    <span className={s.listMain}>
                      <span className={s.listName}>{t(`decide_${h.decision}` as "decide_approved")}{h.finalScore !== null ? ` · ${h.finalScore}` : ""}</span>
                      <span className={s.meta}>{new Date(h.decidedAt).toLocaleString(locale === "he" ? "he-IL" : "en-GB")}{h.reason ? ` · ${h.reason}` : ""}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </section>
      ) : (
        <p className={s.hint}>{t("cannotReview")}</p>
      )}
    </div>
  );
}
