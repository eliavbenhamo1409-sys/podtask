import { setRequestLocale, getTranslations } from "next-intl/server";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Link, redirect } from "@/lib/i18n/navigation";
import { StudentAppShell } from "@/components/student/student-app-shell";
import { Badge, Chip } from "@/components/podtask/chip";
import { Eyebrow } from "@/components/podtask/eyebrow";
import { GlowOrb } from "@/components/podtask/glow-orb";
import { Waveform } from "@/components/podtask/waveform";
import {
  MicIcon,
  QuestionIcon,
  SparkIcon,
} from "@/components/podtask/icons";
import { getSubmissionLobby } from "@/lib/student/student-service-server";
import { InterviewLanguagePicker } from "./interview-language-picker";
import { getSkin, getTheme } from "@/lib/theme/server";
import { ForestLobby } from "./forest-lobby";
import { OceanLobby } from "./ocean-lobby";

interface LobbyPageProps {
  params: Promise<{ locale: string; submissionId: string }>;
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string; submissionId: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale });
  return { title: t("screens.lobby") };
}

export default async function LobbyPage({ params }: LobbyPageProps) {
  const { locale, submissionId } = await params;
  setRequestLocale(locale);
  // Ocean: this step is part of the one-screen prep page.
  if ((await getSkin()) === "ocean") {
    redirect({ href: `/student/submissions/${submissionId}/prepare`, locale });
  }
  const t = await getTranslations();
  const lobby = await getSubmissionLobby(submissionId);
  if (!lobby) notFound();

  const tips = [
    { titleKey: "lobby.tip1Title", bodyKey: "lobby.tip1Body" },
    { titleKey: "lobby.tip2Title", bodyKey: "lobby.tip2Body" },
    { titleKey: "lobby.tip3Title", bodyKey: "lobby.tip3Body" },
  ];

  // Prefer the real interview plan, then the assignment's own topics, and
  // only fall back to the demo strings when neither is available.
  const planTopics = Array.from(
    new Set(lobby.interview.questions.map((q) => q.topic).filter(Boolean)),
  );
  const topics =
    planTopics.length > 0
      ? planTopics
      : lobby.assignment.topics.length > 0
        ? lobby.assignment.topics
        : [
            t("lobby.topic1"),
            t("lobby.topic2"),
            t("lobby.topic3"),
            t("lobby.topic4"),
          ];
  const estMinutes = lobby.assignment.estimatedInterviewMinutes;
  // The integrity notice comes before the mic / camera check when the
  // assignment asks for it (the default); demo assignments show it too.
  const requireConsent = lobby.assignment.integrity?.requireConsent ?? true;
  const nextHref = requireConsent
    ? `/student/submissions/${submissionId}/consent`
    : `/student/submissions/${submissionId}/mic-test`;

  if ((await getTheme()) === "forest") {
    const Lobby = (await getSkin()) === "ocean" ? OceanLobby : ForestLobby;
    return (
      <StudentAppShell blobsVariant="studio">
        <Lobby
          locale={locale}
          submission={lobby.submission}
          assignment={lobby.assignment}
          interview={lobby.interview}
          topics={planTopics.length > 0 ? planTopics : lobby.assignment.topics}
          nextHref={nextHref}
        />
      </StudentAppShell>
    );
  }

  return (
    <StudentAppShell blobsVariant="studio">
      <div className="page">
        <div className="row" style={{ gap: 12 }}>
          <Badge variant="cyan" showDot>
            {t("status.studioReady")}
          </Badge>
        </div>
        <h1 className="display" style={{ marginTop: 16 }}>
          {t("lobby.title")}
        </h1>
        <p className="subtitle" style={{ maxWidth: 580 }}>
          {t("lobby.subtitle")}
        </p>

        <div className="grid-split-even" style={{ marginTop: 40 }}>
          <div
            className="card-hero card-pad"
            style={{ padding: 36, position: "relative", overflow: "hidden" }}
          >
            <div className="between">
              <Eyebrow icon={<MicIcon size={14} />}>
                {t("lobby.podcastInterview")}
              </Eyebrow>
              <Chip variant="cyan">
                {estMinutes
                  ? t("lobby.estTimeMinutes", { minutes: estMinutes })
                  : t("lobby.estTime")}
              </Chip>
            </div>

            <div
              className="row"
              style={{ gap: 24, marginTop: 32, alignItems: "center" }}
            >
              <div style={{ position: "relative" }}>
                <GlowOrb size={120} />
                <div
                  style={{
                    position: "absolute",
                    bottom: -4,
                    insetInlineStart: -4,
                    width: 32,
                    height: 32,
                    borderRadius: "50%",
                    background: "white",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    boxShadow: "0 4px 12px rgba(14,165,233,0.3)",
                    color: "rgb(var(--cyan))",
                  }}
                >
                  <SparkIcon size={16} />
                </div>
              </div>
              <div style={{ flex: 1 }}>
                <div
                  style={{
                    fontSize: 12,
                    fontWeight: 700,
                    color: "rgb(var(--cyan))",
                    letterSpacing: "0.18em",
                  }}
                >
                  {t("lobby.yourHost")}
                </div>
                <div
                  style={{
                    fontSize: 24,
                    fontWeight: 800,
                    letterSpacing: "-0.02em",
                    marginTop: 4,
                  }}
                >
                  {t("lobby.hostName")}
                </div>
                <div
                  className="text-muted"
                  style={{ fontSize: 14, marginTop: 2 }}
                >
                  {t("lobby.hostBio")}
                </div>
                <div style={{ marginTop: 16 }}>
                  <Waveform />
                </div>
              </div>
            </div>

            <div
              style={{
                height: 1,
                background: "rgba(230,238,247,0.7)",
                margin: "28px 0",
              }}
            />

            <div
              style={{
                fontSize: 13,
                fontWeight: 700,
                letterSpacing: "0.14em",
                color: "rgb(var(--ink-2))",
              }}
            >
              {t("lobby.weWillTalk")}
            </div>
            <div
              className="row"
              style={{ gap: 8, marginTop: 16, flexWrap: "wrap" }}
            >
              {topics.map((topic) => (
                <Chip key={topic} variant="cyan">
                  {topic}
                </Chip>
              ))}
            </div>

            {lobby.interview.id ? (
              <InterviewLanguagePicker
                interviewId={lobby.interview.id}
                initial={lobby.interview.language}
              />
            ) : null}

            <div style={{ marginTop: 32 }}>
              <Link href={nextHref} className="btn btn-primary btn-lg" style={{ width: "100%" }}>
                  <MicIcon size={18} /> {t("lobby.testMicAndStart")}
                </Link>
              <div
                className="text-muted"
                style={{ fontSize: 12, textAlign: "center", marginTop: 16 }}
              >
                {t("lobby.stopAnytime")}
              </div>
            </div>
          </div>

          <div>
            <div className="card card-pad" style={{ padding: 32 }}>
              <Eyebrow icon={<SparkIcon size={14} />}>
                {t("lobby.beforeYouStart")}
              </Eyebrow>
              <div className="flex-col" style={{ gap: 16, marginTop: 16 }}>
                {tips.map((tip, i) => (
                  <div
                    key={tip.titleKey}
                    className="row"
                    style={{ gap: 16, alignItems: "flex-start" }}
                  >
                    <div
                      style={{
                        width: 32,
                        height: 32,
                        borderRadius: 10,
                        background:
                          i === 0
                            ? "rgba(125,211,252,0.18)"
                            : i === 1
                              ? "rgba(253,164,175,0.22)"
                              : "rgba(186,230,253,0.4)",
                        color:
                          i === 1
                            ? "rgb(var(--pink-deep))"
                            : "rgb(var(--cyan))",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        fontSize: 13,
                        fontWeight: 800,
                        flexShrink: 0,
                      }}
                    >
                      {i + 1}
                    </div>
                    <div>
                      <div style={{ fontWeight: 800, fontSize: 15 }}>
                        {t(tip.titleKey)}
                      </div>
                      <div
                        className="text-muted"
                        style={{ fontSize: 13, lineHeight: 1.5, marginTop: 2 }}
                      >
                        {t(tip.bodyKey)}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div
              className="card"
              style={{
                marginTop: 24,
                padding: 24,
                background: "rgba(255,241,245,0.6)",
                boxShadow: "none",
                borderRadius: 24,
              }}
            >
              <div className="row" style={{ gap: 12 }}>
                <div
                  style={{
                    width: 36,
                    height: 36,
                    borderRadius: 12,
                    background: "rgba(253,164,175,0.3)",
                    color: "rgb(var(--pink-deep))",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <QuestionIcon size={18} />
                </div>
                <div>
                  <div style={{ fontWeight: 800, fontSize: 14 }}>
                    {t("lobby.stuckTitle")}
                  </div>
                  <div
                    className="text-muted"
                    style={{ fontSize: 13, marginTop: 4, lineHeight: 1.5 }}
                  >
                    {t("lobby.stuckBody")}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </StudentAppShell>
  );
}
