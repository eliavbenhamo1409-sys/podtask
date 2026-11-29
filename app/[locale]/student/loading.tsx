import { getTranslations } from "next-intl/server";
import { StudentAppShell } from "@/components/student/student-app-shell";
import { getSkin } from "@/lib/theme/server";

/**
 * Route-level loading state for the student screens: the shell stays put and
 * the content area shows a quiet skeleton instead of a blank page.
 * The skel-* classes are hooks for the forest theme (auth.css); the classic
 * look comes from .skeleton and the inline sizes alone. Ocean browsers get
 * a neutral heading-and-cards silhouette (OceanLoading below).
 */
export default async function StudentLoading() {
  if ((await getSkin()) === "ocean") return <OceanLoading />;
  return (
    <StudentAppShell>
      <div className="page skel-page" role="status" aria-busy="true">
        <div className="skeleton skel-line skel-eyebrow" style={{ width: 120, height: 14 }} />
        <div
          className="skeleton skel-line skel-heading"
          style={{ width: "min(520px, 80%)", height: 44, marginTop: 18 }}
        />
        <div
          className="skeleton skel-line"
          style={{ width: "min(420px, 60%)", height: 16, marginTop: 14 }}
        />
        <div
          className="skeleton skel-block skel-band"
          style={{ height: 260, marginTop: 40, borderRadius: 32 }}
        />
        <div className="grid-cards skel-grid" style={{ marginTop: 32 }}>
          <div className="skeleton skel-block" style={{ height: 180, borderRadius: 32 }} />
          <div className="skeleton skel-block" style={{ height: 180, borderRadius: 32 }} />
        </div>
      </div>
    </StudentAppShell>
  );
}

/**
 * Ocean skin: one neutral silhouette for every student route (DESIGN.md §8).
 * This boundary covers the home, history, help, an assignment, the lobby,
 * the report..., so it promises nothing route-specific: a page heading and
 * white cards with a soft shimmer, no navy panel. The shell stays put.
 * Styles: styles/themes/ocean/student.css (.os-skel*).
 */
async function OceanLoading() {
  const t = await getTranslations("common");
  return (
    <StudentAppShell>
      <div className="page os-skel" role="status" aria-busy="true">
        <span className="sr-only">{t("loading")}</span>
        <div className="os-skel-head" aria-hidden>
          <span className="os-sk os-sk-eyebrow" />
          <span className="os-sk os-sk-heading" />
          <span className="os-sk os-sk-sub" />
        </div>
        <div className="os-skel-row" aria-hidden>
          <div className="os-skel-card os-skel-practice">
            <span className="os-sk os-sk-eyebrow" />
            <span className="os-sk os-sk-title" />
            <span className="os-sk os-sk-text" />
            <span className="os-sk os-sk-text os-sk-short" />
            <span className="os-sk os-sk-button" />
          </div>
          <div className="os-skel-card os-skel-recent">
            <span className="os-sk os-sk-eyebrow" />
            {[0, 1, 2].map((i) => (
              <span key={i} className="os-skel-recent-row">
                <span className="os-sk os-sk-dot" />
                <span className="os-sk os-sk-text" />
              </span>
            ))}
          </div>
        </div>
        <div className="os-skel-cards" aria-hidden>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="os-skel-card os-skel-qcard">
              <span className="os-skel-qcard-top">
                <span className="os-sk os-sk-date" />
                <span className="os-sk os-sk-badge" />
              </span>
              <span className="os-sk os-sk-text" />
              <span className="os-sk os-sk-text os-sk-short" />
              <span className="os-sk os-sk-button" />
            </div>
          ))}
        </div>
      </div>
    </StudentAppShell>
  );
}
