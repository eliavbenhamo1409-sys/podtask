import { setRequestLocale } from "next-intl/server";
import { euPrefetch } from "@/lib/english-unit/server/call";
import { SettingsScreen } from "@/components/english-unit/student/settings";

/** Her settings: her details, her class, what she agreed to, and her data. The view starts loading during the server's render. */
export default async function SettingsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <SettingsScreen initial={euPrefetch("student.settings_view", {})} />;
}
