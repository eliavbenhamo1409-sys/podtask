"use client";

import type { CSSProperties } from "react";
import { useTranslations } from "next-intl";
import { StudentAppShell } from "@/components/student/student-app-shell";
import { JourneySteps } from "@/components/student/journey-steps";
import { NeuralMind, type MindState } from "@/components/podtask/neural-mind";
import { CheckBadge } from "@/components/podtask/check-badge";
import { AlertIcon, FileTextIcon } from "@/components/podtask/icons";
import { formatBytes } from "@/lib/utils";
import type { SubmissionStatus } from "@/lib/student/status";

const ROWS = ["s1", "s2", "s3", "s4"] as const;
const NEXT = [1, 2, 3] as const;

interface OceanProcessingProps {
  status: SubmissionStatus;
  stepIdx: number;
  errored: boolean;
  doc: { name: string; size: number } | null;
}

/**
 * Ocean skin (DESIGN.md §6): Aria reading the work. A navy stage with the
 * neural mind thinking, the preparation steps (yellow check when finished)
 * and a calm note that the student does not have to wait here; below it,
 * what follows once the questions exist. Presentation only: every value comes
 * from ProcessingClient, which owns the subscription and the redirect.
 */
export function OceanProcessing({ status, stepIdx, errored, doc }: OceanProcessingProps) {
  const tf = useTranslations("forestJourney.processing");
  const to = useTranslations("ocean.journey.processing");
  const ready = status === "interview_ready";
  // 0..2 = that row is in progress; 3+ (interview_ready or later) = all done.
  const allDone = ready || stepIdx >= 3;
  const rowState = (i: number) =>
    allDone || i < stepIdx ? "done" : i === stepIdx ? "active" : "pending";
  const activeKey = allDone ? null : ROWS[Math.max(0, stepIdx)];
  const mind: MindState = errored ? "idle" : ready ? "speaking" : "thinking";

  return (
    <StudentAppShell blobsVariant="studio">
      <div className="page oj-proc">
        <div className="oj-proc-top">
          <JourneySteps stage="prepare" className="jr-stepper" />
        </div>

        <section
          className="oj-proc-hero oc-rise"
          data-state={errored ? "failed" : ready ? "ready" : "working"}
          aria-labelledby="oj-proc-title"
        >
          <div className="oj-proc-main">
            <div className="oj-proc-text">
              <span className="oj-proc-pill">
                {doc ? (
                  <>
                    <FileTextIcon size={16} aria-hidden />
                    <bdi className="oj-proc-doc">{doc.name}</bdi>
                    {doc.size > 0 ? (
                      <span className="oj-proc-size mono">
                        <span aria-hidden>· </span>
                        <bdi>{formatBytes(doc.size)}</bdi>
                      </span>
                    ) : null}
                  </>
                ) : (
                  <>
                    <span className="oj-live" aria-hidden />
                    {tf("listTitle")}
                  </>
                )}
              </span>
              <h1 id="oj-proc-title" className="oj-proc-title">
                {errored ? tf("errorTitle") : ready ? to("readyTitle") : tf("title")}
              </h1>
              <p className="oj-proc-lead">
                {errored ? tf("errorBody") : ready ? to("readyLead") : tf("subtitle")}
              </p>

              {errored ? (
                <div className="oj-proc-error" role="alert">
                  <AlertIcon size={20} aria-hidden />
                  <span>{tf("errorRow")}</span>
                  <button
                    type="button"
                    className="btn btn-on-navy"
                    onClick={() => location.reload()}
                  >
                    {tf("tryAgain")}
                  </button>
                </div>
              ) : (
                <div className="oj-proc-note" data-ready={ready ? "true" : undefined} aria-live="polite">
                  {ready ? (
                    <>
                      <CheckBadge size={20} />
                      <span>{tf("ready")}</span>
                    </>
                  ) : (
                    <>
                      {activeKey && <span className="sr-only">{tf(activeKey)}. </span>}
                      <span>{to("leave")}</span>
                    </>
                  )}
                </div>
              )}
            </div>

            <div className="oj-proc-mind">
              <NeuralMind state={mind} tone="night" />
            </div>
          </div>

          {errored ? null : (
            <ol className="oj-proc-steps" aria-label={tf("listTitle")}>
              {ROWS.map((key, i) => {
                const state = rowState(i);
                return (
                  <li
                    key={key}
                    className="oj-proc-step"
                    data-state={state}
                    aria-current={state === "active" ? "step" : undefined}
                  >
                    <span className="oj-proc-mark" aria-hidden>
                      {state === "done" ? <CheckBadge size={24} /> : null}
                    </span>
                    <span className="oj-proc-label">{tf(key)}</span>
                    <span className="sr-only">
                      {tf(
                        state === "done"
                          ? "stateDone"
                          : state === "active"
                            ? "stateActive"
                            : "statePending",
                      )}
                    </span>
                  </li>
                );
              })}
            </ol>
          )}
        </section>

        {errored ? null : (
          <section
            className="oj-proc-next oc-rise"
            style={{ "--i": 2 } as CSSProperties}
            aria-labelledby="oj-proc-next-title"
          >
            <div className="oj-proc-next-head">
              <h2 id="oj-proc-next-title" className="oj-h2">
                {tf("nextTitle")}
              </h2>
              <p className="oj-muted">{tf("nextSubtitle")}</p>
            </div>
            <ol className="oj-proc-next-list">
              {NEXT.map((n) => (
                <li key={n}>
                  <span className="oj-num" aria-hidden>
                    {n}
                  </span>
                  <div>
                    <div className="oj-num-title">{tf(`n${n}Title`)}</div>
                    <p>{tf(`n${n}Body`)}</p>
                  </div>
                </li>
              ))}
            </ol>
          </section>
        )}
      </div>
    </StudentAppShell>
  );
}
