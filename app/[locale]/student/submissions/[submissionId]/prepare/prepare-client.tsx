"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Link, useRouter } from "@/lib/i18n/navigation";
import { NeuralMind, type MindState } from "@/components/podtask/neural-mind";
import { CheckBadge } from "@/components/podtask/check-badge";
import { JourneySteps } from "@/components/student/journey-steps";
import {
  AlertIcon,
  ArrowIcon,
  BulbIcon,
  CameraIcon,
  MicIcon,
  PauseIcon,
  PlayIcon,
  RefreshIcon,
  StopIcon,
} from "@/components/podtask/icons";
import {
  observeSubmissionProcessing,
  prepareSubmission,
  recordCameraExemption,
  recordConsent,
  setInterviewLanguage,
} from "@/lib/student/student-service";
import { processingStepFor, SUBMISSION_STATUS, type SubmissionStatus } from "@/lib/student/status";
import { INTERVIEW_LANGUAGES, type InterviewLanguage } from "@/lib/student/interview-language";
import {
  ADDRESS_FORMS,
  addressFormApplies,
  saveAddressForm,
  type AddressForm,
} from "@/lib/student/address-form";
import type { CameraExemptionReason } from "@/lib/integrity/types";
import type { CameraMode } from "@/lib/integrity/settings";
import type {
  StudentAssignment,
  StudentInterview,
  StudentSubmission,
} from "@/lib/student/types";
import { MAX_RECORD_MS, useDeviceCheck } from "@/lib/student/use-device-check";
import { useFitToScreen } from "@/lib/hooks/use-fit-to-screen";
import { ConsentDialog, ExemptionDialog, TipsDialog, type ExemptionState } from "./prepare-dialogs";

interface PrepareClientProps {
  locale: string;
  submission: StudentSubmission;
  assignment: StudentAssignment;
  interview: StudentInterview;
  /** Plan topics, else the assignment's own topics; never demo strings. */
  topics: string[];
  cameraMode: CameraMode;
  requireConsent: boolean;
  consentVersion: string;
  activityMonitoring: boolean;
  overlapCheck: boolean;
}

/** The languages' own names, as in the lobby picker. */
const LANGUAGE_NAMES: Record<InterviewLanguage, string> = {
  he: "עברית",
  en: "English",
  ar: "العربية",
};
/** The content whose size decides the fit (the panels themselves stretch). */
const FIT_OBSERVE = ".pp-head, .pp-panel > *, .pp-col > *, .pp-bar";
const SEGMENTS = 24;
const rank = (s: SubmissionStatus) => SUBMISSION_STATUS.indexOf(s);

type Tone = "ok" | "idle" | "amber" | "danger" | "rec";
type Need =
  | "mic"
  | "devices"
  | "recording"
  | "camera"
  | "address"
  | "consent"
  | "failed"
  | "doc"
  | null;

function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function Status({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span className={`pp-status is-${tone}`}>
      {tone === "ok" ? <CheckBadge size={18} /> : <span className="pp-dot" aria-hidden="true" />}
      <span>{children}</span>
    </span>
  );
}

/**
 * The one-screen prep page (Ocean). Owns what the processing, lobby, consent
 * and mic-test screens owned: it follows Aria's reading, keeps the language,
 * the address form, the acknowledgement and the device check, and writes
 * them when the interview row exists (it is created at the end of the
 * reading). "Enter" saves what is pending, releases the devices and opens
 * the room.
 */
export function PrepareClient({
  locale,
  submission,
  assignment,
  interview,
  topics,
  cameraMode,
  requireConsent,
  consentVersion,
  activityMonitoring,
  overlapCheck,
}: PrepareClientProps) {
  const t = useTranslations();
  const router = useRouter();
  // The whole page fits the window: scaled down a little on short screens.
  const pageRef = useRef<HTMLDivElement | null>(null);
  useFitToScreen(pageRef, { observe: FIT_OBSERVE, minWidth: 960 });
  const {
    activateDevices,
    activating,
    audioElRef,
    cam,
    camDeviceId,
    camDevices,
    camSignal,
    camVideoRef,
    level,
    onPlaybackEnded,
    perm,
    playing,
    recorded,
    recording,
    release,
    requestCamera,
    seconds,
    silent,
    togglePlayback,
    toggleRecording,
    unsupported,
  } = useDeviceCheck(cameraMode);

  // ---- Aria reading the work (was /processing) ----
  const [status, setStatus] = useState<SubmissionStatus>(submission.status);
  const [interviewId, setInterviewId] = useState(interview.id);
  const [prepFailed, setPrepFailed] = useState(false);
  const stopObservingRef = useRef<(() => void) | null>(null);
  const preparingRef = useRef(false);

  const failed = status === "failed" || prepFailed;
  const reachedReady = !failed && rank(status) >= rank("interview_ready");
  const ready = reachedReady && Boolean(interviewId);

  useEffect(() => {
    if (interview.id && rank(submission.status) >= rank("interview_ready")) return;
    const stop = observeSubmissionProcessing(submission.id, (sub) => {
      // Monotonic: a late poll never moves the page back a step.
      setStatus((prev) =>
        sub.status === "failed" || rank(sub.status) >= rank(prev) ? sub.status : prev,
      );
    });
    stopObservingRef.current = stop;
    return () => {
      stopObservingRef.current = null;
      stop();
    };
    // Follow this submission once; later props come from router.refresh().
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [submission.id]);

  // The reading is done: learn the interview id (idempotent on the server,
  // as on the processing screen), stop polling, refresh the plan and topics.
  useEffect(() => {
    if (!reachedReady || interviewId || preparingRef.current) return;
    preparingRef.current = true;
    let cancelled = false;
    (async () => {
      for (let attempt = 0; attempt < 2 && !cancelled; attempt++) {
        try {
          const { interviewId: id } = await prepareSubmission(submission.id);
          if (cancelled) return;
          stopObservingRef.current?.();
          stopObservingRef.current = null;
          setInterviewId(id);
          router.refresh();
          return;
        } catch {
          await new Promise((r) => window.setTimeout(r, 2000));
        }
      }
      if (!cancelled) setPrepFailed(true);
    })();
    return () => {
      cancelled = true;
      preparingRef.current = false;
    };
  }, [reachedReady, interviewId, submission.id, router]);

  // ---- The conversation language (was the lobby picker) ----
  const [language, setLanguage] = useState<InterviewLanguage>(interview.language);
  const [languageSaving, setLanguageSaving] = useState(false);
  const [languageError, setLanguageError] = useState(false);
  const savedLanguageRef = useRef<InterviewLanguage>(interview.language);
  const languageTouchedRef = useRef(false);

  async function saveLanguage(id: string, next: InterviewLanguage): Promise<boolean> {
    if (savedLanguageRef.current === next) return true;
    setLanguageSaving(true);
    const ok = await setInterviewLanguage(id, next).catch(() => false);
    setLanguageSaving(false);
    setLanguageError(!ok);
    if (ok) savedLanguageRef.current = next;
    return ok;
  }

  function chooseLanguage(next: InterviewLanguage) {
    languageTouchedRef.current = true;
    setLanguage(next);
    setLanguageError(false);
    if (interviewId) void saveLanguage(interviewId, next);
  }

  // The row's language arrives with the refreshed props once it exists; an
  // untouched picker follows it, a touched one is written over it.
  useEffect(() => {
    if (!interview.id) return;
    savedLanguageRef.current = interview.language;
    if (!languageTouchedRef.current) setLanguage(interview.language);
  }, [interview.id, interview.language]);

  useEffect(() => {
    if (!interviewId || !languageTouchedRef.current) return;
    if (language !== savedLanguageRef.current) void saveLanguage(interviewId, language);
    // Flush a choice made during the reading, once there is a row to write to.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [interviewId, interview.id]);

  // ---- How Aria addresses the student (was on /mic-test) ----
  const askAddress = addressFormApplies(language);
  const [addressForm, setAddressForm] = useState<AddressForm | null>(null);
  function chooseAddressForm(form: AddressForm) {
    setAddressForm(form);
    if (interviewId) saveAddressForm(interviewId, form);
  }

  // ---- The integrity notice (was /consent) ----
  const [acknowledged, setAcknowledged] = useState(false);
  const [consentOpen, setConsentOpen] = useState(false);
  const cameraOn = cameraMode !== "off";
  const monitored = cameraOn || activityMonitoring;
  const paragraph2 = cameraOn
    ? t("consent.p2Camera")
    : activityMonitoring
      ? t("consent.p2Activity")
      : t("consent.p2Minimal");

  // ---- Camera exemption (was inline on /mic-test) ----
  const [exemptionOpen, setExemptionOpen] = useState(false);
  const [exemptionReason, setExemptionReason] = useState<CameraExemptionReason>("accessibility");
  const [exemptionNote, setExemptionNote] = useState("");
  const [exemptionState, setExemptionState] = useState<ExemptionState>("idle");
  const exemptionSentRef = useRef(false);

  async function submitExemption() {
    if (exemptionState === "saving") return;
    if (!interviewId) {
      // No row yet: keep it and send it on "enter".
      setExemptionState("done");
      setExemptionOpen(false);
      return;
    }
    setExemptionState("saving");
    const ok = await recordCameraExemption(
      interviewId,
      exemptionReason,
      exemptionNote.trim() || null,
    ).catch(() => false);
    exemptionSentRef.current = ok;
    setExemptionState(ok ? "done" : "error");
    if (ok) setExemptionOpen(false);
  }

  // ---- What still stands between the student and the room ----
  const devicesOk = perm === "permission_granted";
  const testOk = recorded || unsupported;
  const cameraGate = cameraMode !== "required" || cam === "on" || exemptionState === "done";
  const addressGate = !askAddress || addressForm !== null;
  const consentGate = !requireConsent || acknowledged;
  const need: Need = !devicesOk
    ? cameraMode === "off"
      ? "mic"
      : "devices"
    : !testOk
      ? "recording"
      : !cameraGate
        ? "camera"
        : !addressGate
          ? "address"
          : !consentGate
            ? "consent"
            : failed
              ? "failed"
              : !ready
                ? "doc"
                : null;

  const [entering, setEntering] = useState(false);
  const [enterError, setEnterError] = useState<string | null>(null);
  const canStart = need === null && !entering;

  async function enter() {
    if (!canStart || !interviewId) return;
    setEntering(true);
    setEnterError(null);
    if (language !== savedLanguageRef.current && !(await saveLanguage(interviewId, language))) {
      setEnterError(t("lobby.languageSaveFailed"));
      setEntering(false);
      return;
    }
    if (requireConsent) {
      const ok = await recordConsent(interviewId, consentVersion, locale).catch(() => false);
      if (!ok) {
        setEnterError(t("consent.error"));
        setEntering(false);
        return;
      }
    }
    if (exemptionState === "done" && !exemptionSentRef.current && cam !== "on") {
      const ok = await recordCameraExemption(
        interviewId,
        exemptionReason,
        exemptionNote.trim() || null,
      ).catch(() => false);
      if (!ok) {
        setEnterError(t("micTest.exemptionError"));
        setEntering(false);
        return;
      }
      exemptionSentRef.current = true;
    }
    if (askAddress && addressForm) saveAddressForm(interviewId, addressForm);
    release();
    router.push(`/student/interviews/${interviewId}`);
  }

  // ---- Derived view values ----
  const stepIdx = processingStepFor(status);
  const readPct = reachedReady ? 100 : Math.round((Math.min(stepIdx, 3) / 3) * 100);
  const mind: MindState = failed ? "idle" : ready ? "listening" : "thinking";
  const questionCount = interview.questions.length;
  const minutes = assignment.estimatedInterviewMinutes;
  const plan =
    questionCount > 0 && minutes > 0
      ? t("ocean.home.plan", { questions: questionCount, minutes })
      : questionCount > 0
        ? t("forestPrep.questionsCount", { count: questionCount })
        : minutes > 0
          ? t("forestPrep.minutesApprox", { minutes })
          : null;

  // The three steps; the first one not done is the one to look at.
  const step1Done = devicesOk && testOk && cameraGate;
  // A silent clip does not block (as on the mic-test screen), but it is not a check either.
  const step1Warn = step1Done && recorded && silent && !unsupported;
  const step2Done = addressGate;
  const step3Done = consentGate;
  const active: 1 | 2 | 3 | null = !step1Done ? 1 : !step2Done ? 2 : requireConsent && !step3Done ? 3 : null;
  const stepState = (n: 1 | 2 | 3, done: boolean) => (done ? "done" : active === n ? "active" : "todo");

  const micPct = recording ? Math.min(100, Math.round(level * 400)) : 0;
  const micLit = Math.round((micPct / 100) * SEGMENTS);
  const [camTone, camText]: [Tone, string] =
    cam === "on"
      ? camSignal === "none"
        ? ["amber", t("micTest.cameraNoSignal")]
        : ["ok", t("micTest.cameraOk")]
      : cam === "denied"
        ? ["danger", t("micTest.cameraDenied")]
        : cam === "unavailable"
          ? ["danger", t("micTest.cameraUnavailable")]
          : cam === "starting"
            ? ["idle", t("forestPrep.camStarting")]
            : exemptionState === "done"
              ? ["ok", t("micTest.exemptionDone")]
              : ["idle", t("forestPrep.camOff")];
  // Only problems get a sentence under the camera.
  const camProblem =
    cam === "denied"
      ? t("micTest.cameraDeniedBody")
      : cam === "on" && camSignal === "none"
        ? t("micTest.cameraNoSignalBody")
        : null;

  const nextText: Record<Exclude<Need, null>, string> = {
    mic: t("ocean.prepare.next.mic"),
    devices: t("ocean.prepare.next.devices"),
    recording: t("ocean.prepare.next.recording"),
    camera: t("ocean.prepare.next.camera"),
    address: t("ocean.prepare.next.address"),
    consent: t("ocean.prepare.next.consent"),
    failed: t("ocean.prepare.needFailed"),
    doc: t("ocean.prepare.next.doc"),
  };
  const [tipsOpen, setTipsOpen] = useState(false);
  const lead = failed ? "failed" : ready ? "ready" : "reading";

  return (
    <>
      <div className="pp" data-lead={lead} ref={pageRef}>
        <header className="pp-head">
          <div className="pp-head-text">
            <h1 className="pp-title">{t("ocean.prepare.title")}</h1>
            <p className="pp-sub">
              <bdi>{assignment.title}</bdi>
              {assignment.courseName ? (
                <>
                  <span className="pp-sep" aria-hidden />
                  <bdi>{assignment.courseName}</bdi>
                </>
              ) : null}
            </p>
          </div>
          <JourneySteps stage="prepare" className="pp-steps" />
        </header>

        <div className="pp-grid">
          {/* ---- Aria: is the conversation ready? ---- */}
          <section className="pp-panel pp-work oc-rise" aria-labelledby="pp-work-title" data-lead={lead}>
            <div className="pp-mind" aria-hidden="true">
              <NeuralMind state={mind} tone="night" interactive={false} />
            </div>
            <h2 id="pp-work-title" className="pp-work-title" aria-live="polite">
              {failed
                ? t("forestJourney.processing.errorTitle")
                : ready
                  ? t("ocean.prepare.ariaReady")
                  : t("ocean.prepare.ariaReading")}
            </h2>
            {failed ? (
              <div className="pp-work-error" role="alert">
                <AlertIcon size={18} aria-hidden />
                <button type="button" className="btn btn-on-navy btn-sm" onClick={() => location.reload()}>
                  {t("forestJourney.processing.tryAgain")}
                </button>
                <Link href={`/student/assignments/${assignment.id}/upload`} className="pp-work-link">
                  {t("ocean.prepare.reupload")}
                </Link>
              </div>
            ) : (
              <div
                className="pp-progress"
                role="progressbar"
                aria-label={t("forestJourney.processing.listTitle")}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={readPct}
              >
                <span style={{ width: `${Math.max(6, readPct)}%` }} />
              </div>
            )}
            {topics.length > 0 ? (
              <ul className="pp-chips" aria-label={t("ocean.home.topicsLabel")}>
                {topics.map((topic) => (
                  <li key={topic} className="chip-sand">
                    <bdi dir="auto">{topic}</bdi>
                  </li>
                ))}
              </ul>
            ) : null}
            <div className="pp-work-foot">
              {plan ? <span className="pp-plan mono">{plan}</span> : null}
              <button type="button" className="pp-work-tips" onClick={() => setTipsOpen(true)}>
                <BulbIcon size={16} aria-hidden />
                {t("ocean.prepare.tips")}
              </button>
            </div>
          </section>

          {/* ---- Step 1: camera and microphone ---- */}
          <section
            className="pp-panel pp-card pp-step pp-devices oc-rise"
            data-state={stepState(1, step1Done)}
            data-warn={step1Warn ? "true" : undefined}
            style={{ "--i": 1 } as CSSProperties}
            aria-labelledby="pp-step1"
          >
            <StepHead n={1} id="pp-step1" done={step1Done} warn={step1Warn} title={cameraOn ? t("ocean.prepare.step1") : t("ocean.prepare.step1Mic")} />

            {perm === "permission_required" ? (
              <div className="pp-perm">
                <span className="pp-perm-icons" aria-hidden="true">
                  <span>
                    <MicIcon size={24} />
                  </span>
                  {cameraOn ? (
                    <span>
                      <CameraIcon size={24} />
                    </span>
                  ) : null}
                </span>
                <button
                  type="button"
                  className="btn btn-primary btn-lg"
                  onClick={() => void activateDevices()}
                  disabled={activating}
                  aria-busy={activating || undefined}
                >
                  {cameraOn ? t("ocean.prepare.devicesOn") : t("ocean.prepare.micOn")}
                </button>
                <p className="pp-fine">{t("ocean.prepare.devicesPrivate")}</p>
              </div>
            ) : null}

            {perm === "permission_denied" ? (
              <div className="pp-perm">
                <Status tone="danger">{t("micTest.permDeniedTitle")}</Status>
                <p className="pp-fine">{t("micTest.permDeniedBody")}</p>
                <button type="button" className="btn btn-primary" onClick={() => void activateDevices()}>
                  {t("micTest.tryAgain")}
                </button>
              </div>
            ) : null}

            {devicesOk ? (
              <div className="pp-dev-body">
                {cameraOn ? (
                  <div className="pp-cam">
                    <div className="pp-cam-stage" data-on={cam === "on" ? "true" : undefined}>
                      <video
                        ref={camVideoRef}
                        className="pp-cam-video"
                        autoPlay
                        muted
                        playsInline
                        style={{ display: cam === "on" ? "block" : "none" }}
                      />
                      {cam !== "on" ? (
                        <div className="pp-cam-placeholder">
                          <CameraIcon size={26} aria-hidden="true" />
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => void requestCamera()}
                            disabled={cam === "starting"}
                          >
                            {cam === "denied" || cam === "unavailable"
                              ? t("micTest.cameraTryAgain")
                              : t("micTest.cameraAllow")}
                          </button>
                        </div>
                      ) : null}
                      <span className="pp-cam-status">
                        <Status tone={camTone}>{camText}</Status>
                      </span>
                      {cam === "on" && camDevices.length > 1 ? (
                        <select
                          className="pp-select pp-cam-pick"
                          aria-label={t("micTest.cameraPick")}
                          value={camDeviceId ?? ""}
                          onChange={(e) => void requestCamera(e.target.value || null)}
                        >
                          {camDevices.map((d, i) => (
                            <option key={d.deviceId} value={d.deviceId}>
                              {d.label || t("micTest.cameraDefaultLabel", { n: i + 1 })}
                            </option>
                          ))}
                        </select>
                      ) : null}
                    </div>
                    {camProblem ? <p className="pp-fine">{camProblem}</p> : null}
                    {cameraMode === "required" && cam !== "on" && exemptionState !== "done" ? (
                      <button type="button" className="pp-textbtn" onClick={() => setExemptionOpen(true)}>
                        {t("micTest.exemptionLink")}
                      </button>
                    ) : null}
                  </div>
                ) : null}

                {/* The test recording: one line, one button. */}
                <div className="pp-mic" data-state={recording ? "rec" : recorded ? (silent ? "silent" : "ok") : "idle"}>
                  {unsupported ? (
                    <p className="pp-fine">{t("micTest.recorderUnsupported")}</p>
                  ) : recorded && !silent ? (
                    <>
                      <Status tone="ok">{t("ocean.prepare.heard")}</Status>
                      <span className="pp-mic-links">
                        <button type="button" className="pp-textbtn" onClick={togglePlayback}>
                          {playing ? <PauseIcon size={14} /> : <PlayIcon size={14} />}
                          {t("ocean.prepare.play")}
                        </button>
                        <button type="button" className="pp-textbtn" onClick={toggleRecording}>
                          <RefreshIcon size={14} />
                          {t("ocean.prepare.again")}
                        </button>
                      </span>
                    </>
                  ) : recording ? (
                    <>
                      <div
                        className="pp-meter is-live"
                        role="meter"
                        aria-label={t("micTest.levelLabel")}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={micPct}
                      >
                        {Array.from({ length: SEGMENTS }, (_, i) => (
                          <span key={i} className={i < micLit ? "is-on" : undefined} />
                        ))}
                      </div>
                      <span className="pp-timer mono" dir="ltr">
                        {clock(seconds)} / {clock(MAX_RECORD_MS / 1000)}
                      </span>
                      <button type="button" className="btn btn-secondary pp-rec is-on" onClick={toggleRecording}>
                        <StopIcon size={16} />
                        {t("forestPrep.stop")}
                      </button>
                    </>
                  ) : (
                    <>
                      <span className={recorded ? "pp-mic-say is-silent" : "pp-mic-say"} role={recorded ? "status" : undefined}>
                        {recorded ? t("ocean.prepare.silent") : t("ocean.prepare.sayLine")}
                      </span>
                      <button
                        type="button"
                        className={active === 1 && cam !== "starting" ? "btn btn-primary" : "btn btn-secondary"}
                        onClick={toggleRecording}
                      >
                        <MicIcon size={18} />
                        {recorded ? t("ocean.prepare.again") : t("ocean.prepare.record")}
                      </button>
                    </>
                  )}
                </div>
              </div>
            ) : null}
            <audio
              ref={audioElRef}
              hidden
              playsInline
              onEnded={onPlaybackEnded}
              onPause={onPlaybackEnded}
            />
          </section>

          <div className="pp-col">
            {/* ---- Step 2: language and how Aria addresses the student ---- */}
            <section
              className="pp-panel pp-card pp-step oc-rise"
              data-state={stepState(2, step2Done)}
              style={{ "--i": 2 } as CSSProperties}
              aria-labelledby="pp-step2"
            >
              <StepHead n={2} id="pp-step2" done={step2Done} title={t("ocean.prepare.step2")} />
              <div className="pp-field">
                <span className="pp-label" id="pp-lang-label">
                  {t("forestPrep.languageTitle")}
                </span>
                <div className="pp-seg" role="group" aria-labelledby="pp-lang-label" aria-busy={languageSaving || undefined}>
                  {INTERVIEW_LANGUAGES.map((l) => (
                    <button
                      key={l}
                      type="button"
                      lang={l}
                      className={l === language ? "pp-seg-btn is-on" : "pp-seg-btn"}
                      aria-pressed={l === language}
                      onClick={() => chooseLanguage(l)}
                    >
                      {LANGUAGE_NAMES[l]}
                    </button>
                  ))}
                </div>
                {languageError ? (
                  <p className="pp-hint is-error" role="alert">
                    {t("lobby.languageSaveFailed")}
                  </p>
                ) : null}
              </div>
              {askAddress ? (
                <div className="pp-field">
                  <span className="pp-label" id="pp-address-label">
                    {t("micTest.addressTitle")}
                  </span>
                  <div className="pp-seg" role="group" aria-labelledby="pp-address-label">
                    {ADDRESS_FORMS.map((form) => (
                      <button
                        key={form}
                        type="button"
                        className={form === addressForm ? "pp-seg-btn is-on" : "pp-seg-btn"}
                        aria-pressed={form === addressForm}
                        onClick={() => chooseAddressForm(form)}
                      >
                        {form === "masculine" ? t("micTest.addressMasculine") : t("micTest.addressFeminine")}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
            </section>

            {/* ---- Step 3: the acknowledgement (the full notice opens in a window) ---- */}
            {requireConsent ? (
              <section
                className="pp-panel pp-card pp-step oc-rise"
                data-state={stepState(3, step3Done)}
                style={{ "--i": 3 } as CSSProperties}
                aria-labelledby="pp-step3"
              >
                <StepHead n={3} id="pp-step3" done={step3Done} title={t("ocean.prepare.step3")} />
                <label className="pp-ack">
                  <input
                    type="checkbox"
                    checked={acknowledged}
                    onChange={(e) => setAcknowledged(e.target.checked)}
                  />
                  <span className="pp-ack-box" aria-hidden="true" />
                  <span className="pp-ack-text">
                    {monitored ? t("forestPrep.ackMonitored") : t("forestPrep.ackPlain")}
                  </span>
                </label>
                <button type="button" className="pp-textbtn" onClick={() => setConsentOpen(true)}>
                  {t("ocean.prepare.details")}
                </button>
              </section>
            ) : null}
          </div>
        </div>

        {/* ---- The one action ---- */}
        <div className="pp-bar" data-ready={need === null ? "true" : undefined}>
          <p className="pp-bar-note" role="status">
            {enterError ? (
              <Status tone="danger">{enterError}</Status>
            ) : (
              <Status tone={need ? (need === "failed" ? "danger" : "amber") : "ok"}>
                {need ? nextText[need] : t("ocean.prepare.next.ready")}
              </Status>
            )}
          </p>
          <div className="pp-bar-btns">
            <Link href="/student" className="pp-textbtn">
              {t("forestPrep.toDashboard")}
            </Link>
            <button
              type="button"
              className="btn btn-primary btn-lg pp-enter"
              disabled={!canStart}
              aria-busy={entering || undefined}
              onClick={() => void enter()}
            >
              {entering ? t("consent.saving") : t("forestPrep.enter")}
              <span className="icon-flip" aria-hidden>
                <ArrowIcon size={18} />
              </span>
            </button>
          </div>
        </div>
      </div>

      <ConsentDialog
        open={consentOpen}
        onClose={() => setConsentOpen(false)}
        cameraOn={cameraOn}
        activityMonitoring={activityMonitoring}
        overlapCheck={overlapCheck}
        paragraph2={paragraph2}
        version={consentVersion}
      />
      <ExemptionDialog
        open={exemptionOpen}
        onClose={() => setExemptionOpen(false)}
        reason={exemptionReason}
        onReason={setExemptionReason}
        note={exemptionNote}
        onNote={setExemptionNote}
        state={exemptionState}
        onSubmit={() => void submitExemption()}
      />
      <TipsDialog open={tipsOpen} onClose={() => setTipsOpen(false)} />
    </>
  );
}

/** A step's heading: its number, or the yellow check once it is done. */
function StepHead({
  n,
  id,
  done,
  warn = false,
  title,
}: {
  n: number;
  id: string;
  done: boolean;
  warn?: boolean;
  title: string;
}) {
  const t = useTranslations("forestPrep");
  return (
    <h2 className="pp-step-head" id={id}>
      <span className="pp-step-num" aria-hidden="true">
        {warn ? "!" : done ? <CheckBadge size={26} /> : n}
      </span>
      <span>{title}</span>
      {warn ? (
        <span className="sr-only">, {t("checkStateWarn")}</span>
      ) : done ? (
        <span className="sr-only">, {t("checkStateDone")}</span>
      ) : null}
    </h2>
  );
}
