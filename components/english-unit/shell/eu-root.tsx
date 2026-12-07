import type { ReactNode } from "react";

/** The root of the English Unit: carries the unit's design tokens. */
export function EuRoot({ children }: { children: ReactNode }) {
  return <div data-eu-root>{children}</div>;
}
