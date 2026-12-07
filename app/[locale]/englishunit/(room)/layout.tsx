import type { ReactNode } from "react";
import { setRequestLocale } from "next-intl/server";
import { EuMessages } from "@/lib/english-unit/server/messages";
import { RoomShell } from "@/components/english-unit/shell/room-shell";

export default async function RoomLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <EuMessages locale={locale} areas={["shell", "session", "device", "legal"]}>
      <RoomShell>{children}</RoomShell>
    </EuMessages>
  );
}
