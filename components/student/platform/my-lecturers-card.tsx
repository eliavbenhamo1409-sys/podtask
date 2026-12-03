import { getLocale, getTranslations } from "next-intl/server";
import { createClient as createServerSb } from "@/lib/supabase/server";
import { MOCK_MODE } from "@/lib/env";
import { callRpc } from "@/lib/platform/rpc";
import s from "@/components/lecturer/platform/workspace.module.css";

interface LecturerLink {
  lecturer_name: string;
  status: "active" | "ended";
  since: string;
  ended_at: string | null;
}

/** "My lecturers" (spec §15): who the student is linked to. Hidden when there are none or the platform is off. */
export async function MyLecturersCard() {
  if (MOCK_MODE) return null;
  const sb = await createServerSb();
  const r = await callRpc<LecturerLink[]>(sb, "student_my_lecturers");
  const links = (r.data ?? []).filter((l) => l.status === "active");
  if (!links.length) return null;
  const t = await getTranslations("platformStudent.lecturers");
  const locale = await getLocale();
  const fmt = new Intl.DateTimeFormat(locale === "he" ? "he-IL" : "en-GB", { day: "2-digit", month: "2-digit", year: "numeric" });
  return (
    <section className={s.card} aria-labelledby="my-lecturers" style={{ marginTop: 20 }}>
      <h2 id="my-lecturers" className={s.cardTitle}>{t("title")}</h2>
      <p className={s.cardHint}>{t("hint")}</p>
      <ul className={s.list} style={{ marginTop: 14 }}>
        {links.map((l, i) => (
          <li key={`${l.lecturer_name}-${i}`} className={s.listItem}>
            <span className={s.listName}>{l.lecturer_name}</span>
            <span className={s.meta}>{t("since", { date: fmt.format(new Date(l.since)) })}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
