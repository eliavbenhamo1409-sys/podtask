"use client";

/**
 * A clip's page in the content library: the clip in the student's own player,
 * kept in view, and next to it everything a person checks against it (the
 * analysis, each event with a button that plays it, both sets) with the
 * acts that open the clip to students (VIDEO-LIBRARY.md, sections 5 and 6):
 * recording that it plays here, publishing it with its sets, and approving.
 *
 * The player is the room's (`ClipPlayer`), fed the view a session builds
 * (`clipView`), so what plays here is what a student gets. It previews the
 * practice player and the simulation's (no YouTube controls, captions off
 * unless the accommodation is set).
 *
 * Each part of the clip is edited where it is read (`video-edit.tsx`), on the
 * newest version only; a save that makes a new version moves to its page.
 */
import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Link, useRouter } from "@/lib/i18n/navigation";
import { useEuAction, useEuQuery, type EuPrefetched } from "@/lib/english-unit/client/provider";
import { euRoutes } from "@/lib/english-unit/client/routes";
import type { ContentVideoView, EuQuestionSetRow } from "@/lib/english-unit/types";
import { BackIcon } from "@/components/podtask/icons";
import { ClipPlayer, type ClipHandle } from "@/components/english-unit/room/clip-player";
import { ProblemState } from "@/components/english-unit/shell/states";
import { Button, Card, Choices, En, Eyebrow, Notice, flipInRtl } from "@/components/english-unit/ui/ui";
import { clock, CONTENT_VIEWS, ContentControls, ContentError, StatusPanel, StatusPills, useWhen } from "./content-parts";
import { EditingProvider, NewerVersion, putFlash, useArrival } from "./edit-kit";
import { SetPanel } from "./set-panel";
import { AddSets, ClipAnalysis, ClipDetails, ClipRights } from "./video-edit";
import { ContentVideoSkeleton } from "./skeletons";
import styles from "./content.module.css";

const CHECKLIST_CLIP = ["clip.named", "clip.range", "clip.events", "clip.facts", "clip.words", "clip.outside", "clip.level"] as const;

type Preview = "practice" | "exam" | "captions";

/** Recording that the clip plays here: once it played on this page, or YouTube refused it with its own code. */
function PlaybackCheck({ view, played, failure, fetching }: { view: ContentVideoView; played: boolean; failure: string | null; fetching: boolean }) {
  const t = useTranslations("euContent.video.playback");
  const when = useWhen();
  const record = useEuAction("content.video_playback", { invalidates: CONTENT_VIEWS });
  const { video, clip } = view;
  const checked = video.availability;
  const plays = checked?.embeddable === true;
  const busy = record.pending || fetching;

  async function save(embeddable: boolean, detail: string) {
    // The check speaks for the video the player was pointed at: the server refuses it if the row now points elsewhere.
    await record.run({ video_id: video.id, provider_ref: clip.provider_ref, embeddable, detail });
  }

  let state: string;
  if (!checked) state = t("never");
  else if (checked.embeddable) state = t("plays", { when: when(checked.checked_at) });
  else state = t("fails", { when: when(checked.checked_at), detail: checked.detail });

  return (
    <div className={styles.playback} role="group" aria-label={t("label")}>
      <p className={plays ? styles.good : styles.checkState}>{state}</p>
      {plays ? null : played ? (
        <Button onClick={() => save(true, "played")} pending={record.pending} disabled={busy}>
          {t("record")}
        </Button>
      ) : (
        <p className={styles.hint}>{t("howTo")}</p>
      )}
      {/* Only YouTube's own answer says that the clip does not play here; a network that cannot reach YouTube says nothing about the clip. */}
      {failure && !(checked && !checked.embeddable && checked.detail === failure) ? (
        <Button tone="secondary" onClick={() => save(false, failure)} pending={record.pending} disabled={busy}>
          {t("recordFailure")}
        </Button>
      ) : null}
      <ContentError error={record.error} />
    </div>
  );
}

function VideoPage({ view, fetching, refresh }: { view: ContentVideoView; fetching: boolean; refresh(): Promise<void> }) {
  const t = useTranslations("euContent.video");
  const back = useTranslations("euContent");
  const status = useTranslations("euContent.status");
  const arrived = useTranslations("euContent.edit.arrived");
  const router = useRouter();
  const handle = useRef<ClipHandle | null>(null);
  const [preview, setPreview] = useState<Preview>("practice");
  const [played, setPlayed] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  // A save that made this version, or this clip, left a message: it is shown, and focus goes to it.
  const arrival = useArrival(view.video.id);
  const message = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (arrival) message.current?.focus();
  }, [arrival]);

  const { video, clip, sets, offered, versions } = view;
  // Only the newest version is edited: an older one would be refused while a draft exists.
  const editable = (versions[0]?.id ?? video.id) === video.id;
  const sections = {
    view,
    editable,
    fetching,
    refresh,
    onNewVersion: (id: string) => {
      putFlash(id, arrived("clip", { n: (versions[0]?.content_version ?? video.content_version) + 1 }));
      router.push(euRoutes.contentVideo(id));
    },
  };
  const offeredSets = offered.map((id) => sets.find((set) => set.id === id)).filter((set): set is EuQuestionSetRow => set !== undefined);
  const others = sets.filter((set) => !offered.includes(set.id));
  const range = `${clock(clip.start)}–${clip.end !== null ? clock(clip.end) : t("toTheEnd")}`;

  function seek(at: number) {
    handle.current?.seek(at);
  }

  return (
    <div className={styles.page}>
      <div className={styles.head}>
        <Link href={euRoutes.content()} className={styles.back}>
          <BackIcon className={flipInRtl} aria-hidden />
          {back("back")}
        </Link>
        <Eyebrow>
          <En>Part C</En> · <En className={styles.code}>{video.key}</En> · {t("version", { n: video.content_version })}
        </Eyebrow>
        <h1 className={styles.title}>
          <En>{video.title}</En>
        </h1>
        <p className={styles.meta}>
          <En>{video.creator}</En>
          {" · "}
          <span dir="ltr">{range}</span>
          {video.cefr_level ? (
            <>
              {" · "}
              <En>{`CEFR ${video.cefr_level}`}</En>
            </>
          ) : null}
        </p>
        <StatusPills review={video.review_status} publication={video.publication_status} bank={video.bank} levels={video.levels} />
      </div>
      {arrival ? (
        <div ref={message} tabIndex={-1} className={styles.arrival}>
          <Notice>{arrival}</Notice>
        </div>
      ) : null}
      <NewerVersion kind="video" row={video} versions={versions} />

      <div className={styles.clipLayout}>
        <div className={styles.stage}>
          <ClipPlayer
            key={preview}
            clip={clip}
            exam={preview !== "practice"}
            captions={preview === "captions"}
            replay
            locked={false}
            hush={false}
            busy={fetching}
            skipping={false}
            handle={handle}
            silence={() => {}}
            onPlaying={(playing) => {
              if (playing) setPlayed(true);
            }}
            onTrouble={() => {}}
            onFailed={(detail) => setFailure(detail.startsWith("yt_error_") ? detail : null)}
          />
          <Choices<Preview>
            legend={t("preview.legend")}
            value={preview}
            onChange={setPreview}
            options={[
              { value: "practice", label: t("preview.practice") },
              { value: "exam", label: t("preview.exam") },
              { value: "captions", label: t("preview.captions") },
            ]}
          />
          <PlaybackCheck view={view} played={played} failure={failure} fetching={fetching} />
        </div>

        <div className={styles.details}>
          <Card as="section" className={styles.panel} aria-labelledby="eu-clip-status">
            <h2 className={styles.panelTitle} id="eu-clip-status">
              {t("status")}
            </h2>
            <StatusPanel status={view.status} reviews={view.reviews} />
            <ContentControls kind="video" row={video} fetching={fetching} refresh={refresh} checklist={CHECKLIST_CLIP} publishNote={t("publishNote")} />
          </Card>

          <Card className={styles.panel}>
            <ClipDetails {...sections} />
          </Card>
          <Card className={styles.panel}>
            <ClipAnalysis {...sections} seek={seek} />
          </Card>
          <Card className={styles.panel}>
            <ClipRights {...sections} />
          </Card>

          <section className={styles.group} aria-labelledby="eu-clip-sets">
            <h2 className={styles.groupTitle} id="eu-clip-sets">
              {t("sets")}
            </h2>
            {offeredSets.length === 0 ? <Notice tone="warn">{t("noSets")}</Notice> : null}
            <AddSets view={view} editable={editable} />
            {offeredSets.map((set) => (
              <SetPanel key={set.id} setId={set.id} onSeek={seek} />
            ))}
            {others.length > 0 ? (
              <details className={styles.more}>
                <summary>{t("otherVersions", { count: others.length })}</summary>
                <ul className={styles.rows}>
                  {others.map((set) => (
                    <li key={set.id} className={styles.row}>
                      <Link href={euRoutes.contentSet(set.id)} className={styles.rowLink}>
                        <En className={styles.code}>{set.key}</En>
                        <span className={styles.muted}> · {t("version", { n: set.content_version })}</span>
                      </Link>
                      <span className={styles.muted}>
                        {status(`review.${set.review_status}`)} · {status(`publication.${set.publication_status}`)}
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
          </section>
        </div>
      </div>
    </div>
  );
}

export function ContentVideoScreen({ id, initial }: { id: string; initial: Promise<EuPrefetched<"content.video_view">> }) {
  const query = useEuQuery("content.video_view", { video_id: id }, { initial });
  if (query.loading) return <ContentVideoSkeleton />;
  if (!query.data) return query.error ? <ProblemState error={query.error} onRetry={() => void query.refresh()} retrying={query.fetching} /> : null;
  return (
    <EditingProvider>
      <VideoPage view={query.data} fetching={query.fetching} refresh={query.refresh} />
    </EditingProvider>
  );
}
