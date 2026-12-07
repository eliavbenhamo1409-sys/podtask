"use client";

/**
 * The session is over: the yellow check on Aria, one line, and the way to
 * the results. In practice and learning she may also try the answer she
 * just gave once more (the server opens a new attempt; the first one stays).
 */
import { useTranslations } from "next-intl";
import { euRoutes } from "@/lib/english-unit/client/routes";
import { ArrowIcon, RefreshIcon } from "@/components/podtask/icons";
import { Button, ButtonLink, flipInRtl } from "@/components/english-unit/ui/ui";
import { useStepFocus } from "./room-parts";
import type { BarRender, FinishedStepView, RoomTools } from "./room-tools";
import styles from "./room.module.css";

export function FinishedStep({ tools, step, bar }: { tools: RoomTools; step: FinishedStepView; bar: BarRender }) {
  const t = useTranslations("euSession.finished");
  const { view, busy, lastSubmitted } = tools;
  const titleRef = useStepFocus<HTMLHeadingElement>();
  const canRetry = lastSubmitted !== null && view.help.includes("retry");

  return (
    <>
      <div className={styles.body}>
        <div className={styles.finished}>
          <h2 ref={titleRef} tabIndex={-1} className={styles.stepTitle}>
            {t("title")}
          </h2>
          <p className={styles.lead}>{step.results_ready ? t("ready") : t("pending")}</p>
        </div>
      </div>
      {bar({
        centre: (
          <ButtonLink href={euRoutes.results(view.id)} size="large" icon={<ArrowIcon className={flipInRtl} />}>
            {t("results")}
          </ButtonLink>
        ),
        end: canRetry ? (
          <Button tone="quiet" icon={<RefreshIcon />} onClick={() => void tools.act("retry", "student.help", { response_id: lastSubmitted, action: "retry" })} pending={busy === "retry"}>
            {t("retry")}
          </Button>
        ) : undefined,
      })}
    </>
  );
}
