import { getTranslations } from "next-intl/server";
import { LecturerShell } from "@/components/lecturer/lecturer-shell";
import { getTheme } from "@/lib/theme/server";

/**
 * Route-level loading state for the lecturer screens: the shell (sidebar and
 * top bar, or the classic top bar) stays put and the content area shows a
 * quiet skeleton, so a click answers at once (DESIGN.md §8).
 *
 * The shell's profile read is the same cached call the lecturer layout has
 * already made. `.skeleton` / `skel-*` are the shared skeleton hooks (classic
 * look in globals.css, forest in themes/forest/auth.css); `lx-skel` is the
 * Ocean hook (themes/ocean/lecturer.css).
 */
export default async function LecturerLoading() {
  const t = await getTranslations();
  const forest = (await getTheme()) === "forest";
  const radius = forest ? 20 : 28;

  return (
    <LecturerShell crumbs={[{ label: t("brand.lecturerArea") }]}>
      <div className={`${forest ? "lxf-page" : "page"} skel-page lx-skel`} role="status" aria-busy="true">
        <span className="sr-only">{t("common.loading")}</span>
        <div className="skeleton skel-line skel-eyebrow" style={{ width: 140, height: 14 }} />
        <div
          className="skeleton skel-line skel-heading"
          style={{ width: "min(560px, 80%)", height: 44, marginTop: 16 }}
        />
        <div className="skeleton skel-line" style={{ width: "min(420px, 60%)", height: 16, marginTop: 14 }} />
        <div className="skeleton skel-block" style={{ height: 116, marginTop: 32, borderRadius: radius }} />
        <div className="skeleton skel-block" style={{ height: 280, marginTop: 20, borderRadius: radius }} />
        <div className="skeleton skel-block" style={{ height: 200, marginTop: 20, borderRadius: radius }} />
      </div>
    </LecturerShell>
  );
}
