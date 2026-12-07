import type { ReactNode } from "react";
import type { EuPrefetched } from "@/lib/english-unit/client/transport";

export function TeacherShell({ children }: { children: ReactNode; whoami: Promise<EuPrefetched<"account.whoami">> }) {
  return <main>{children}</main>;
}
