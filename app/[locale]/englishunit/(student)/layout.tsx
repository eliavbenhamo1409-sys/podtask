import type { ReactNode } from "react";
import { setRequestLocale } from "next-intl/server";
import { EuMessages } from "@/lib/english-unit/server/messages";
import { euPrefetch } from "@/lib/english-unit/server/call";
import { StudentShell } from "@/components/english-unit/shell/student-shell";

export default async function StudentLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <EuMessages locale={locale} areas={["shell", "student", "legal"]}>
      <StudentShell whoami={euPrefetch("account.whoami", {})}>{children}</StudentShell>
    </EuMessages>
  );
}
