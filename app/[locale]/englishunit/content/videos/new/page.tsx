import { setRequestLocale } from "next-intl/server";
import { NewClipScreen } from "@/components/english-unit/content/video-new";

/** Adding a clip to the library: its YouTube address, title, channel and name. It is saved as a draft. */
export default async function NewClipPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <NewClipScreen />;
}
