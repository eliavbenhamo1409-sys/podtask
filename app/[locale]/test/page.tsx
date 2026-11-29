import { setRequestLocale } from "next-intl/server";
import { VoiceEngineSwitch } from "./voice-engine-switch";

interface TestPageProps {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ off?: string }>;
}

/**
 * podtask.org/test: the entrance to the GPT-Live experiment on the main
 * domain. Opening it switches THIS browser to the Live voice engine (stored
 * per browser) and continues to the student area; `/test?off` switches it
 * back. Everyone who never opens it keeps the Realtime engine. See
 * `lib/realtime/voice-adapter.ts` and ARCHITECTURE.md §10.
 */
export default async function TestPage({ params, searchParams }: TestPageProps) {
  const { locale } = await params;
  const { off } = await searchParams;
  setRequestLocale(locale);
  return <VoiceEngineSwitch engine={off !== undefined ? "realtime" : "live"} />;
}
