import type { ReactNode } from "react";
import { setRequestLocale } from "next-intl/server";
import { EuMessages } from "@/lib/english-unit/server/messages";
import { PublicShell } from "@/components/english-unit/shell/public-shell";

export default async function PublicLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <EuMessages locale={locale} areas={["shell", "legal"]}>
      <PublicShell>{children}</PublicShell>
    </EuMessages>
  );
}
