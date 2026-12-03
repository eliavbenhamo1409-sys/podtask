import { getTranslations } from "next-intl/server";
import { getAssessmentReview, getMyAccess, canPublish } from "@/lib/lecturer/platform-server";
import { AssessmentReview, type PedagogyBlock } from "./assessment-review";
import s from "./workspace.module.css";

/**
 * The evidence-based assessment of one interview, shown on the lecturer's
 * report page when the interview was graded against an assignment rubric
 * (reports.rubric_result.pedagogy). Legacy reports render nothing here.
 */
export async function PedagogyReviewSection({ interviewId }: { interviewId: string }) {
  const [data, access] = await Promise.all([getAssessmentReview(interviewId), getMyAccess()]);
  if (!data.block) return null;
  const t = await getTranslations("platformLecturer.review");
  return (
    <section className={s.card} aria-labelledby="pedagogy-review" style={{ marginBottom: 20 }}>
      <h2 id="pedagogy-review" className={s.cardTitle}>
        {t("sectionTitle")}
      </h2>
      <p className={s.cardHint}>{t("sectionHint")}</p>
      <div style={{ marginTop: 16 }}>
        <AssessmentReview
          interviewId={interviewId}
          block={data.block as unknown as PedagogyBlock}
          review={data.review}
          history={data.history}
          canReview={canPublish(access)}
        />
      </div>
    </section>
  );
}
