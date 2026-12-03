import { getLocale, getTranslations } from "next-intl/server";
import { Link } from "@/lib/i18n/navigation";
import { CRITERIA, type CriterionKey } from "@/lib/pedagogy";
import { CheckBadge } from "@/components/podtask/check-badge";
import type { StudentResult } from "@/lib/student/platform-results";
import s from "@/components/lecturer/platform/workspace.module.css";

interface CriterionView {
  key: CriterionKey;
  active: boolean;
  status: string;
  score: number | null;
  strengths: string[];
  improvements: string[];
}

/**
 * The student's end-of-interview screen for rubric-based assignments:
 * "submitted, awaiting your lecturer" until approval, then the approved grade
 * with what each criterion was based on. Never a partial grade presented as
 * final, never the lecturer-only details (unverified quotes, review notes).
 */
export async function PlatformResultCard({ result, assignmentTitle }: { result: Exclude<StudentResult, { kind: "legacy" }>; assignmentTitle: string }) {
  const t = await getTranslations("platformStudent.result");
  const locale = (await getLocale()) === "en" ? "en" : "he";
  const lecturer = result.lecturerName || t("yourLecturer");
  const criteria = ((result.kind === "approved" || result.kind === "proposed" ? (result.block?.criteria as CriterionView[] | undefined) : undefined) ?? []).filter((c) => c.active);
  const overall = result.kind === "proposed" ? ((result.block?.overall as { score: number | null; status: string } | undefined) ?? null) : null;

  return (
    <div className={s.wrap} style={{ maxWidth: 860 }}>
      <div className={s.card} style={{ textAlign: "center", padding: 36 }}>
        <div style={{ display: "flex", justifyContent: "center" }}>
          <CheckBadge size={64} title={t("submitted")} />
        </div>
        <div className={s.eyebrow} style={{ marginTop: 16 }}>{assignmentTitle}</div>
        <h1 className={s.title} style={{ marginTop: 8 }}>
          {result.kind === "approved" ? t("approvedTitle") : result.kind === "proposed" ? t("proposedTitle") : t("doneTitle")}
        </h1>
        <p className={s.subtitle} style={{ margin: "10px auto 0" }}>
          {result.kind === "awaiting"
            ? t("awaitingBody", { lecturer })
            : result.kind === "hidden"
              ? t("hiddenBody", { lecturer })
              : result.kind === "approved"
                ? result.decision === "adjusted"
                  ? t("adjustedBody", { lecturer })
                  : t("approvedBody", { lecturer })
                : t("proposedBody", { lecturer })}
        </p>
        {result.kind === "approved" && result.finalScore !== null ? (
          <div style={{ marginTop: 22 }}>
            <div className={s.score} style={{ fontSize: 56 }}>{result.finalScore}</div>
            <div className={s.meta}>{t("finalScore")}</div>
          </div>
        ) : null}
        {result.kind === "proposed" && overall?.status === "complete" && overall.score !== null ? (
          <div style={{ marginTop: 22 }}>
            <div className={s.score} style={{ fontSize: 56 }}>{overall.score}</div>
            <div className={s.meta}>{t("proposedScore")}</div>
          </div>
        ) : null}
      </div>

      {criteria.length ? (
        <section className={s.card} aria-labelledby="res-criteria">
          <h2 id="res-criteria" className={s.cardTitle}>{t("criteriaTitle")}</h2>
          <p className={s.cardHint}>{t("criteriaHint")}</p>
          <div className={s.criteria} style={{ marginTop: 16 }}>
            {criteria.map((c) => {
              const def = CRITERIA.find((d) => d.key === c.key);
              if (!def) return null;
              return (
                <article key={c.key} className={s.criterion}>
                  <div className={s.criterionHead}>
                    <span className={s.listName}>{def.label[locale]}</span>
                    {c.status === "sufficient" && c.score !== null ? <span className={s.score}>{c.score}</span> : <span className={s.scoreMuted}>{t("notAssessed")}</span>}
                  </div>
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
                </article>
              );
            })}
          </div>
          <p className={s.hint} style={{ marginTop: 14 }}>{t("fairness")}</p>
        </section>
      ) : null}

      <div className={s.row} style={{ justifyContent: "center" }}>
        <Link href="/student" className="btn btn-primary">
          {t("back")}
        </Link>
      </div>
    </div>
  );
}
