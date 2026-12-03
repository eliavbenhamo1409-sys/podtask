import { getTranslations } from "next-intl/server";
import type { MyAccess } from "@/lib/lecturer/platform-types";
import s from "./workspace.module.css";

/**
 * Status line for lecturer accounts that cannot act on students yet
 * (spec §11: a clear status until the Super Admin approves).
 */
export async function ApprovalBanner({ access }: { access: MyAccess }) {
  if (access.role !== "lecturer" || access.lecturerApproval === "approved") return null;
  const t = await getTranslations("platformLecturer.approval");
  const rejected = access.lecturerApproval === "rejected";
  return (
    <div className={`${s.banner} ${rejected ? s.bannerWarn : ""}`} role="status">
      <div>
        <div className={s.bannerTitle}>{rejected ? t("rejectedTitle") : t("pendingTitle")}</div>
        <div>{rejected ? t("rejectedBody") : t("pendingBody")}</div>
        {rejected && access.decisionNote ? <div style={{ marginTop: 6 }}>{t("note", { note: access.decisionNote })}</div> : null}
      </div>
    </div>
  );
}
