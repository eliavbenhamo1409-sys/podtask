"use client";

/**
 * A Part C clip: the official YouTube embed, played from the start of its
 * range to its end, with the room's own buttons under it.
 *
 * The room keeps one player per clip for the whole of Part C (both sets and
 * every new attempt), so moving on never loads the clip again. The iframe is
 * made here, in an effect, and removed with it: React never owns it, because
 * YouTube's API attaches to it and its address needs the page's origin.
 *
 * Exam mode: YouTube's controls and keyboard are off, so nothing on the
 * player offers captions or another language, and the room's buttons play
 * it. Captions are on only where a teacher set them as an accommodation;
 * otherwise they are turned off each time the clip plays, because YouTube
 * remembers a viewer who turned them on elsewhere (`hideCaptions`).
 * Elsewhere YouTube's own controls are there as well (seeking, captions).
 *
 * Sounds never overlap: the clip silences Aria when it starts, Aria's voice
 * and the microphone pause it, and it does not play while a recording is
 * made, even when the video itself is touched. Nothing is put over the
 * player (YouTube's Required Minimum Functionality): what the student needs
 * to know is said under it (docs/english-unit/VIDEO-LIBRARY.md, section 7).
 */
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { useTranslations } from "next-intl";
import { clipEmbedUrl, clipFailureDetail, clipProblem, hideCaptions, loadYouTubeApi, YT_STATE, type ClipProblem, type YtPlayer } from "@/lib/english-unit/client/youtube";
import type { ClipView } from "@/lib/english-unit/types";
import { PauseIcon, PlayIcon, RepeatIcon } from "@/components/podtask/icons";
import { Button, Dialog, En, Notice, SrOnly } from "@/components/english-unit/ui/ui";
import { clockText } from "./room-tools";
import styles from "./room.module.css";

/** The clip is paused this long before the end of its range, so that YouTube never reaches its own end screen. */
const END_EARLY_S = 0.25;
/** "Play" pressed and nothing plays after this long: the device wants a touch on the video itself. */
const STUCK_MS = 2500;
/** The player has this long to say it is ready, or YouTube cannot be reached from here. */
const READY_MS = 15_000;

/** What the page may do to the clip from outside: pause it before the microphone opens or Aria speaks, or play it from a moment. */
export interface ClipHandle {
  pause(): void;
  /** Plays from `at`, in seconds of the provider's video, kept inside the range. */
  seek(at: number): void;
}

/** The clip cannot be played, and what the student may do about it: the room says so in its own words. */
export type ClipTrouble = "retry" | "retryOrSkip" | "skip";

type PlayerState = "loading" | "ready" | "playing" | "paused" | "ended";

interface Problem {
  kind: ClipProblem;
  detail: string;
}

export function ClipPlayer({
  clip,
  exam,
  captions,
  replay,
  locked,
  hush,
  busy,
  skipping,
  handle,
  aside,
  silence,
  onPlaying,
  onEnded,
  onTrouble,
  onFailed,
  onSkip,
}: {
  clip: ClipView;
  /** Exam mode: the room's buttons only. */
  exam: boolean;
  /** Captions from the start (an exam with the accommodation). */
  captions: boolean;
  /** The clip may be watched again (the step's `replay`). */
  replay: boolean;
  /** A recording is being made or saved: the clip stays paused. */
  locked: boolean;
  /** Aria is speaking: the clip pauses. */
  hush: boolean;
  /** Another change is on its way to the server. */
  busy: boolean;
  /** "Go on without the clip" is on its way. */
  skipping: boolean;
  handle: RefObject<ClipHandle | null>;
  /** Shown beside the buttons, under the player: Aria. */
  aside?: ReactNode;
  /** Stops Aria's voice. */
  silence(): void;
  onPlaying(playing: boolean): void;
  /** The clip played to the end of its range. */
  onEnded?(): void;
  /** The clip cannot be played (null: it can, or it is gone from the screen). */
  onTrouble(trouble: ClipTrouble | null): void;
  /** Each failure, with its code (`yt_error_<n>` for YouTube's own answer). */
  onFailed?(detail: string): void;
  /** The student chose to go on without the clip; `detail` is a code. Left out, going on is not offered. */
  onSkip?(detail: string): Promise<unknown>;
}) {
  const t = useTranslations("euSession.clip");
  const shell = useTranslations("euShell");
  const supported = clip.provider === "youtube";
  const host = useRef<HTMLDivElement>(null);
  const player = useRef<YtPlayer | null>(null);
  const ended = useRef(false);
  const stuckTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<PlayerState>("loading");
  // A provider this room cannot play: there is nothing to try again, so going on is offered at once.
  const [problem, setProblem] = useState<Problem | null>(supported ? null : { kind: "failed", detail: `provider_${clip.provider}` });
  const [failures, setFailures] = useState(supported ? 0 : 2);
  const [at, setAt] = useState(0);
  const [duration, setDuration] = useState<number | null>(null);
  const [watched, setWatched] = useState(false);
  const [stuck, setStuck] = useState(false);
  const [skipOpen, setSkipOpen] = useState(false);

  const length = clip.end !== null ? clip.end - clip.start : duration !== null ? Math.max(0, duration - clip.start) : null;
  const mayReplay = replay || !watched;
  // An exam without the accommodation: captions stay off, whatever YouTube remembers of this viewer.
  const captionsOff = exam && !captions;

  // ------------------------------ what YouTube says ------------------------------

  function clearStuck() {
    if (stuckTimer.current) clearTimeout(stuckTimer.current);
    stuckTimer.current = null;
    setStuck(false);
  }

  function armStuck() {
    clearStuck();
    stuckTimer.current = setTimeout(() => setStuck(true), STUCK_MS);
  }

  function ready(created: YtPlayer) {
    player.current = created;
    if (captionsOff) hideCaptions(created);
    setState("ready");
    if (clip.end === null) setDuration(created.getDuration());
  }

  function changed(data: number) {
    const p = player.current;
    if (data === YT_STATE.playing || data === YT_STATE.buffering) {
      // A touch on the video plays it as well: while a recording is made, or once a clip that is watched once has ended, it is paused at once.
      if (locked || (ended.current && !mayReplay)) {
        p?.pauseVideo();
        return;
      }
      // YouTube loads its captions again with each playing: turned off again each time.
      if (captionsOff && p) hideCaptions(p);
      ended.current = false;
      clearStuck();
      silence();
      setState("playing");
      onPlaying(true);
      return;
    }
    if (data === YT_STATE.paused) {
      if (!ended.current) setState("paused");
      onPlaying(false);
      return;
    }
    if (data === YT_STATE.ended) finish();
  }

  function finish() {
    if (ended.current) return;
    ended.current = true;
    setState("ended");
    setWatched(true);
    if (length !== null) setAt(length);
    onPlaying(false);
    onEnded?.();
  }

  function failed(reason: number | string) {
    player.current = null;
    ended.current = false;
    clearStuck();
    const detail = clipFailureDetail(reason);
    setProblem({ kind: clipProblem(reason), detail });
    setFailures((count) => count + 1);
    onPlaying(false);
    onFailed?.(detail);
  }

  function seek(to: number) {
    const p = player.current;
    if (!p || locked) return;
    const latest = clip.end !== null ? Math.max(clip.start, clip.end - 1) : Number.POSITIVE_INFINITY;
    const from = Math.min(Math.max(to, clip.start), latest);
    silence();
    ended.current = false;
    p.seekTo(from, true);
    setAt(from - clip.start);
    p.playVideo();
    armStuck();
  }

  // The latest versions, for YouTube's callbacks and timers that outlive a render.
  const events = useRef({ ready, changed, finish, failed, seek });
  useEffect(() => {
    events.current = { ready, changed, finish, failed, seek };
  });

  // ------------------------------ the player ------------------------------

  const frameTitle = t("frameTitle", { title: clip.title, creator: clip.creator });
  useEffect(() => {
    const box = host.current;
    if (!box || !supported) return;
    let alive = true;
    const frame = document.createElement("iframe");
    frame.src = clipEmbedUrl(clip.provider_ref, { start: clip.start, end: clip.end }, window.location.origin, { controls: !exam, captions: exam && captions });
    frame.title = frameTitle;
    frame.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
    frame.allowFullscreen = true;
    frame.referrerPolicy = "strict-origin-when-cross-origin";
    // Exam mode: YouTube's controls are off and the room's buttons play the clip, so the video is not a stop of its own when moving through the page.
    if (exam) frame.tabIndex = -1;
    box.appendChild(frame);
    const notReady = setTimeout(() => {
      if (alive) events.current.failed("youtube_player_timeout");
    }, READY_MS);
    loadYouTubeApi().then(
      (api) => {
        if (!alive) return;
        const created = new api.Player(frame, {
          events: {
            onReady: () => {
              if (!alive) return;
              clearTimeout(notReady);
              events.current.ready(created);
            },
            onStateChange: (event) => {
              if (alive) events.current.changed(event.data);
            },
            onError: (event) => {
              if (!alive) return;
              clearTimeout(notReady);
              events.current.failed(event.data);
            },
          },
        });
      },
      (error: unknown) => {
        if (!alive) return;
        clearTimeout(notReady);
        events.current.failed(error instanceof Error ? error.message : "youtube_api_unreachable");
      },
    );
    return () => {
      alive = false;
      clearTimeout(notReady);
      player.current = null;
      frame.remove();
    };
  }, [attempt, supported, clip.provider_ref, clip.start, clip.end, exam, captions, frameTitle]);

  // The range: paused just before its end, and back to its start when YouTube's own replay begins before it.
  useEffect(() => {
    if (state !== "playing") return;
    const timer = setInterval(() => {
      const p = player.current;
      if (!p) return;
      const now = p.getCurrentTime();
      if (clip.end !== null && now >= clip.end - END_EARLY_S) {
        p.pauseVideo();
        events.current.finish();
        return;
      }
      if (now < clip.start - 1) {
        p.seekTo(clip.start, true);
        return;
      }
      setAt(Math.max(0, now - clip.start));
    }, 250);
    return () => clearInterval(timer);
  }, [state, clip.start, clip.end]);

  // Aria's voice and the microphone pause the clip.
  useEffect(() => {
    if (locked || hush) player.current?.pauseVideo();
  }, [locked, hush]);

  useEffect(() => {
    handle.current = { pause: () => player.current?.pauseVideo(), seek: (to) => events.current.seek(to) };
    return () => {
      handle.current = null;
    };
  }, [handle]);

  // The room's words follow what the student may do: try again, and after that go on without the clip.
  const told = useRef({ onPlaying, onTrouble });
  useEffect(() => {
    told.current = { onPlaying, onTrouble };
  });
  const trouble: ClipTrouble | null = problem === null ? null : !supported ? "skip" : failures >= 2 ? "retryOrSkip" : "retry";
  useEffect(() => {
    told.current.onTrouble(trouble);
  }, [trouble]);

  // Gone from the screen (Part C is over): the room no longer says anything of a clip.
  useEffect(
    () => () => {
      if (stuckTimer.current) clearTimeout(stuckTimer.current);
      told.current.onPlaying(false);
      told.current.onTrouble(null);
    },
    [],
  );

  // ------------------------------ the student's buttons ------------------------------

  function play() {
    const p = player.current;
    if (!p || locked) return;
    silence();
    if (state === "ended") {
      ended.current = false;
      p.seekTo(clip.start, true);
      setAt(0);
    }
    p.playVideo();
    armStuck();
  }

  function restart() {
    const p = player.current;
    if (!p || locked) return;
    silence();
    ended.current = false;
    p.seekTo(clip.start, true);
    setAt(0);
    p.playVideo();
    armStuck();
  }

  function retry() {
    clearStuck();
    setProblem(null);
    setState("loading");
    setAt(0);
    setAttempt((count) => count + 1);
  }

  async function skip() {
    if (!problem || !onSkip) return;
    await onSkip(problem.detail);
    setSkipOpen(false);
  }

  const playing = state === "playing";
  let note: string | null = null;
  if (problem) note = null;
  else if (state === "loading") note = t("loading");
  else if (locked) note = t("locked");
  else if (state === "ended") note = mayReplay ? t("ended") : t("endedOnce");
  else if (stuck) note = t("stuck");

  const share = length ? Math.min(1, at / length) : 0;

  return (
    <div className={styles.clip}>
      <div ref={host} className={styles.clipBox} data-unavailable={supported ? undefined : "true"} />
      <span className={styles.clipBar} dir="ltr" aria-hidden>
        <span className={styles.clipBarFill} style={{ transform: `scaleX(${share.toFixed(4)})` }} />
      </span>

      <div className={styles.clipRow}>
        {aside}
        {problem ? null : (
          <div className={styles.clipControls}>
            <Button
              tone={playing ? "secondary" : "primary"}
              icon={playing ? <PauseIcon size={18} /> : state === "ended" ? <RepeatIcon size={18} /> : <PlayIcon size={18} />}
              onClick={playing ? () => player.current?.pauseVideo() : play}
              disabled={state === "loading" || (!playing && locked) || (state === "ended" && !mayReplay)}
            >
              {playing ? t("pause") : state === "ended" ? t("again") : state === "paused" ? t("resume") : t("play")}
            </Button>
            {(state === "playing" || state === "paused") && mayReplay ? (
              <Button tone="quiet" icon={<RepeatIcon size={18} />} onClick={restart} disabled={locked}>
                {t("fromStart")}
              </Button>
            ) : null}
            <span className={styles.clipTime}>
              <SrOnly>{t("time")}</SrOnly>
              <span dir="ltr">
                {clockText(at)} / {length !== null ? clockText(length) : "-:--"}
              </span>
            </span>
          </div>
        )}
      </div>

      {problem ? (
        <Notice
          tone="warn"
          live
          title={t("failed.title")}
          className={styles.clipProblem}
          action={
            <span className={styles.clipActions}>
              {supported ? (
                <Button tone="secondary" size="small" onClick={retry} disabled={busy}>
                  {t("failed.retry")}
                </Button>
              ) : null}
              {/* Going on closes this clip's answers for good: offered only after trying again did not help, and never done by itself. */}
              {onSkip && failures >= 2 ? (
                <Button tone="quiet" size="small" onClick={() => setSkipOpen(true)} disabled={busy}>
                  {t("failed.skip")}
                </Button>
              ) : null}
            </span>
          }
        >
          {t(`failed.${problem.kind}`)}
        </Notice>
      ) : null}

      {/* The note and whose clip it is share one line: the credit steps aside while there is something to say, and keeps its place. */}
      <div className={styles.clipLine}>
        <p className={styles.clipCredit} hidden={note !== null}>
          <En>{clip.title}</En>
          <span aria-hidden> · </span>
          <SrOnly>, </SrOnly>
          <En>{clip.creator}</En>
        </p>
        <p className={styles.clipNote} aria-live="polite">
          {note ?? ""}
        </p>
      </div>

      {onSkip ? (
        <Dialog
          open={skipOpen}
          onClose={() => setSkipOpen(false)}
          title={t("skip.title")}
          closeLabel={shell("close")}
          footer={
            <>
              <Button tone="quiet" onClick={() => setSkipOpen(false)}>
                {t("skip.stay")}
              </Button>
              <Button onClick={skip} pending={skipping} disabled={busy && !skipping}>
                {t("skip.confirm")}
              </Button>
            </>
          }
        >
          <p>{t("skip.body")}</p>
        </Dialog>
      ) : null}
    </div>
  );
}
