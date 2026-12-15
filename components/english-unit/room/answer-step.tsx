"use client";

/**
 * One answer: the set she chose, and the microphone.
 *
 * With Aria's live voice in the room she presents the set herself and talks
 * about it with the student: the room's note gives her the set as the
 * screen shows it, whether its clip was watched, and what is already
 * recorded. With no live voice the screen reads the set aloud as written.
 * Either way the recording made here is the answer, and nothing about it
 * changes: it is what the server stores and what is assessed.
 *
 * A recording is made on this device (WAV, 16 kHz, mono), then the server
 * names where it goes (`recording_start`), the file goes straight to
 * storage, and the server checks that it arrived (`recording_commit`). A
 * recording that could not be sent stays on this device until it is sent
 * or deleted, and the server is told that an upload failed: a student never
 * loses an answer to a dropped connection, and a failure is never counted
 * against her.
 *
 * Help (practice and learning only) is asked from the server, which records
 * it next to the answer and reveals exactly what was asked for. With Aria's
 * live voice on, she may ask for the same help for the student (`use_help`):
 * it goes through the same buttons' code, with the same guards (nothing is
 * deleted without the student's own confirmation), and she is told what the
 * screen did. She is also told when an answer starts and is submitted.
 */
import { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { euErrorCode, isTransient } from "@/lib/english-unit/client/errors";
import { answerStartedNote, answerSubmittedNote, helpUsedNote, stepNote, type HelpOutcome, type NoteStep, type StepPresenter } from "@/lib/english-unit/client/live-voice-core";
import type { Recording } from "@/lib/english-unit/client/recorder";
import { uploadFile } from "@/lib/english-unit/client/upload";
import type { HelpAction, UiLocale } from "@/lib/english-unit/types";
import { BulbIcon, CheckIcon, MicIcon, QuestionIcon, RefreshIcon, RepeatIcon, StopIcon, VolumeIcon } from "@/components/podtask/icons";
import { Button, Card, Dialog, En, Notice, Pill, Spinner } from "@/components/english-unit/ui/ui";
import { LevelMeter, SetText, useReadOnEntry, useStepFocus } from "./room-parts";
import { clockText, isSessionView, type AnswerStepView, type BarRender, type RoomTools } from "./room-tools";
import styles from "./room.module.css";

/** A press shorter than this is a slip of the finger, not an answer: it is not sent. */
const MIN_TAKE_MS = 1000;

const HELP_ICON: Record<HelpAction, typeof RepeatIcon> = {
  repeat_question: RepeatIcon,
  explain_question: QuestionIcon,
  help: BulbIcon,
  retry: RefreshIcon,
};

const MIC_PROBLEMS = new Set(["unsupported", "denied", "no_device", "in_use", "failed"]);

/** The written support a session shows now, after help was given. */
function supportOf(view: unknown): AnswerStepView["support"] {
  return isSessionView(view) && view.step.kind === "answer" ? view.step.support : null;
}

export function AnswerStep({ tools, step, bar }: { tools: RoomTools; step: AnswerStepView; bar: BarRender }) {
  const t = useTranslations("euSession.answer");
  const helpText = useTranslations("euSession.help");
  const device = useTranslations("euDevice");
  const shell = useTranslations("euShell");
  const locale = useLocale() as UiLocale;
  const { view, mic, voice, voiceState, live, busy, online, remaining, act, call, report, fail, say, pauseClip, clipWatched, setActivity, setFiles, openNotice, submitted } = tools;
  const { speaker } = voice;
  const { room } = live;
  const { recorder } = mic;
  const titleRef = useStepFocus<HTMLHeadingElement>();

  const scripted = view.mode === "exam";
  const keywordsMode = view.question_text === "keywords";
  // Keywords only while the questions can be heard; a device that cannot read them shows the wording.
  const show = keywordsMode && voiceState !== "unavailable" ? "keywords" : "shown";
  const line = voice.speaking && !scripted ? voice.line : null;

  // Read on arrival, unless she comes back to an answer she has already recorded.
  const [autoRead] = useState(step.files === 0);
  const [heard, setHeard] = useState(false);
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [saving, setSaving] = useState(false);
  const [unsent, setUnsent] = useState<Recording | null>(null);
  const [waitingForNetwork, setWaitingForNetwork] = useState(false);
  const [lengths, setLengths] = useState<Record<number, number>>({});
  const [discardOpen, setDiscardOpen] = useState(false);
  const [expired, setExpired] = useState(false);

  // Aria is told the set as the screen shows it. A clip counts as watched once it was seen to its end here; the second set of Part C and an answer with a recording come after it.
  const noted: NoteStep = {
    kind: "answer",
    response: step.response,
    attempt: step.attempt,
    set: step.set,
    files: step.files,
    clip: step.clip === null ? "none" : clipWatched || step.response === "C2" || step.files > 0 ? "watched" : "unwatched",
  };
  // Who presented the step when it settled.
  const [presenter, setPresenter] = useState<StepPresenter | null>(null);
  useReadOnEntry(
    tools,
    step.say,
    autoRead,
    () => setHeard(true),
    (by) => {
      room.stepSettled(stepNote(noted, by), stepNote(noted, by, true));
      setPresenter(by);
    },
  );
  // The clip was seen to its end after the step had settled: a connection that opens from here hears that it was watched, in the settled note's words as the screen is now. In learning the questions are asked after the clip, so the step is to be presented anew; in practice Aria asked them before it (`RoomVoice.stepRenewed`).
  const renewal = useRef<{ note: string; again: string } | null>(null);
  useEffect(() => {
    renewal.current = presenter === null ? null : { note: stepNote(noted, presenter), again: stepNote(noted, presenter, true) };
  });
  const watchedHere = step.clip !== null && clipWatched;
  const askedAfterClip = view.mode === "learning";
  useEffect(() => {
    if (watchedHere && renewal.current) room.stepRenewed(renewal.current.note, renewal.current.again, askedAfterClip);
  }, [room, watchedHere, presenter, askedAfterClip]);

  const full = step.files >= step.rules.max_files;
  const locked = recording || saving;

  // ------------------------------ sending a recording ------------------------------

  async function send(take: Recording): Promise<boolean> {
    setSaving(true);
    setWaitingForNetwork(false);
    setActivity("processing");
    report(null);
    const offline = () => typeof navigator !== "undefined" && !navigator.onLine;
    try {
      const started = await call("student.recording_start", { response_id: step.response_id });
      const sent = await uploadFile(started.upload, take.blob);
      if (!sent.ok) {
        setUnsent(take);
        // The server keeps the fact that a recording was under way: the answer can never become a zero because of it.
        void call("student.recording_failed", { response_id: step.response_id, detail: sent.detail }).catch(() => {});
        if (offline()) setWaitingForNetwork(true);
        report({ key: offline() ? "offline_kept" : "upload_failed", retry: () => void actions.current.send(take) });
        return false;
      }
      const saved = await call("student.recording_commit", {
        response_id: step.response_id,
        path: started.upload.path,
        bytes: take.bytes,
        duration_ms: take.durationMs,
        signal: take.signal,
      });
      setUnsent(null);
      setLengths((current) => ({ ...current, [started.file_index]: take.durationMs }));
      setFiles(saved.files);
      return true;
    } catch (error) {
      if (euErrorCode(error) === "notice_not_read") {
        setUnsent(take);
        openNotice(() => void actions.current.send(take));
      } else if (isTransient(error)) {
        setUnsent(take);
        if (offline()) {
          setWaitingForNetwork(true);
          report({ key: "offline_kept" });
        } else {
          fail(error, () => void actions.current.send(take));
        }
      } else {
        setUnsent(null);
        fail(error);
      }
      return false;
    } finally {
      setSaving(false);
      setActivity("idle");
    }
  }

  async function start() {
    report(null);
    // Never record over Aria or the clip.
    speaker.stop();
    pauseClip();
    // The first press may ask the browser for the microphone; its answer is shown under the question.
    if (!(await mic.open())) return;
    // Aria is silent from the first sample on, and hears a practice answer not even for a moment (the room keeps this while the answer is recorded).
    room.hush("recording", true, { input: view.mode !== "learning" });
    try {
      recorder.start();
    } catch {
      room.hush("recording", false);
      report({ key: "mic_failed" });
      return;
    }
    setElapsed(0);
    setRecording(true);
    setActivity("listening");
    room.note(answerStartedNote(step.response));
  }

  async function stop(): Promise<boolean> {
    if (!recorder.isRecording) return false;
    setRecording(false);
    setActivity("processing");
    let take: Recording;
    try {
      take = await recorder.stop();
    } catch {
      setActivity("idle");
      report({ key: "mic_failed" });
      return false;
    }
    if (take.durationMs < MIN_TAKE_MS) {
      setActivity("idle");
      report({ key: "too_short" });
      return false;
    }
    return await send(take);
  }

  /** The exam's time is over: what was being recorded is kept, and the answer is closed by the clock. */
  async function expire() {
    setExpired(true);
    if (recorder.isRecording) await stop();
    await act("submit", "student.answer_submit", { response_id: step.response_id, reason: "time_expired" });
  }

  // The latest versions, for timers and device events that outlive a render.
  const actions = useRef({ send, stop, expire });
  useEffect(() => {
    actions.current = { send, stop, expire };
  });

  // The recording's clock, and the stop at the longest a file may be.
  useEffect(() => {
    if (!recording) return;
    const timer = setInterval(() => {
      const ms = recorder.elapsedMs;
      setElapsed(Math.floor(ms / 1000));
      if (ms >= step.rules.max_seconds * 1000) void actions.current.stop();
    }, 250);
    return () => clearInterval(timer);
  }, [recording, recorder, step.rules.max_seconds]);

  // The microphone went away in the middle: what was recorded until then is kept and sent.
  useEffect(
    () =>
      recorder.onInterrupted(() => {
        if (!recorder.isRecording) return;
        report({ key: "mic_lost" });
        void actions.current.stop();
      }),
    [recorder, report],
  );

  // A recording that waits for the network is sent when it comes back.
  useEffect(() => {
    if (!online || !waitingForNetwork || !unsent || saving) return;
    const timer = setTimeout(() => void actions.current.send(unsent), 600);
    return () => clearTimeout(timer);
  }, [online, waitingForNetwork, unsent, saving]);

  // The exam clock reached zero on this device.
  useEffect(() => {
    if (remaining !== 0 || expired) return;
    const timer = setTimeout(() => void actions.current.expire(), 0);
    return () => clearTimeout(timer);
  }, [remaining, expired]);

  // Keywords mode on a device that cannot read the questions: the wording is shown, and the teacher who listens later is told so (once per answer, on the server).
  useEffect(() => {
    if (voiceState !== "unavailable" || !keywordsMode) return;
    void call("student.prompt_fallback", { response_id: step.response_id, detail: "speech_unavailable" }).catch(() => {});
  }, [voiceState, keywordsMode, step.response_id, call]);

  // Leaving the page now would lose a recording.
  useEffect(() => {
    if (!locked && !unsent) return;
    const guard = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [locked, unsent]);

  // ------------------------------ actions of the student ------------------------------

  async function submit() {
    speaker.stop();
    // Aria hears of the answer before the screen moves on: the next step's reading waits for her word about it, and a session this answer ends tells her so after it, never before.
    const next = await act("submit", "student.answer_submit", { response_id: step.response_id, reason: "done" }, () => room.answerSubmitted(answerSubmittedNote(step.response)));
    if (!next) return;
    submitted(step.response_id);
  }

  async function discard() {
    if (step.files === 0) {
      // Only a recording that never reached the server: it is dropped here.
      setUnsent(null);
      setDiscardOpen(false);
      return;
    }
    const done = await act("discard", "student.answer_discard", { response_id: step.response_id });
    if (!done) return;
    setDiscardOpen(false);
    setUnsent(null);
    setLengths({});
    setFiles(0);
    room.note(helpUsedNote("retry", null));
  }

  async function hearAgain(): Promise<boolean> {
    const outcome = await say(step.say);
    if (outcome === "done") setHeard(true);
    return outcome === "done";
  }

  function listen() {
    speaker.prime();
    void hearAgain();
  }

  async function askFor(action: HelpAction) {
    if (action === "retry") {
      // "Again" before the answer is submitted: a recording in progress is dropped; recorded files are deleted once she confirms.
      if (recorder.isRecording) {
        recorder.cancel();
        setRecording(false);
        setActivity("idle");
        report({ key: "take_dropped" });
        room.note(helpUsedNote("retry", null));
      } else {
        setDiscardOpen(true);
      }
      return;
    }
    if (action === "repeat_question") {
      // She hears it at once; the server records the request next to the answer (hearing again is not counted as help).
      speaker.prime();
      void call("student.help", { response_id: step.response_id, action }).catch(() => {});
      if (await hearAgain()) room.note(helpUsedNote(action, null));
      return;
    }
    speaker.stop();
    const next = await act("help", "student.help", { response_id: step.response_id, action });
    if (next) room.note(helpUsedNote(action, supportOf(next)));
  }

  /**
   * What the screen does when Aria asks for help: exactly what the button
   * does, with the same guards. A retry only opens the question "delete and
   * answer again?", which the student answers herself.
   */
  async function helpByVoice(action: HelpAction): Promise<HelpOutcome> {
    if (recorder.isRecording || saving) return { kind: "recording" };
    switch (action) {
      case "retry":
        if (step.files === 0 && !unsent) return { kind: "nothing_to_retry" };
        setDiscardOpen(true);
        return { kind: "confirm_retry" };
      case "repeat_question":
        if (voiceState === "unavailable") return { kind: "read_again", read: false };
        void call("student.help", { response_id: step.response_id, action }).catch(() => {});
        return { kind: "read_again", read: await hearAgain() };
      case "explain_question":
      case "help": {
        if (step.help_used.includes(action)) return { kind: "shown", support: step.support, already: true };
        const next = await act("help", "student.help", { response_id: step.response_id, action });
        return next ? { kind: "shown", support: supportOf(next), already: false } : { kind: "failed" };
      }
    }
  }

  // Help that Aria asks for, while this answer is on screen (the latest version, as for the timers above).
  const voiceHelp = useRef(helpByVoice);
  useEffect(() => {
    voiceHelp.current = helpByVoice;
  });
  useEffect(() => room.handleHelp((action) => voiceHelp.current(action)), [room]);

  function helpDisabled(action: HelpAction): boolean {
    if (busy !== null || saving) return true;
    switch (action) {
      case "repeat_question":
        return recording || voiceState === "unavailable";
      case "explain_question":
      case "help":
        // Asked once, it is on screen: asking again would only count as more help.
        return recording || step.help_used.includes(action);
      case "retry":
        return !recording && step.files === 0 && !unsent;
    }
  }

  // ------------------------------ the screen ------------------------------

  const support = step.support;
  const target = step.rules.target_seconds;
  const takes = Array.from({ length: step.files }, (_, index) => index + 1);
  // The server says whether the lines may be heard again: in an exam only in Part C, with its clip; elsewhere a second hearing would be help, and the exam has none.
  const canHearAgain = (step.replay || !heard) && voiceState !== "unavailable";
  const micProblem = MIC_PROBLEMS.has(mic.status) ? mic.status : null;
  const micDisabled = !recording && (saving || busy !== null || full || unsent !== null || expired || mic.status === "opening");

  let hint: string;
  if (recording) {
    hint = elapsed < step.rules.min_seconds ? t("hint.min", { seconds: step.rules.min_seconds }) : target ? t("hint.target", { min: target.min, max: target.max }) : t("hint.recording");
  } else if (unsent) {
    hint = t("hint.unsent");
  } else if (full) {
    hint = t("hint.full", { max: step.rules.max_files });
  } else if (step.files > 0) {
    hint = t("hint.more");
  } else {
    hint = target ? t("hint.startTarget", { min: target.min, max: target.max }) : t("hint.start", { seconds: step.rules.min_seconds });
  }

  return (
    <>
      <div className={styles.body}>
        <Card as="section" className={styles.card} aria-labelledby="eu-answer-title">
          <div className={styles.cardHead}>
            <h2 id="eu-answer-title" ref={titleRef} tabIndex={-1} className={styles.cardLabel}>
              {t("title")}
            </h2>
            <span className={styles.cardTools}>
              {step.set.topic ? <Pill tone="sand">{step.set.topic[locale]}</Pill> : null}
              {!view.help.includes("repeat_question") && canHearAgain && voiceState !== "blocked" ? (
                <Button tone="quiet" size="small" icon={<VolumeIcon />} onClick={listen} disabled={voice.speaking || recording}>
                  {t("listen")}
                </Button>
              ) : null}
            </span>
          </div>
          <SetText set={step.set} show={show} reading={line} />
          {voiceState === "blocked" && canHearAgain ? (
            <div>
              <Button icon={<VolumeIcon />} onClick={listen}>
                {t("play")}
              </Button>
            </div>
          ) : null}
          {voiceState === "unavailable" ? <p className={styles.note}>{t("noVoice")}</p> : null}
        </Card>

        {micProblem ? (
          <Notice
            tone="warn"
            title={device("mic.title")}
            action={
              micProblem === "unsupported" ? undefined : (
                <Button tone="secondary" size="small" onClick={() => void mic.open()}>
                  {device("mic.retry")}
                </Button>
              )
            }
          >
            {device(`mic.${micProblem}`)}
          </Notice>
        ) : null}

        {support ? (
          <section className={styles.support} aria-live="polite" aria-label={helpText("supportLabel")}>
            {support.simpler ? (
              <div>
                <h3>{helpText("simpler")}</h3>
                <ol>
                  {support.simpler.map((text) => (
                    <En as="li" key={text}>
                      {text}
                    </En>
                  ))}
                </ol>
              </div>
            ) : null}
            {support.ideas && support.ideas.length > 0 ? (
              <div>
                <h3>{helpText("ideas")}</h3>
                <ul>
                  {support.ideas.map((text) => (
                    <En as="li" key={text}>
                      {text}
                    </En>
                  ))}
                </ul>
              </div>
            ) : null}
            {support.language && support.language.length > 0 ? (
              <div>
                <h3>{helpText("language")}</h3>
                <ul>
                  {support.language.map((text) => (
                    <En as="li" key={text}>
                      {text}
                    </En>
                  ))}
                </ul>
              </div>
            ) : null}
            <p className={styles.note}>{helpText("recorded")}</p>
          </section>
        ) : null}

        {takes.length > 0 || unsent ? (
          <div className={styles.takes}>
            <ol className={styles.takeList} aria-label={t("takesLabel")}>
              {takes.map((index) => (
                <li key={index} className={styles.take}>
                  <CheckIcon size={18} aria-hidden />
                  <span>{t("take", { n: index })}</span>
                  <span className={styles.takeTime}>{lengths[index] ? clockText(lengths[index] / 1000) : t("saved")}</span>
                </li>
              ))}
              {unsent ? (
                <li className={styles.take} data-state="unsent">
                  <span>{t("take", { n: step.files + 1 })}</span>
                  <span className={styles.takeTime}>
                    {clockText(unsent.durationMs / 1000)} · {waitingForNetwork ? t("waiting") : t("unsent")}
                  </span>
                  <Button tone="secondary" size="small" onClick={() => void send(unsent)} pending={saving}>
                    {t("sendAgain")}
                  </Button>
                </li>
              ) : null}
            </ol>
            <div>
              <Button tone="text" onClick={() => setDiscardOpen(true)} disabled={locked || busy !== null || expired}>
                {t("discard.action")}
              </Button>
            </div>
          </div>
        ) : null}

        {view.help.length > 0 ? (
          <div className={styles.help} role="group" aria-label={helpText("label")}>
            {view.help.map((action) => {
              const Icon = HELP_ICON[action];
              const disabled = helpDisabled(action);
              return (
                <button key={action} type="button" className={styles.chip} aria-disabled={disabled ? true : undefined} onClick={disabled ? undefined : () => void askFor(action)}>
                  <Icon size={18} aria-hidden />
                  {helpText(`action.${action}`)}
                </button>
              );
            })}
          </div>
        ) : null}
      </div>

      {bar({
        locked,
        centre: (
          <>
            <button
              type="button"
              className={styles.mic}
              data-recording={recording ? "true" : undefined}
              aria-disabled={micDisabled ? true : undefined}
              aria-label={recording ? t("mic.stop") : t("mic.start")}
              onClick={micDisabled ? undefined : recording ? () => void stop() : () => void start()}
            >
              {saving ? <Spinner /> : recording ? <StopIcon /> : <MicIcon size={30} />}
            </button>
            <span className={styles.recording} aria-hidden>
              {recording ? (
                <>
                  <span className={styles.recordingTime}>{clockText(elapsed)}</span>
                  <LevelMeter recorder={recorder} active={recording} />
                </>
              ) : saving ? (
                t("mic.saving")
              ) : (
                t("mic.idle")
              )}
            </span>
          </>
        ),
        end: (
          <Button onClick={submit} pending={busy === "submit"} disabled={step.files === 0 || locked || unsent !== null || (busy !== null && busy !== "submit")}>
            {t("submit")}
          </Button>
        ),
        hint,
      })}

      <Dialog
        open={discardOpen}
        onClose={() => setDiscardOpen(false)}
        title={t("discard.title")}
        closeLabel={shell("close")}
        footer={
          <>
            <Button tone="quiet" onClick={() => setDiscardOpen(false)}>
              {t("discard.keep")}
            </Button>
            <Button onClick={discard} pending={busy === "discard"}>
              {t("discard.confirm")}
            </Button>
          </>
        }
      >
        <p>{t("discard.body")}</p>
      </Dialog>
    </>
  );
}
