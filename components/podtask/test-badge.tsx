"use client";

import { useTranslations } from "next-intl";
import { useOcean } from "@/components/providers/theme-provider";

/**
 * A small "test" tag in the top bars, so a browser in the experiment (the
 * Ocean skin + Live engine, switched on at /test) can see that it is.
 * Renders nothing for everyone else. Not a control: it only explains, on
 * hover, what is on and how to leave (/test?off).
 */
export function TestBadge({ className }: { className?: string }) {
  const ocean = useOcean();
  const t = useTranslations("ocean.testBadge");
  if (!ocean) return null;
  return (
    <span className={className ? `test-badge ${className}` : "test-badge"} title={t("title")}>
      <span className="test-badge-dot" aria-hidden />
      <span dir="ltr">{t("label")}</span>
      <span className="sr-only">{t("title")}</span>
    </span>
  );
}
