import { cn } from "@/lib/utils";

interface CheckBadgeProps {
  /** Pixel size of the round badge (16 / 20 / 28 / 44 / 64 are the steps). */
  size?: number;
  className?: string;
  /** Accessible name; without it the badge is decorative. */
  title?: string;
}

/**
 * The yellow check from the Podtask icon (DESIGN.md §3): a yellow disc with a
 * navy check. Every "done" moment uses it: submitted, ready, a finished step,
 * an answered question, feedback ready.
 */
export function CheckBadge({ size = 20, className, title }: CheckBadgeProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={cn("check-badge", className)}
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      focusable="false"
    >
      {title ? <title>{title}</title> : null}
      <circle cx="12" cy="12" r="12" fill="var(--sun-hex, #F8C163)" />
      <path
        d="M6.3 11.6l3.6 3.7 7.6-7.7"
        fill="none"
        stroke="var(--navy-hex, #203B50)"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
