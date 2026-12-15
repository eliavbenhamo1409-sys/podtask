"use client";

/**
 * A session in a teacher's words: what it was, how it ended, and its result
 * as the server read it (`views/shared.ts`, the rules of the student's own
 * history). A result is never a bare number: a score says whether it is the
 * system's draft or was reviewed by a teacher, a session without one says
 * why (answers still waiting, learning, no score for this kind), and a code
 * without words of its own is still said, as itself.
 */
import { useFormatter, useTranslations } from "next-intl";
import type { ExamPart, ResponseResult, SessionKind, SessionMode, SessionSummaryView } from "@/lib/english-unit/types";

export type ResultTone = "draft" | "reviewed" | "none";

export function useSessionWords() {
  const t = useTranslations("euTeacher.sessions");
  const format = useFormatter();
  const precise = (value: number): string => format.number(value, { maximumFractionDigits: 2 });

  return {
    precise,
    /** "Part B · practice", "Focused practice · learning", "Full simulation". */
    what(session: { kind: SessionKind; mode: SessionMode; part: ExamPart | null }): string {
      if (session.kind === "simulation") return t("what.simulation");
      if (session.kind === "intro") return t("what.intro");
      const subject = session.kind === "part" && session.part ? t("what.part", { part: session.part }) : t("what.focus");
      return t("what.withMode", { subject, mode: t(`mode.${session.mode}`) });
    },
    /** How it ended when not as planned; null for a session that was completed. */
    status(status: SessionSummaryView["status"]): string | null {
      if (status === "completed") return null;
      return t.has(`status.${status}`) ? t(`status.${status}`) : status;
    },
    /** A list row's result: a score with its standing, or why there is none. */
    result(summary: Pick<SessionSummaryView, "result" | "waiting">): { score: string | null; label: string; tone: ResultTone } {
      const result = summary.result;
      if (!result) return { score: null, label: t("result.learning"), tone: "none" };
      if (result.kind === "not_eligible") return { score: null, label: t("result.notEligible"), tone: "none" };
      const tone: ResultTone = result.standing === "teacher_reviewed" ? "reviewed" : "draft";
      if (result.display !== null) return { score: t("result.outOf100", { score: result.display }), label: t(`result.${tone}`), tone };
      if (summary.waiting > 0) return { score: null, label: t("result.waiting", { count: summary.waiting }), tone: "none" };
      // Several answers, each with its own score, and no total: the points they were given.
      return { score: t("result.points", { points: precise(result.assessed_points), outOf: precise(result.assessed_out_of) }), label: t(`result.${tone}`), tone };
    },
    /** Why a simulation has no total. */
    withheld(code: string): string {
      return t.has(`withheld.${code}`) ? t(`withheld.${code}`) : t("withheld.other", { code });
    },
    /** One answer's state; null status: a session whose mode is never assessed. */
    answerState(status: ResponseResult["status"] | null): string {
      if (status === null) return t("answer.state.learning");
      return t.has(`answer.state.${status}`) ? t(`answer.state.${status}`) : status;
    },
    /** Where an answer's score in force comes from. */
    answerSource(result: Pick<ResponseResult, "source" | "reviewed" | "returned"> | null): string {
      if (!result) return t("answer.source.none");
      if (result.returned) return t("answer.source.returned");
      if (result.source === "teacher") return t("answer.source.teacher");
      if (result.source === "evaluation") return t(result.reviewed ? "answer.source.approved" : "answer.source.draft");
      return t("answer.source.none");
    },
  };
}

export type SessionWords = ReturnType<typeof useSessionWords>;
