import type { ReactNode } from "react";

export function RoomShell({ children }: { children: ReactNode }) {
  return <main>{children}</main>;
}
