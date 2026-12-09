"use client";

/**
 * The conversation room. The dashboard is gone: at the top the practice's
 * name, its part and its mode; in the centre Aria; under her the step; at
 * the bottom the controls. In Part C the clip takes the centre and Aria sits
 * under it; the player stays the same through both sets, so moving on never
 * loads the clip again.
 *
 * The server decides everything about the session (`SessionView`): which
 * step comes next, what may be asked, how much time is left. The room shows
 * that step, runs one change at a time, and turns every refusal into one
 * calm sentence. Aria's state follows only what really happens: speaking
 * while sound comes out, listening while the microphone records,
 * processing while something is saved, reconnecting while the network is
 * gone, the yellow check when the session is over.
 *
 * Where the server offers it (learning and practice, with AI consent),
 * Aria talks with the student live (`useLiveVoice`) and leads the session
 * herself: she offers the sets, asks the questions and talks about them,
 * and the screen does not read them aloud. With no live voice in the room,
 * and whenever the student asks to hear a set again, the step's fixed lines
 * are read in a natural voice, word for word (`student.read_aloud`). Sounds
 * never overlap: while the screen reads, a clip plays or an answer is
 * recorded, Aria's live voice is silent (and, except while a learning
 * answer is recorded, does not hear either). An exam has no live voice and
 * no model: its lines are read by the device's own voice, or, when every
 * one of them was recorded in advance, played from those recordings
 * (`reading-plan.ts`).
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "@/lib/i18n/navigation";
import { euErrorCode, isTransient } from "@/lib/english-unit/client/errors";
import { useEu, useEuQuery, type EuPrefetched } from "@/lib/english-unit/client/provider";
import { clipEndedNote, clipStartedNote, readingStartedNote } from "@/lib/english-unit/client/live-voice-core";
import { readingPlan } from "@/lib/english-unit/client/reading-plan";
import type { LineSource } from "@/lib/english-unit/client/reading-voice";
import { euRoutes } from "@/lib/english-unit/client/routes";
import type { EuActionName, EuInput, EuOutput, SessionView } from "@/lib/english-unit/types";
import { ClockIcon } from "@/components/podtask/icons";
import { ariaStateOf, type AriaState } from "@/components/english-unit/aria/aria-state";
import { NoticeDialog } from "@/components/english-unit/legal/notice-dialog";
import { ProblemState } from "@/components/english-unit/shell/states";
import { Button, Dialog, Notice, SrOnly } from "@/components/english-unit/ui/ui";
import { AnswerStep } from "./answer-step";
import { ChooseStep } from "./choose-step";
import { ClipPlayer, type ClipHandle, type ClipTrouble } from "./clip-player";
import { FinishedStep } from "./finished-step";
import { LiveAriaStage, LivePanel } from "./live-panel";
import { ReadyStep } from "./ready-step";
import { RoomSkeleton } from "./room-skeleton";
import { clockText, isSessionView, stepKey, type Activity, type BarRender, type Busy, type RoomProblem, type RoomTools, type VoiceState } from "./room-tools";
import { useMic, useOnline, useVoice } from "./use-devices";
import { useLiveVoice, type LiveRoom } from "./use-live-voice";
import styles from "./room.module.css";

/** Views that show a session from outside the room: changed whenever the session moves on. */
const SESSION_VIEWS: EuActionName[] = ["student.home", "student.practice_view", "student.simulation_view", "student.progress_view", "student.results_view"];

/** Answers of the server that mean "what is on screen is out of date": the room reloads the session and says so. */
const STALE = new Set([
  "answer_not_open",
  "session_changed",
  "already_chosen",
  "nothing_to_choose",
  "nothing_to_swap",
  "not_latest_attempt",
  "answer_not_submitted",
  "time_not_expired",
  "session_not_begun",
  "answer_has_recording",
  "set_not_offered",
]);

/** Answers that have their own sentence. */
const KNOWN = new Set([
  "time_expired",
  "session_ended",
  "too_many_files",
  "too_many_attempts",
  "content_withdrawn",
  "nothing_recorded",
  "recording_empty",
  "recording_too_large",
]);

/** Messages that are information, not a failure. */
const CALM = new Set(["take_dropped"]);
const WARN = new Set(["mic_lost", "offline_kept", "too_short", "time_expired", "session_ended", "changed"]);

export function RoomScreen({ sessionId, initial }: { sessionId: string; initial?: Promise<EuPrefetched<"student.session_view">> }) {
  const query = useEuQuery("student.session_view", { session_id: sessionId }, { initial });
  if (query.error) {
    return (
      <div className={styles.room}>
        <ProblemState error={query.error} onRetry={query.refresh} retrying={query.fetching} />
      </div>
    );
  }
  if (!query.data) return <RoomSkeleton />;
  return <Room view={query.data} onView={query.set} refresh={query.refresh} />;
}

/** The exam clock, counted down on this device from the server's figure; it starts again from the server's figure with every new view. */
function useCountdown(clock: SessionView["clock"]): number | null {
  const remaining = clock.remaining_seconds;
  const base = clock.now;
  const [left, setLeft] = useState<{ base: string; value: number } | null>(null);
  useEffect(() => {
    if (remaining === null) return;
    const started = performance.now();
    const timer = setInterval(() => {
      setLeft({ base, value: Math.max(0, Math.ceil(remaining - (performance.now() - started) / 1000)) });
    }, 500);
    return () => clearInterval(timer);
  }, [remaining, base]);
  if (remaining === null) return null;
  return left !== null && left.base === base ? left.value : Math.max(0, Math.ceil(remaining));
}

function Room({ view, onView, refresh }: { view: SessionView; onView(view: SessionView): void; refresh(): Promise<void> }) {
  const t = useTranslations("euSession");
  const shell = useTranslations("euShell");
  const router = useRouter();
  const { call, cache } = useEu();
  const mic = useMic();
  const voice = useVoice();
  const online = useOnline();
  const remaining = useCountdown(view.clock);
  const live = useLiveVoice({ view, mic, online, call });
  const { room } = live;

  const [busy, setBusy] = useState<Busy | null>(null);
  const busyRef = useRef<Busy | null>(null);
  const [problem, setProblem] = useState<RoomProblem | null>(null);
  const [activity, setActivity] = useState<Activity>("idle");
  const [voiceState, setVoiceState] = useState<VoiceState>("unknown");
  const [lastSubmitted, setLastSubmitted] = useState<string | null>(null);
  const [finishOpen, setFinishOpen] = useState(false);
  const [mustSkip, setMustSkip] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [noticeOpen, setNoticeOpen] = useState(false);
  const [clipPlaying, setClipPlaying] = useState(false);
  const [clipTrouble, setClipTrouble] = useState<ClipTrouble | null>(null);
  // The clip that was watched to its end on this visit, by its id: one clip serves both sets of Part C.
  const [watchedClip, setWatchedClip] = useState<string | null>(null);
  const afterNotice = useRef<(() => void) | null>(null);
  const clipHandle = useRef<ClipHandle | null>(null);
  const { speaker } = voice;
  const sessionId = view.id;

  const apply = useCallback(
    (next: SessionView) => {
      onView(next);
      cache.invalidate(SESSION_VIEWS);
    },
    [onView, cache],
  );

  const fail = useCallback(
    (error: unknown, retry?: () => void) => {
      const code = euErrorCode(error);
      if (code === "notice_not_read") {
        setNoticeOpen(true);
        return;
      }
      if (code === "answers_remaining") {
        // The exam still has time: finishing now skips what is left, and she is asked once more.
        setMustSkip(true);
        return;
      }
      if (code === "not_signed_in") {
        setProblem({ key: "signed_out" });
        return;
      }
      if (code !== null && STALE.has(code)) {
        setProblem({ key: "changed" });
        void refresh();
        return;
      }
      if (code !== null && KNOWN.has(code)) {
        setProblem({ key: code });
        if (code === "time_expired" || code === "session_ended") void refresh();
        return;
      }
      if (isTransient(error) || code === "network") {
        setProblem({ key: "network", retry });
        return;
      }
      setProblem({ key: "generic", retry });
    },
    [refresh],
  );

  const act = useCallback(
    async <N extends EuActionName>(key: Busy, action: N, input: EuInput<N>, told?: (output: EuOutput<N>) => void): Promise<EuOutput<N> | null> => {
      if (busyRef.current !== null) return null;
      busyRef.current = key;
      setBusy(key);
      setProblem(null);
      try {
        const output = await call(action, input);
        // Before the view: the step it brings is presented on arrival, and the session it ends says goodbye.
        told?.(output);
        if (isSessionView(output) && output.id === sessionId) apply(output);
        return output;
      } catch (error) {
        fail(error);
        return null;
      } finally {
        busyRef.current = null;
        setBusy(null);
      }
    },
    [call, apply, fail, sessionId],
  );

  // Silence after a press is not the browser waiting for one: the device cannot read aloud (or its speech engine is stuck).
  const silentAfterPress = useRef(0);
  const reading = useRef(0);
  const say = useCallback(
    async (lines: readonly string[]) => {
      const pressed = typeof navigator !== "undefined" && navigator.userActivation?.isActive === true;
      // Aria never speaks over the clip, and her live voice is silent (and does not hear) while the screen reads.
      clipHandle.current?.pause();
      const run = ++reading.current;
      room.hush("reading", true);
      // Told as it starts, like the clip: she does not hear the reading, and spoke into it when the student's silence looked like one (a run against the provider, 2026-12-09).
      room.note(readingStartedNote());
      const outcome = await speaker.speak(lines);
      if (run === reading.current) room.hush("reading", false);
      if (outcome === "done") {
        silentAfterPress.current = 0;
        setVoiceState("ok");
      } else if (outcome === "blocked") {
        silentAfterPress.current += 1;
        setVoiceState(pressed || silentAfterPress.current >= 2 ? "unavailable" : "blocked");
      } else if (outcome === "unavailable") {
        setVoiceState("unavailable");
      }
      return outcome;
    },
    [speaker, room],
  );

  // The step's own lines in a natural voice, where the session has one (`readingPlan`): each clip is the server's copy of the line, checked against the screen's before it plays.
  const step = view.step;
  const plan = readingPlan(view);
  const lineText = plan ? plan.lines.join("\n") : "";
  const clipWaitMs = plan ? plan.timeoutMs : 0;
  const source = useMemo<LineSource | null>(
    () =>
      lineText !== ""
        ? {
            lines: lineText.split("\n"),
            timeoutMs: clipWaitMs,
            fetch: async (index) => (await call("student.read_aloud", { session_id: sessionId, index })).clip,
          }
        : null,
    [lineText, clipWaitMs, call, sessionId],
  );
  // Before the step's own effects run (it is presented on arrival).
  useLayoutEffect(() => {
    speaker.setSource(source);
  }, [speaker, source]);

  const setFiles = useCallback(
    (files: number) => {
      const current = cache.read("student.session_view", { session_id: sessionId });
      if (current && current.step.kind === "answer") onView({ ...current, step: { ...current.step, files } });
    },
    [cache, onView, sessionId],
  );

  const openNotice = useCallback((then?: () => void) => {
    afterNotice.current = then ?? null;
    setNoticeOpen(true);
  }, []);

  const report = useCallback((next: RoomProblem | null) => setProblem(next), []);
  const openFinish = useCallback(() => setFinishOpen(true), []);
  const pauseClip = useCallback(() => clipHandle.current?.pause(), []);
  const silence = useCallback(() => speaker.stop(), [speaker]);

  // A timed session whose time ran out while no answer was open (choosing a set): what is left is closed by the clock.
  useEffect(() => {
    if (remaining !== 0 || view.status !== "active" || step.kind === "answer" || step.kind === "finished") return;
    const timer = setTimeout(() => {
      void call("student.session_finish", { session_id: sessionId })
        .catch(() => {})
        .then(() => refresh());
    }, 0);
    return () => clearTimeout(timer);
  }, [remaining, view.status, step.kind, call, sessionId, refresh]);

  async function finish() {
    speaker.stop();
    const input: EuInput<"student.session_finish"> = { session_id: sessionId };
    if (mustSkip) input.skip_rest = true;
    const done = await act("finish", "student.session_finish", input);
    if (!done) return;
    setLeaving(true);
    cache.invalidate([...SESSION_VIEWS, "student.session_view"]);
    // The server says whether the ended session holds an answer: then its results, otherwise the unit's home.
    router.replace(done.results ? euRoutes.results(sessionId) : euRoutes.home());
  }

  const tools: RoomTools = {
    view,
    busy,
    online,
    mic,
    voice,
    voiceState,
    live,
    remaining,
    act,
    call,
    fail,
    report,
    setFiles,
    say,
    pauseClip,
    clipWatched: step.kind === "answer" && step.clip !== null && step.clip.video_id === watchedClip,
    setActivity,
    openFinish,
    openNotice,
    lastSubmitted,
    submitted: setLastSubmitted,
  };

  const finished = step.kind === "finished";
  const clip = step.kind === "answer" ? step.clip : null;
  // The clip plays only on a Part C answer: a step without it says nothing of one.
  const watching = clip !== null && clipPlaying;
  const aria = ariaStateOf({ finished, online, speaking: voice.speaking, activity, busy: busy !== null, live: live.snapshot });
  // Her live speaking, listening and work are shown, never announced: a screen reader would talk over her.
  const liveStatus = finished || !online || voice.speaking || activity !== "idle" ? null : live.snapshot.speaking ? t("status.live.speaking") : live.snapshot.listening ? t("status.live.listening") : live.snapshot.working ? t("status.live.working") : null;

  // Aria's live voice is silent while the clip plays, and while an answer is recorded; she hears a learning answer (to talk about it), never a practice one.
  useEffect(() => {
    // Told as it starts: without it she takes the student's silence for a silence, and asks her question into the clip (a run against the provider, 2026-12-09).
    if (watching) room.note(clipStartedNote());
    room.hush("clip", watching);
  }, [room, watching]);
  const recordingNow = activity === "listening";
  const hearsAnswers = view.mode === "learning";
  useEffect(() => {
    room.hush("recording", recordingNow, { input: !hearsAnswers });
  }, [room, recordingNow, hearsAnswers]);
  const clipId = clip ? clip.video_id : null;
  const clipEnded = useCallback(() => {
    setWatchedClip(clipId);
    room.note(clipEndedNote());
  }, [room, clipId]);
  // The notice changed since she agreed: once she has read it, the voice is asked for again.
  const liveNotice = useCallback(() => openNotice(() => void refresh().then(() => room.retry())), [openNotice, refresh, room]);
  // While Aria leads: in learning she talks the questions over with the student; in practice she asks them, and the line does not promise more.
  const talksOver = view.mode === "learning";
  const status = finished
    ? t("status.completed")
    : !online
      ? t("status.offline")
      : voice.speaking
        ? t("status.speaking")
        : activity === "listening"
          ? t("status.listening")
          : activity === "processing"
            ? t("status.saving")
            : busy !== null
              ? t("status.working")
              : watching
                ? t("status.watching")
                : clip && clipTrouble
                  ? t(`status.clipTrouble.${clipTrouble}`)
                  : clip
                    ? t(!live.leading ? "status.idle.clip" : talksOver ? "status.idle.clipLive" : "status.idle.clipLivePractice")
                    : t(!live.leading || step.kind === "ready" ? `status.idle.${step.kind}` : step.kind === "answer" && !talksOver ? "status.idle.answerLivePractice" : `status.idle.${step.kind}Live`);

  const problemTone = problem ? (CALM.has(problem.key) ? "info" : WARN.has(problem.key) ? "warn" : "error") : "info";

  const renderBar: BarRender = ({ centre, end, hint, locked }) => (
    <div className={styles.bar}>
      {problem ? (
        <Notice
          tone={problemTone}
          live
          action={
            problem.retry ? (
              <Button
                tone="secondary"
                size="small"
                onClick={() => {
                  const retry = problem.retry;
                  setProblem(null);
                  retry?.();
                }}
              >
                {t("problem.retry")}
              </Button>
            ) : (
              <Button tone="quiet" size="small" onClick={() => setProblem(null)}>
                {t("problem.dismiss")}
              </Button>
            )
          }
        >
          {t(`problem.${problem.key}`)}
        </Notice>
      ) : null}
      <div className={styles.barRow}>
        <div className={styles.barStart}>
          {finished ? null : (
            <Button tone="quiet" onClick={openFinish} disabled={locked || leaving}>
              {t("finish.open")}
            </Button>
          )}
        </div>
        <div className={styles.barCentre}>{centre}</div>
        <div className={styles.barEnd}>{end}</div>
      </div>
      <p className={styles.barHint}>{hint ?? "\u00A0"}</p>
    </div>
  );

  let body: ReactNode;
  const key = stepKey(step);
  switch (step.kind) {
    case "ready":
      body = <ReadyStep key={key} tools={tools} step={step} bar={renderBar} />;
      break;
    case "choose":
      body = <ChooseStep key={key} tools={tools} step={step} bar={renderBar} />;
      break;
    case "answer":
      body = <AnswerStep key={key} tools={tools} step={step} bar={renderBar} />;
      break;
    case "finished":
      body = <FinishedStep key={key} tools={tools} step={step} bar={renderBar} />;
      break;
  }

  const compact = clip !== null;
  const livePanel = <LivePanel live={live} mic={mic} noticeNeeded={view.voice.reason === "notice_not_read" && view.mode !== "exam" && !finished} onNotice={liveNotice} compact={compact} finished={finished} />;
  const presence = compact ? (
    <>
      <AriaPresence aria={aria} status={status} liveStatus={liveStatus} live={live} compact />
      {livePanel}
    </>
  ) : (
    <AriaPresence aria={aria} status={status} liveStatus={liveStatus} live={live} compact={false} panel={livePanel} />
  );

  return (
    <div className={styles.room} data-layout={clip ? "clip" : undefined}>
      <Stage view={view} remaining={remaining} presence={clip ? null : presence} />
      {clip ? (
        <section className={styles.clipArea} aria-label={t("clip.label")}>
          <ClipPlayer
            key={clip.video_id}
            clip={clip}
            exam={view.mode === "exam"}
            captions={view.clip_captions}
            replay={step.kind === "answer" && step.replay}
            locked={activity !== "idle"}
            hush={voice.speaking}
            busy={busy !== null}
            skipping={busy === "clip"}
            handle={clipHandle}
            aside={presence}
            silence={silence}
            onPlaying={setClipPlaying}
            onEnded={clipEnded}
            onTrouble={setClipTrouble}
            onSkip={(detail) => act("clip", "student.clip_failed", { session_id: sessionId, detail })}
          />
        </section>
      ) : null}
      {body}

      <Dialog
        open={finishOpen}
        onClose={() => {
          setFinishOpen(false);
          setMustSkip(false);
        }}
        title={t("finish.title")}
        closeLabel={shell("close")}
        footer={
          <>
            <Button tone="quiet" onClick={() => setFinishOpen(false)}>
              {t("finish.stay")}
            </Button>
            <Button onClick={finish} pending={busy === "finish" || leaving}>
              {mustSkip ? t("finish.skip") : t("finish.confirm")}
            </Button>
          </>
        }
      >
        <p>{view.mode === "exam" ? (mustSkip ? t("finish.examSkip") : t("finish.exam")) : view.status === "created" ? t("finish.notBegun") : t("finish.body")}</p>
      </Dialog>

      <NoticeDialog
        open={noticeOpen}
        onClose={() => setNoticeOpen(false)}
        onAcknowledged={() => {
          setNoticeOpen(false);
          const then = afterNotice.current;
          afterNotice.current = null;
          then?.();
        }}
      />
    </div>
  );
}

/**
 * Aria and what is happening, in words. Under the clip in Part C, smaller
 * and beside her words. What her live voice is doing is shown in place of
 * the words, but never announced: the announced words stay as they were.
 */
function AriaPresence({ aria, status, liveStatus, live, compact, panel }: { aria: AriaState; status: string; liveStatus: string | null; live: LiveRoom; compact: boolean; panel?: ReactNode }) {
  return (
    <div className={styles.presence} data-compact={compact ? "true" : undefined}>
      <LiveAriaStage live={live} state={aria} size={compact ? "var(--room-aria-small)" : "var(--room-aria)"} />
      <p className={styles.status}>
        <span role="status" className={liveStatus ? styles.visuallyHidden : undefined}>
          {status}
        </span>
        {liveStatus ? <span aria-hidden>{liveStatus}</span> : null}
      </p>
      {panel}
    </div>
  );
}

/** Aria's panel: the practice's name, its part and its mode; Aria (unless she sits under the clip); and where the session is. */
function Stage({ view, remaining, presence }: { view: SessionView; remaining: number | null; presence: ReactNode }) {
  const t = useTranslations("euSession");
  const title = view.kind === "part" && view.part ? t("kind.part", { part: view.part }) : t(`kind.${view.kind}`);
  return (
    <header className={styles.stage} data-slim={presence ? undefined : "true"}>
      <div className={styles.top}>
        <h1 className={styles.title}>
          {title}
          {view.part ? <span className={styles.titlePart}>{t(`parts.${view.part}`)}</span> : null}
        </h1>
        <div className={styles.pills}>
          <span className={styles.modePill}>{t(`mode.${view.mode}`)}</span>
          {view.clock.limit_seconds !== null ? (
            <span className={styles.clock}>
              <ClockIcon size={16} aria-hidden />
              <SrOnly>{t("clock")}</SrOnly>
              {clockText(remaining ?? view.clock.limit_seconds)}
            </span>
          ) : null}
        </div>
      </div>
      {presence}
      {view.progress.length > 1 ? (
        <ol className={styles.progress} aria-label={t("progress.label")}>
          {view.progress.map((slot) => (
            <li key={slot.response} className={styles.progressDot} data-state={slot.state} aria-current={slot.state === "current" ? "step" : undefined}>
              {slot.response}
              <SrOnly>{t(`progress.${slot.state}`)}</SrOnly>
            </li>
          ))}
        </ol>
      ) : null}
    </header>
  );
}
