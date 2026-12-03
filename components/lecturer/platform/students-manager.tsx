"use client";

/**
 * "My students" (spec §12): linked students, invitation links (optionally
 * bound to one e-mail, expiring, limited uses, revocable) and ending a link
 * without deleting anyone or touching past assessments.
 */
import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "@/lib/i18n/navigation";
import { MOCK_MODE } from "@/lib/env";
import { createInvitation, endLink, revokeInvitation } from "@/lib/lecturer/platform-client";
import type { Invitation, LinkedStudent } from "@/lib/lecturer/platform-types";
import s from "./workspace.module.css";

function fmtDate(iso: string | null, locale: string): string {
  if (!iso) return "";
  try {
    return new Intl.DateTimeFormat(locale === "he" ? "he-IL" : "en-GB", { day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(iso));
  } catch {
    return iso.slice(0, 10);
  }
}

export function StudentsManager({ students, invitations, canInvite }: { students: LinkedStudent[]; invitations: Invitation[]; canInvite: boolean }) {
  const t = useTranslations("platformLecturer.students");
  const te = useTranslations("platformLecturer.errors");
  const locale = useLocale();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [days, setDays] = useState(14);
  const [maxUses, setMaxUses] = useState(1);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<{ url: string; expiresAt: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const active = students.filter((x) => x.status === "active");
  const ended = students.filter((x) => x.status === "ended");
  const openInvites = invitations.filter((i) => i.open);

  async function invite() {
    setError(null);
    setBusy("invite");
    const r = await createInvitation({ email, days, maxUses: email.trim() ? 1 : maxUses, note: "" });
    setBusy(null);
    if (!r.ok) {
      setError(te.has(r.error.code) ? te(r.error.code) : te("unexpected_error"));
      return;
    }
    setCreated({ url: `${window.location.origin}/${locale}/invite/${encodeURIComponent(r.data.token)}`, expiresAt: r.data.expiresAt });
    setCopied(false);
    setEmail("");
    if (!MOCK_MODE) router.refresh();
  }

  async function copy() {
    if (!created) return;
    try {
      await navigator.clipboard.writeText(created.url);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  async function revoke(id: string) {
    setBusy(id);
    const r = await revokeInvitation(id);
    setBusy(null);
    if (!r.ok) setError(te.has(r.error.code) ? te(r.error.code) : te("unexpected_error"));
    else router.refresh();
  }

  async function unlink(st: LinkedStudent) {
    const reason = window.prompt(t("endConfirm", { name: st.fullName }), "");
    if (reason === null) return;
    setBusy(st.linkId);
    const r = await endLink(st.linkId, reason);
    setBusy(null);
    if (!r.ok) setError(te.has(r.error.code) ? te(r.error.code) : te("unexpected_error"));
    else router.refresh();
  }

  return (
    <div className={s.stack}>
      <section className={s.card} aria-labelledby="st-invite">
        <h2 id="st-invite" className={s.cardTitle}>{t("inviteTitle")}</h2>
        <p className={s.cardHint}>{canInvite ? t("inviteHint") : t("inviteLocked")}</p>
        {canInvite ? (
          <div className={s.stack} style={{ marginTop: 16 }}>
            <div className={s.grid3}>
              <label className={s.field}>
                <span className={s.label}>
                  {t("inviteEmail")}
                  <span className={s.optional}>{t("optional")}</span>
                </span>
                <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" />
                <span className={s.hint}>{t("inviteEmailHint")}</span>
              </label>
              <label className={s.field}>
                <span className={s.label}>{t("inviteDays")}</span>
                <select className="input" value={days} onChange={(e) => setDays(Number(e.target.value))}>
                  {[3, 7, 14, 30, 60].map((d) => (
                    <option key={d} value={d}>{t("daysN", { n: d })}</option>
                  ))}
                </select>
              </label>
              <label className={s.field}>
                <span className={s.label}>{t("inviteUses")}</span>
                <select className="input" value={email.trim() ? 1 : maxUses} disabled={Boolean(email.trim())} onChange={(e) => setMaxUses(Number(e.target.value))}>
                  {[1, 5, 30, 100].map((n) => (
                    <option key={n} value={n}>{n === 1 ? t("usesOne") : t("usesN", { n })}</option>
                  ))}
                </select>
              </label>
            </div>
            <div className={s.row}>
              <button type="button" className="btn btn-primary" disabled={busy !== null} onClick={() => void invite()}>
                {busy === "invite" ? t("creating") : t("createInvite")}
              </button>
              {error ? <span className={s.error} role="alert">{error}</span> : null}
            </div>
            {created ? (
              <div className={s.banner} role="status">
                <div style={{ display: "grid", gap: 8, width: "100%" }}>
                  <div className={s.bannerTitle}>{t("inviteReady")}</div>
                  <input className="input" readOnly value={created.url} onFocus={(e) => e.currentTarget.select()} aria-label={t("inviteLink")} />
                  <div className={s.row}>
                    <button type="button" className="btn btn-secondary" onClick={() => void copy()}>
                      {copied ? t("copied") : t("copy")}
                    </button>
                    <span className={s.hint}>{t("inviteOnce", { date: fmtDate(created.expiresAt, locale) })}</span>
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </section>

      <section className={s.card} aria-labelledby="st-linked">
        <h2 id="st-linked" className={s.cardTitle}>{t("linkedTitle", { n: active.length })}</h2>
        <p className={s.cardHint}>{t("linkedHint")}</p>
        {active.length === 0 ? (
          <div className={s.empty} style={{ marginTop: 14 }}>{t("noneLinked")}</div>
        ) : (
          <ul className={s.list} style={{ marginTop: 14 }}>
            {active.map((st) => (
              <li key={st.linkId} className={s.listItem}>
                <span className={s.listMain}>
                  <span className={s.listName}>{st.fullName}</span>
                  <span className={s.meta}>
                    {st.username ?? st.email} · {t(`source_${st.source}`)} · {t("since", { date: fmtDate(st.createdAt, locale) })} · {t("workCount", { submitted: st.submissions, completed: st.completed })}
                  </span>
                </span>
                <button type="button" className={s.linkButton} disabled={busy !== null} onClick={() => void unlink(st)}>
                  {t("end")}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {openInvites.length ? (
        <section className={s.card} aria-labelledby="st-open">
          <h2 id="st-open" className={s.cardTitle}>{t("openTitle")}</h2>
          <ul className={s.list} style={{ marginTop: 14 }}>
            {openInvites.map((inv) => (
              <li key={inv.id} className={s.listItem}>
                <span className={s.listMain}>
                  <span className={s.listName}>{inv.email ?? t("anyStudent")}</span>
                  <span className={s.meta}>
                    {t("usedOf", { used: inv.useCount, max: inv.maxUses })} · {t("until", { date: fmtDate(inv.expiresAt, locale) })}
                  </span>
                </span>
                <button type="button" className={s.linkButton} disabled={busy !== null} onClick={() => void revoke(inv.id)}>
                  {t("revoke")}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {ended.length ? (
        <section className={s.card} aria-labelledby="st-ended">
          <h2 id="st-ended" className={s.cardTitle}>{t("endedTitle")}</h2>
          <p className={s.cardHint}>{t("endedHint")}</p>
          <ul className={s.list} style={{ marginTop: 14 }}>
            {ended.map((st) => (
              <li key={st.linkId} className={s.listItem}>
                <span className={s.listMain}>
                  <span className={s.listName}>{st.fullName}</span>
                  <span className={s.meta}>{t("endedOn", { date: fmtDate(st.endedAt, locale) })}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
