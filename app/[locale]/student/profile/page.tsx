import type { CSSProperties } from "react";
import { setRequestLocale, getTranslations } from "next-intl/server";
import type { Metadata } from "next";
import { StudentAppShell } from "@/components/student/student-app-shell";
import { Eyebrow } from "@/components/podtask/eyebrow";
import { getStudentProfile } from "@/lib/student/student-service-server";
import { LogoutButton } from "@/components/student/logout-button";
import { accountLabel, isUsernameEmail } from "@/lib/auth/username";
import { ThemeChooser } from "@/components/student/theme-chooser";
import { LogoutIcon } from "@/components/podtask/icons";
import { getSkin, getTheme } from "@/lib/theme/server";
import { MyLecturersCard } from "@/components/student/platform/my-lecturers-card";

interface ProfilePageProps {
  params: Promise<{ locale: string }>;
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale });
  return { title: t("screens.profile") };
}

export default async function ProfilePage({ params }: ProfilePageProps) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations();
  const profile = await getStudentProfile();
  // Username accounts sign in with a synthetic auth e-mail; show the username.
  const account = accountLabel(profile.email);

  const fields = [
    { label: t("profile.fullName"), value: profile.fullName },
    {
      label: isUsernameEmail(profile.email) ? t("profile.username") : t("profile.email"),
      value: account,
    },
    { label: t("profile.institution"), value: profile.institutionName },
    {
      label: t("profile.language"),
      value: profile.locale === "he" ? "עברית" : "English",
    },
  ];

  if ((await getSkin()) === "ocean") {
    // Ocean: one identity, so no theme card (ThemeChooser hides itself). A
    // calm account card and a quiet way out. Styles: ocean/student.css (.os-*).
    return (
      <StudentAppShell>
        <div className="page os os-profile">
          <header className="os-head oc-rise">
            <h1 className="os-title">{t("forestHome.profile.title")}</h1>
            <p className="os-sub">{t("ocean.student.profile.subtitle")}</p>
          </header>

          <div className="os-grid">
            <section
              className="os-card os-id-card oc-rise"
              style={{ "--i": 1 } as CSSProperties}
              aria-labelledby="os-profile-details"
            >
              <h2 id="os-profile-details" className="os-card-title">
                {t("forestHome.profile.details")}
              </h2>
              <div className="os-id">
                <span className="avatar os-id-avatar" aria-hidden>
                  {profile.avatarInitial}
                </span>
                <div className="os-id-text">
                  <div className="os-id-name">
                    <bdi>{profile.fullName}</bdi>
                  </div>
                  <div className="os-id-account mono">
                    <bdi>{account}</bdi>
                  </div>
                </div>
              </div>
              {/* Name and account already head the card; the list adds the rest. */}
              <dl className="os-dl">
                {[
                  { label: t("profile.institution"), value: profile.institutionName },
                  {
                    label: t("profile.language"),
                    value: profile.locale === "he" ? "עברית" : "English",
                  },
                ].map((f) => (
                  <div key={f.label} className="os-dl-row">
                    <dt>{f.label}</dt>
                    <dd>
                      <bdi>{f.value}</bdi>
                    </dd>
                  </div>
                ))}
              </dl>
            </section>

            <aside className="os-side">
              <section
                className="os-card os-account oc-rise"
                style={{ "--i": 2 } as CSSProperties}
                aria-labelledby="os-profile-account"
              >
                <h2 id="os-profile-account" className="os-card-title">
                  {t("forestHome.profile.account")}
                </h2>
                <p className="os-card-body">{t("forestHome.profile.logoutBody")}</p>
                <LogoutButton
                  className="btn btn-quiet os-logout"
                  label={t("profile.logout")}
                  icon={<LogoutIcon size={18} aria-hidden />}
                />
              </section>
            </aside>
          </div>
          <MyLecturersCard />
        </div>
      </StudentAppShell>
    );
  }

  if ((await getTheme()) === "forest") {
    return (
      <StudentAppShell>
        <div className="page fh-profile">
          <header className="fh-head">
            <h1 className="display">{t("forestHome.profile.title")}</h1>
            <p className="subtitle">{t("forestHome.profile.subtitle")}</p>
          </header>

          <div className="fh-profile-grid">
            <section className="card fh-card" aria-labelledby="fh-profile-details">
              <h2 id="fh-profile-details" className="fh-card-title">
                {t("forestHome.profile.details")}
              </h2>
              <div className="fh-profile-id">
                <span className="avatar fh-profile-avatar" aria-hidden>
                  {profile.avatarInitial}
                </span>
                <div style={{ minWidth: 0 }}>
                  <div className="fh-profile-name">{profile.fullName}</div>
                  <div className="fh-muted">
                    <bdi>{account}</bdi>
                  </div>
                </div>
              </div>
              <dl className="fh-dl">
                {fields.map((f) => (
                  <div key={f.label} className="fh-dl-row">
                    <dt>{f.label}</dt>
                    <dd>
                      <bdi>{f.value}</bdi>
                    </dd>
                  </div>
                ))}
              </dl>
            </section>

            <div className="fh-profile-side">
              <section className="card fh-card" aria-labelledby="fh-profile-theme">
                <h2 id="fh-profile-theme" className="fh-card-title">
                  {t("theme.label")}
                </h2>
                <p className="fh-card-body">{t("forestHome.profile.themeBody")}</p>
                <ThemeChooser />
              </section>

              <section className="card fh-card" aria-labelledby="fh-profile-account">
                <h2 id="fh-profile-account" className="fh-card-title">
                  {t("forestHome.profile.account")}
                </h2>
                <p className="fh-card-body">{t("forestHome.profile.logoutBody")}</p>
                <LogoutButton
                  label={t("profile.logout")}
                  icon={<LogoutIcon size={18} aria-hidden />}
                />
              </section>
            </div>
          </div>
          <MyLecturersCard />
        </div>
      </StudentAppShell>
    );
  }

  return (
    <StudentAppShell>
      <div className="page-narrow">
        <Eyebrow showDot>{t("screens.profile")}</Eyebrow>
        <h1 className="display">{t("profile.title")}</h1>
        <p className="subtitle">{t("profile.subtitle")}</p>

        <div className="card" style={{ padding: 32, marginTop: 32 }}>
          <div className="row" style={{ gap: 16, alignItems: "center" }}>
            <div
              style={{
                width: 72,
                height: 72,
                borderRadius: "50%",
                background: "linear-gradient(135deg, #FDA4AF, #7DD3FC)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                color: "white",
                fontWeight: 800,
                fontSize: 28,
                boxShadow: "0 8px 22px rgba(14,165,233,0.2)",
              }}
            >
              {profile.avatarInitial}
            </div>
            <div>
              <div style={{ fontSize: 22, fontWeight: 800, letterSpacing: "-0.02em" }}>
                {profile.fullName}
              </div>
              <div className="text-muted" style={{ fontSize: 14 }}>
                <bdi>{account}</bdi>
              </div>
            </div>
          </div>

          <div
            style={{
              height: 1,
              background: "rgb(var(--line))",
              margin: "24px 0",
            }}
          />

          <div className="flex-col" style={{ gap: 14 }}>
            {fields.map((f) => (
              <div key={f.label} className="between" style={{ gap: 16, flexWrap: "wrap" }}>
                <div
                  className="text-muted"
                  style={{ fontSize: 12, fontWeight: 700, letterSpacing: "0.16em", textTransform: "uppercase" }}
                >
                  {f.label}
                </div>
                <div style={{ fontSize: 14, fontWeight: 600 }}>
                  <bdi>{f.value}</bdi>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="card" style={{ padding: 32, marginTop: 24 }}>
          <h2 style={{ fontSize: 18, fontWeight: 800, letterSpacing: "-0.01em", margin: 0 }}>
            {t("theme.label")}
          </h2>
          <p className="text-muted" style={{ fontSize: 14, margin: "6px 0 18px" }}>
            {t("forestHome.profile.themeBody")}
          </p>
          <ThemeChooser />
        </div>

        <MyLecturersCard />

        <div className="stack-actions" style={{ marginTop: 24 }}>
          <LogoutButton label={t("profile.logout")} />
        </div>
      </div>
    </StudentAppShell>
  );
}
