import type { ReactNode } from "react";
import { setRequestLocale } from "next-intl/server";
import { EuMessages } from "@/lib/english-unit/server/messages";
import { euPrefetch } from "@/lib/english-unit/server/call";
import { ContentShell } from "@/components/english-unit/shell/content-shell";

export default async function ContentLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    // "session": the clip page plays the clip in the room's own player, with its words.
    <EuMessages locale={locale} areas={["shell", "content", "session"]}>
      <ContentShell whoami={euPrefetch("account.whoami", {})}>{children}</ContentShell>
    </EuMessages>
  );
}
