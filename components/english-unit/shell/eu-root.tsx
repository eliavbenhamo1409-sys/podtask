import type { ReactNode } from "react";
import tokens from "@/components/english-unit/ui/tokens.module.css";

/**
 * The root of the English Unit. It carries the unit's design tokens, so the
 * unit looks the same whatever skin the rest of the app is in, and nothing
 * of it reaches any other screen.
 */
export function EuRoot({ children }: { children: ReactNode }) {
  return (
    <div data-eu-root className={tokens.root}>
      {children}
    </div>
  );
}
