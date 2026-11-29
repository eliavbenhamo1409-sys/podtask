import type { CSSProperties } from "react";
import { getTranslations } from "next-intl/server";
import { Link } from "@/lib/i18n/navigation";
import { JourneySteps } from "@/components/student/journey-steps";
import { NeuralMind, type MindState } from "@/components/podtask/neural-mind";
import { CheckBadge } from "@/components/podtask/check-badge";
import {
  ArrowIcon,
  BookIcon,
  FileTextIcon,
  MessageIcon,
  QuestionIcon,
  VolumeIcon,
} from "@/components/podtask/icons";
import { SUBMISSION_STATUS } from "@/lib/student/status";
import type {
  StudentAssignment,
  StudentInterview,
  StudentSubmission,
} from "@/lib/student/types";
import { formatBytes, formatDotDate } from "@/lib/utils";
import { InterviewLanguagePicker } from "./interview-language-picker";

interface OceanLobbyProps {
  locale: string;
  submission: StudentSubmission;
  assignment: StudentAssignment;
  interview: StudentInterview;
  /** Plan topics, else the assignment's own topics; never demo strings. */
  topics: string[];
  nextHref: string;
}

type Lead = "ready" | "processing" | "failed";

/** Aria listens while she waits for the student, thinks while the work is still being read. */
const MIND_FOR: Record<Lead, MindState> = {
  ready: "listening",
  processing: "thinking",
  failed: "idle",
};

/** How far `submissions.status` has come, in pipeline order. */
function stageIndex(status: StudentSubmission["status"]): number {
  return SUBMISSION_STATUS.indexOf(status);
}

/**
 * Ocean skin of the lobby (DESIGN.md): Aria's navy stage with the assignment,
 * the plan and the document's readiness; beside it the one decision left
 * (the conversation language) and the one teal action; a few calm tips below.
 * Same data and the same derivations as ForestLobby; nothing is assumed.
 */
export async function OceanLobby({
  locale,
  submission,
  assignment,
  interview,
  topics,
  nextHref,
}: OceanLobbyProps) {
  const t = await getTranslations();

  const failed = submission.status === "failed";
  const at = stageIndex(submission.status);
  const checks = [
    { key: "checkText", done: !failed && at >= stageIndex("parsed") },
    { key: "checkTopics", done: !failed && at >= stageIndex("analysis_ready") },
    {
      key: "checkPlan",
      done: !failed && at >= stageIndex("interview_ready") && Boolean(interview.id),
    },
  ] as const;
  const allDone = checks.every((c) => c.done);
  const lead: Lead = failed ? "failed" : allDone ? "ready" : "processing";

  const uploaded = submission.submittedAt ? formatDotDate(submission.submittedAt) : null;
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

  const tips = [
    { icon: <VolumeIcon size={20} />, title: "tipQuietTitle", body: "tipQuietBody" },
    { icon: <MessageIcon size={20} />, title: "tipThinkTitle", body: "tipThinkBody" },
    { icon: <BookIcon size={20} />, title: "tipOwnWordsTitle", body: "tipOwnWordsBody" },
    { icon: <QuestionIcon size={20} />, title: "tipStuckTitle", body: "tipStuckBody" },
  ] as const;

  return (
    <div className="page fp-page fp-lobby ol">
      <header className="fp-head">
        <div className="fp-head-text">
          <h1 className="fp-title">{t("forestPrep.lobbyTitle")}</h1>
          <p className="fp-sub">{t("forestPrep.lobbySubtitle")}</p>
        </div>
        <JourneySteps stage="prepare" className="fp-steps" />
      </header>

      <div className="ol-grid">
        {/* ---- Aria's stage: who hosts, what about, how long ---- */}
        <section className="ol-stage oc-rise" data-state={lead} aria-labelledby="ol-stage-title">
          <div className="ol-stage-main">
            <div className="ol-stage-text">
              <span className="ol-pill">
                <span className="ol-live" aria-hidden />
                {t("lobby.hostName")}
                <span className="ol-pill-sep" aria-hidden>
                  ·
                </span>
                {t("lobby.yourHost")}
              </span>
              <h2 id="ol-stage-title" className="ol-title">
                <bdi>{assignment.title}</bdi>
              </h2>
              {assignment.courseName ? (
                <p className="ol-course">
                  <bdi>{assignment.courseName}</bdi>
                </p>
              ) : null}

              {lead === "ready" ? null : (
                <div className={`ol-note is-${lead}`} role="status">
                  <strong>{lead === "failed" ? t("forestPrep.docFailed") : t("forestPrep.docProcessing")}</strong>
                  <span>
                    {lead === "failed"
                      ? t("forestPrep.docFailedBody")
                      : t("forestPrep.docProcessingBody")}
                  </span>
                </div>
              )}

              <div className="ol-topics">
                {topics.length > 0 ? (
                  <>
                    <span className="ol-topics-label">{t("ocean.home.topicsLabel")}</span>
                    <ul className="ol-chips">
                      {topics.map((topic) => (
                        <li key={topic} className="chip-sand">
                          <bdi dir="auto">{topic}</bdi>
                        </li>
                      ))}
                    </ul>
                  </>
                ) : (
                  <span className="ol-topics-label">{t("forestPrep.topicsEmpty")}</span>
                )}
              </div>
              {plan ? <p className="ol-plan mono">{plan}</p> : null}
            </div>

            <div className="ol-aside">
              <div className="ol-mind">
                <NeuralMind state={MIND_FOR[lead]} tone="night" />
              </div>
              <p className="ol-bio">{t("lobby.hostBio")}</p>
            </div>
          </div>

          {/* ---- The document and its readiness, derived from the status ---- */}
          <div className="ol-foot">
            <div className="ol-file">
              <span className="ol-file-icon" aria-hidden>
                <FileTextIcon size={20} />
              </span>
              <span className="ol-file-text">
                <bdi className="ol-file-name" dir="auto">
                  {submission.originalFilename}
                </bdi>
                <span className="ol-file-meta mono">
                  {submission.fileSizeBytes > 0 ? (
                    <bdi>{formatBytes(submission.fileSizeBytes)}</bdi>
                  ) : null}
                  {submission.fileSizeBytes > 0 && uploaded ? " · " : null}
                  {uploaded ? t("forestPrep.uploadedOn", { date: uploaded }) : null}
                </span>
              </span>
            </div>
            <ul className="ol-checks" aria-label={t("forestPrep.docTitle")}>
              {checks.map((c) => (
                <li
                  key={c.key}
                  className={c.done ? "ol-check is-done" : failed ? "ol-check is-warn" : "ol-check"}
                >
                  {c.done ? (
                    <CheckBadge size={20} />
                  ) : (
                    <span className="ol-check-ring" aria-hidden />
                  )}
                  <span>
                    {t(`forestPrep.${c.key}`)}
                    <span className="sr-only">
                      {", "}
                      {c.done
                        ? t("forestPrep.checkStateDone")
                        : failed
                          ? t("forestPrep.checkStateWarn")
                          : t("forestPrep.checkStatePending")}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* ---- The one decision left, and the one action ---- */}
        <section
          className="card ol-setup oc-rise"
          style={{ "--i": 1 } as CSSProperties}
          aria-labelledby="ol-setup-title"
        >
          <h2 className="ol-setup-title" id="ol-setup-title">
            {t("forestPrep.beforeTitle")}
          </h2>
          {interview.id ? (
            <InterviewLanguagePicker interviewId={interview.id} initial={interview.language} />
          ) : null}

          <div className="ol-start">
            <Link href={nextHref} className="btn btn-primary btn-lg ol-cta">
              {t("forestPrep.continue")}
              <span className="icon-flip" aria-hidden>
                <ArrowIcon size={18} />
              </span>
            </Link>
            <p className="ol-start-note">{t("forestPrep.lobbyFooterNote")}</p>
            <Link href="/student" className="ol-back">
              {t("forestPrep.toDashboard")}
            </Link>
          </div>
        </section>
      </div>

      {/* ---- Good to know ---- */}
      <section
        className="card ol-tips oc-rise"
        style={{ "--i": 2 } as CSSProperties}
        aria-labelledby="ol-tips-title"
      >
        <h2 className="ol-tips-title" id="ol-tips-title">
          {t("forestPrep.tipsTitle")}
        </h2>
        <ul className="ol-tips-list">
          {tips.map((tip) => (
            <li key={tip.title} className="ol-tip">
              <span className="ol-tip-icon" aria-hidden>
                {tip.icon}
              </span>
              <span className="ol-tip-text">
                <span className="ol-tip-title">{t(`forestPrep.${tip.title}`)}</span>
                <span className="ol-tip-body">{t(`forestPrep.${tip.body}`)}</span>
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
