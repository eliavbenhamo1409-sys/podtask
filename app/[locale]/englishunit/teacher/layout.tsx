import type { ReactNode } from "react";
import { setRequestLocale } from "next-intl/server";
import { EuMessages } from "@/lib/english-unit/server/messages";
import { euPrefetch } from "@/lib/english-unit/server/call";
import { TeacherShell } from "@/components/english-unit/shell/teacher-shell";

export default async function TeacherLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <EuMessages locale={locale} areas={["shell", "teacher"]}>
      <TeacherShell whoami={euPrefetch("account.whoami", {})}>{children}</TeacherShell>
    </EuMessages>
  );
}
