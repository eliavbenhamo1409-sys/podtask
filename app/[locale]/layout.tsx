import "../../styles/globals.css";
import "../../styles/themes/switcher.css";
import "../../styles/themes/forest/base.css";
import "../../styles/themes/forest/student-home.css";
import "../../styles/themes/forest/journey.css";
import "../../styles/themes/forest/prep.css";
import "../../styles/themes/forest/room.css";
import "../../styles/themes/forest/report.css";
import "../../styles/themes/forest/lecturer.css";
import "../../styles/themes/forest/auth.css";
// Ocean skin (DESIGN.md): loaded after forest, every rule under [data-skin="ocean"].
import "../../styles/themes/ocean/base.css";
import "../../styles/themes/ocean/dashboard.css";
import "../../styles/themes/ocean/student.css";
import "../../styles/themes/ocean/journey.css";
import "../../styles/themes/ocean/prep.css";
import "../../styles/themes/ocean/prepare.css";
import "../../styles/themes/ocean/room.css";
import "../../styles/themes/ocean/report.css";
import "../../styles/themes/ocean/lecturer.css";
import "../../styles/themes/ocean/auth.css";
import { Suspense, type ReactNode } from "react";
import { NextIntlClientProvider } from "next-intl";
import { setRequestLocale, getMessages } from "next-intl/server";
import { notFound } from "next/navigation";
import { Frank_Ruhl_Libre, Heebo, IBM_Plex_Mono, Manrope } from "next/font/google";
import { routing } from "@/lib/i18n/routing";
import { localeMeta, type Locale } from "@/lib/i18n/config";
import { MotionProvider } from "@/components/providers/motion-provider";
import { ThemeProvider } from "@/components/providers/theme-provider";
import { VoiceEngineParam } from "@/components/providers/voice-engine-param";
import { getSkin, getTheme } from "@/lib/theme/server";
import { OCEAN_THEME_COLOR } from "@/lib/theme/skin";
import { NavProgress } from "@/components/podtask/nav-progress";
import { THEME_COLOR } from "@/lib/theme/config";
import type { Metadata, Viewport } from "next";

const heebo = Heebo({
  subsets: ["hebrew", "latin"],
  weight: ["400", "500", "600", "700", "800", "900"],
  variable: "--font-heebo",
  display: "swap",
});

const manrope = Manrope({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-manrope",
  display: "swap",
});

// Ocean skin only (DESIGN.md §4): dates and big numerals, and meta lines.
// Not preloaded, so browsers on the default look never download them.
const serif = Frank_Ruhl_Libre({
  subsets: ["hebrew", "latin"],
  weight: ["500", "700"],
  variable: "--font-serif",
  display: "swap",
  preload: false,
});
const mono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-mono",
  display: "swap",
  preload: false,
  // No metric fallback face: it is a local Courier that would catch the
  // Hebrew glyphs. Without it Hebrew falls through to Heebo (--font-mono-stack).
  adjustFontFallback: false,
});

// Ocean browsers get the new mark (a document with the yellow check);
// everyone else keeps the original icon.
const ICONS_DEFAULT: Metadata["icons"] = {
  icon: [
    { url: "/podtask-icon-32.png", sizes: "32x32", type: "image/png" },
    { url: "/podtask-icon-64.png", sizes: "64x64", type: "image/png" },
  ],
  apple: { url: "/podtask-icon-180.png", sizes: "180x180" },
};
const ICONS_OCEAN: Metadata["icons"] = {
  icon: [
    { url: "/podtask-mark.svg", type: "image/svg+xml" },
    { url: "/podtask-mark-32.png", sizes: "32x32", type: "image/png" },
    { url: "/podtask-mark-64.png", sizes: "64x64", type: "image/png" },
  ],
  apple: { url: "/podtask-mark-180.png", sizes: "180x180" },
};

export async function generateMetadata(): Promise<Metadata> {
  const ocean = (await getSkin()) === "ocean";
  return {
    title: { default: "Podtask", template: "%s · Podtask" },
    description: ocean
      ? "A personal space to talk through your own work with Aria, a host who wants you to succeed."
      : "AI-led podcast-style academic interview studio.",
    icons: ocean ? ICONS_OCEAN : ICONS_DEFAULT,
  };
}

export async function generateViewport(): Promise<Viewport> {
  if ((await getSkin()) === "ocean") return { themeColor: OCEAN_THEME_COLOR };
  return { themeColor: THEME_COLOR[await getTheme()] };
}

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

interface LocaleLayoutProps {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}

export default async function LocaleLayout({
  children,
  params,
}: LocaleLayoutProps) {
  const { locale } = await params;

  if (!(routing.locales as readonly string[]).includes(locale)) {
    notFound();
  }

  setRequestLocale(locale);
  const messages = await getMessages();
  const dir = localeMeta[locale as Locale].dir;
  const [theme, skin] = await Promise.all([getTheme(), getSkin()]);

  return (
    <html
      lang={locale}
      dir={dir}
      data-theme={theme}
      data-skin={skin}
      className={`${heebo.variable} ${manrope.variable} ${serif.variable} ${mono.variable}`}
      suppressHydrationWarning
    >
      <head>
        {/* The browser talks to Supabase directly (uploads, realtime session,
            transcript). Opening the TLS connection early saves ~100-150 ms
            on the first of those calls. */}
        {process.env.NEXT_PUBLIC_SUPABASE_URL ? (
          <>
            <link
              rel="preconnect"
              href={process.env.NEXT_PUBLIC_SUPABASE_URL}
              crossOrigin="anonymous"
            />
            <link rel="dns-prefetch" href={process.env.NEXT_PUBLIC_SUPABASE_URL} />
          </>
        ) : null}
      </head>
      <body>
        <NextIntlClientProvider locale={locale} messages={messages}>
          <ThemeProvider initial={theme} skin={skin}>
            <VoiceEngineParam />
            {skin === "ocean" ? (
              <Suspense fallback={null}>
                <NavProgress />
              </Suspense>
            ) : null}
            <MotionProvider>{children}</MotionProvider>
          </ThemeProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
