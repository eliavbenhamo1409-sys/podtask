import { getLocale, getTranslations } from "next-intl/server";
import { Link } from "@/lib/i18n/navigation";
import { PRESETS } from "@/lib/pedagogy";
import { PlusIcon, UsersIcon, ListIcon } from "@/components/podtask/icons";
import { CheckBadge } from "@/components/podtask/check-badge";
import { canPublish, listWorkspaceAssignments } from "@/lib/lecturer/platform-server";
import type { MyAccess } from "@/lib/lecturer/platform-types";
import { ApprovalBanner } from "./approval-banner";
import s from "./workspace.module.css";

/**
 * Top of the lecturer overview (spec §14): the one primary action ("new
 * assignment"), quick links to students and rubrics, and the lecturer's
 * rubric-based assignments with what needs attention.
 */
export async function WorkspaceHome({ access }: { access: MyAccess }) {
  const t = await getTranslations("platformLecturer.home");
  const locale = (await getLocale()) === "en" ? "en" : "he";
  const assignments = await listWorkspaceAssignments();
  const approved = canPublish(access);
  return (
    <div className={s.stack} style={{ marginBottom: 28 }}>
      <ApprovalBanner access={access} />
      <section className={s.card} aria-labelledby="ws-home">
        <div className={s.head}>
          <div>
            <h2 id="ws-home" className={s.cardTitle}>{t("title")}</h2>
            <p className={s.cardHint}>{approved ? t("hint") : t("hintPending")}</p>
          </div>
          <div className={s.row}>
            <Link href="/lecturer/students" className="btn btn-ghost">
              <UsersIcon size={18} aria-hidden /> {t("students")}
            </Link>
            <Link href="/lecturer/rubrics" className="btn btn-ghost">
              <ListIcon size={18} aria-hidden /> {t("rubrics")}
            </Link>
            <Link href="/lecturer/assignments/new" className="btn btn-primary">
              <PlusIcon size={18} aria-hidden /> {t("newAssignment")}
            </Link>
          </div>
        </div>
        {assignments.length === 0 ? (
          <div className={s.empty} style={{ marginTop: 18 }}>{t("empty")}</div>
        ) : (
          <table className={s.table} style={{ marginTop: 18 }}>
            <thead>
              <tr>
                <th>{t("colTitle")}</th>
                <th>{t("colFocus")}</th>
                <th>{t("colStatus")}</th>
                <th>{t("colProgress")}</th>
                <th>{t("colReview")}</th>
              </tr>
            </thead>
            <tbody>
              {assignments.map((a) => (
                <tr key={a.id}>
                  <td>
                    <Link href={a.status === "draft" ? `/lecturer/assignments/${a.id}/edit` : `/lecturer/assignments/${a.id}`} className={s.listName}>
                      {a.title}
                    </Link>
                    {a.rubricVersion ? <div className={s.meta}>{t("rubricVersion", { v: a.rubricVersion })}</div> : null}
                  </td>
                  <td>{a.presetKey ? PRESETS.find((p) => p.key === a.presetKey)?.label[locale] : t("custom")}</td>
                  <td>{t(`status_${a.status}`)}</td>
                  <td className={s.meta}>
                    {t("progress", { recipients: a.audience === "all_linked" ? t("allLinked") : String(a.recipients), submitted: a.submissions, completed: a.completed })}
                  </td>
                  <td>
                    {a.awaitingReview > 0 ? (
                      <span className={s.badge}>{t("awaiting", { n: a.awaitingReview })}</span>
                    ) : a.completed > 0 ? (
                      <CheckBadge size={20} title={t("allReviewed")} />
                    ) : (
                      <span className={s.meta}>—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
