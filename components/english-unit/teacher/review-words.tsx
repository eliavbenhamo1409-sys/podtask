"use client";

/**
 * The words of the review screens: the codes the engine writes (why an
 * answer waits, what the assessment could not establish, the official zero
 * conditions, the criteria) said for a teacher, and numbers and times as she
 * reads them. A code without words of its own is still said, as itself: a
 * flag is never dropped from the screen.
 */
import { useFormatter, useTranslations } from "next-intl";
import type { ResponseKey, SessionKind } from "@/lib/english-unit/types";

/** Coded lists that may carry a criterion or a condition after a colon ("evaluators_disagree:delivery"). */
type CodedArea = "flag" | "note" | "qualityReason" | "secondReason";

export function useReviewWords() {
  const t = useTranslations("euTeacher.review");
  const format = useFormatter();

  const criterion = (key: string): string => (t.has(`criterion.${key}.name`) ? t(`criterion.${key}.name`) : key);
  const zero = (key: string): string => (t.has(`zero.${key}`) ? t(`zero.${key}`) : key);

  return {
    criterion,
    criterionMeans: (key: string): string | null => (t.has(`criterion.${key}.means`) ? t(`criterion.${key}.means`) : null),
    zero,
    coded(area: CodedArea, code: string): string {
      const colon = code.indexOf(":");
      if (colon > 0) {
        const head = code.slice(0, colon);
        const tail = code.slice(colon + 1);
        if (t.has(`${area}.${head}`)) return t(`${area}.${head}`, { criterion: criterion(tail), condition: zero(tail) });
      }
      if (t.has(`${area}.${code}`)) return t(`${area}.${code}`);
      return t(`${area}.other`, { code });
    },
    reason: (code: string): string => (t.has(`reason.${code}`) ? t(`reason.${code}`) : t("reason.other")),
    response: (key: ResponseKey): string => t(`response.${key}`),
    kind: (kind: SessionKind): string => (t.has(`kind.${kind}`) ? t(`kind.${kind}`) : kind),
    /** A grade or a score as the engine keeps it, to two decimals at most ("88.38", "75", "62.5"). */
    precise: (value: number): string => format.number(value, { maximumFractionDigits: 2 }),
    /** A day and an hour, on the schools' clock. */
    moment: (iso: string): string => format.dateTime(new Date(iso), { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jerusalem" }),
    /** Seconds as a player shows them: 1:05. */
    clock: (seconds: number): string => {
      const whole = Math.max(0, Math.floor(seconds));
      return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
    },
    /** A share 0..1 as a whole percent. */
    percent: (share: number): number => Math.round(share * 100),
  };
}

export type ReviewWords = ReturnType<typeof useReviewWords>;
