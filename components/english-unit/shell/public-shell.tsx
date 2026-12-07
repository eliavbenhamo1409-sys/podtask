import type { ReactNode } from "react";

export function PublicShell({ children }: { children: ReactNode }) {
  return <main>{children}</main>;
}
