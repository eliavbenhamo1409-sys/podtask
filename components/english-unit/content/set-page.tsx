"use client";

/**
 * A question set's own page: the set, its review and publication. A Part C
 * set is reviewed with its clip playing, so its page leads to the clip's.
 * A save that makes a new version of the set moves to that version's page.
 */
import { useTranslations } from "next-intl";
import { Link, useRouter } from "@/lib/i18n/navigation";
import { useEuQuery, type EuPrefetched } from "@/lib/english-unit/client/provider";
import { euRoutes } from "@/lib/english-unit/client/routes";
import { BackIcon } from "@/components/podtask/icons";
import { ProblemState } from "@/components/english-unit/shell/states";
import { ButtonLink, En, Eyebrow, Notice, flipInRtl } from "@/components/english-unit/ui/ui";
import { EditingProvider } from "./edit-kit";
import { SetPanel } from "./set-panel";
import { ContentSetSkeleton } from "./skeletons";
import styles from "./content.module.css";

export function ContentSetScreen({ id, initial }: { id: string; initial: Promise<EuPrefetched<"content.set_view">> }) {
  const t = useTranslations("euContent.set");
  const back = useTranslations("euContent");
  const router = useRouter();
  const query = useEuQuery("content.set_view", { set_id: id }, { initial });
  if (query.loading) return <ContentSetSkeleton />;
  if (!query.data) return query.error ? <ProblemState error={query.error} onRetry={() => void query.refresh()} retrying={query.fetching} /> : null;
  const { set, video } = query.data;
  return (
    <div className={styles.page}>
      <div className={styles.head}>
        <Link href={euRoutes.content()} className={styles.back}>
          <BackIcon className={flipInRtl} aria-hidden />
          {back("back")}
        </Link>
        <Eyebrow>
          <En>{`Part ${set.part}`}</En> · {t("version", { n: set.content_version })}
        </Eyebrow>
        <h1 className={styles.title}>
          <En className={styles.code}>{set.key}</En>
        </h1>
      </div>
      {set.part === "C" ? (
        video ? (
          <Notice
            action={
              <ButtonLink size="small" href={euRoutes.contentVideo(video.id)}>
                {t("toClip")}
              </ButtonLink>
            }
          >
            {t("ofClip")} <En>{video.title}</En>
          </Notice>
        ) : (
          <Notice tone="warn">{t("clipMissing")}</Notice>
        )
      ) : null}
      <EditingProvider>
        <SetPanel setId={set.id} level={2} onNewVersion={(next) => router.push(euRoutes.contentSet(next))} />
      </EditingProvider>
    </div>
  );
}
