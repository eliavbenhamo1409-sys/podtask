"use client";

/**
 * The page a guardian opens from the link a student passes on: what the
 * approval allows and what the unit does without it, what is never done,
 * how to withdraw it, the full notice the student reads, and the decision
 * itself, asked once more before it is saved (the link works once).
 *
 * The token comes after `#` in the address, so it is in no request line,
 * server log or referrer; it is read here, in the browser, and sent only in
 * the body of the two public calls (`guardian.view`, `guardian.decide`). The server
 * gives the student's first name only, and only for a link that is (or
 * was) good.
 */
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { EuClientError } from "@/lib/english-unit/client/errors";
import { useEu, useEuQuery } from "@/lib/english-unit/client/provider";
import { guardianToken } from "@/lib/english-unit/client/routes";
import type { GuardianLinkView } from "@/lib/english-unit/types";
import { useAddressHash } from "@/components/english-unit/shell/public-shell";
import { Button, Card, Choices, Dialog, DoneMark, Field, Notice, Skeleton, TextInput, focusInView } from "@/components/english-unit/ui/ui";
import { NoticeItems } from "./notice-dialog";
import styles from "./legal.module.css";

type Decision = "granted" | "declined";
type Relation = "parent" | "legal_guardian";

function GuardianSkeleton() {
  return (
    <div className={styles.guardian} aria-busy>
      <Skeleton width="56%" height={38} />
      <Skeleton width="90%" height={20} />
      <Card className={styles.guardianCard}>
        <Skeleton width="40%" height={22} />
        <Skeleton width="100%" height={16} />
        <Skeleton width="94%" height={16} />
        <Skeleton width="80%" height={16} />
      </Card>
      <Card className={styles.guardianCard}>
        <Skeleton width="30%" height={22} />
        <Skeleton width="100%" height={48} radius={14} />
        <Skeleton width="100%" height={48} radius={14} />
      </Card>
    </div>
  );
}

/** A page that has only something to say: the link is not good, it was used, or the decision is saved. */
function Said({ title, children, done = false }: { title: string; children: ReactNode; done?: boolean }) {
  const titleRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    focusInView(titleRef.current);
  }, []);
  return (
    <section className={styles.said} aria-labelledby="eu-guardian-said">
      {done ? <DoneMark /> : null}
      <h1 className={styles.saidTitle} id="eu-guardian-said" ref={titleRef} tabIndex={-1}>
        {title}
      </h1>
      {children}
    </section>
  );
}

function DecisionForm({ token, view, who, onSaved, onGone }: { token: string; view: GuardianLinkView; who: string; onSaved(decision: Decision): void; onGone(): void }) {
  const t = useTranslations("euLegal.guardian.form");
  const ask = useTranslations("euLegal.guardian.confirm");
  const words = useTranslations("euLegal.guardian");
  const shell = useTranslations("euShell");
  const id = useId();
  const decisionId = `${id}-decision`;
  const nameId = `${id}-name`;
  const relationId = `${id}-relation`;
  const [decision, setDecision] = useState<Decision | null>(null);
  const [name, setName] = useState("");
  const [relation, setRelation] = useState<Relation | null>(null);
  const [problems, setProblems] = useState<{ decision?: boolean; name?: boolean; relation?: boolean }>({});
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const { call } = useEu();

  function focusGroup(groupId: string) {
    const group = document.getElementById(groupId);
    focusInView(group?.querySelector<HTMLInputElement>("input:checked") ?? group?.querySelector<HTMLInputElement>("input") ?? null);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const found = { decision: decision === null, name: name.trim().length < 2, relation: relation === null };
    setProblems(found);
    if (found.decision) return focusGroup(decisionId);
    if (found.name) return focusInView(document.getElementById(nameId));
    if (found.relation) return focusGroup(relationId);
    setFailed(false);
    setConfirming(true);
  }

  async function save() {
    // One at a time: the button says it is busy, and a second press does nothing.
    if (!decision || !relation || saving) return;
    setSaving(true);
    setFailed(false);
    try {
      await call("guardian.decide", { token, guardian_name: name.trim(), relation, decision });
      setConfirming(false);
      onSaved(decision);
    } catch (error) {
      if (error instanceof EuClientError && error.code === "link_not_valid") {
        // Someone used the link meanwhile, or it ran out: the page reads it again and says so.
        setConfirming(false);
        onGone();
      } else setFailed(true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card as="section" className={styles.guardianCard} aria-labelledby={`${id}-title`}>
      <h2 className={styles.guardianTitle} id={`${id}-title`}>
        {t("title")}
      </h2>
      <form className={styles.guardianForm} onSubmit={submit} noValidate>
        <div id={decisionId} className={styles.group}>
          <Choices<Decision>
            legend={t("decision")}
            value={decision}
            onChange={(value) => {
              setDecision(value);
              setProblems((was) => ({ ...was, decision: false }));
            }}
            describedBy={problems.decision ? `${decisionId}-error` : undefined}
            options={[
              { value: "granted", label: t("grant") },
              { value: "declined", label: t("decline") },
            ]}
          />
          {problems.decision ? (
            <p className={styles.error} id={`${decisionId}-error`}>
              {t("decisionMissing")}
            </p>
          ) : null}
        </div>
        <Field label={t("name")} error={problems.name ? t("nameMissing") : null} htmlFor={nameId} alert={false}>
          <TextInput
            id={nameId}
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              setProblems((was) => ({ ...was, name: false }));
            }}
            maxLength={120}
            autoComplete="name"
            aria-invalid={problems.name ? true : undefined}
            aria-describedby={problems.name ? `${nameId}-error` : undefined}
          />
        </Field>
        <div id={relationId} className={styles.group}>
          <Choices<Relation>
            legend={t("relation")}
            value={relation}
            onChange={(value) => {
              setRelation(value);
              setProblems((was) => ({ ...was, relation: false }));
            }}
            describedBy={problems.relation ? `${relationId}-error` : undefined}
            options={[
              { value: "parent", label: t("parent") },
              { value: "legal_guardian", label: t("legal_guardian") },
            ]}
          />
          {problems.relation ? (
            <p className={styles.error} id={`${relationId}-error`}>
              {t("relationMissing")}
            </p>
          ) : null}
        </div>
        <p className={styles.hint}>{t("stored")}</p>
        <div>
          <Button type="submit">{t("submit")}</Button>
        </div>
      </form>

      <Dialog
        open={confirming}
        onClose={() => setConfirming(false)}
        title={ask("title")}
        closeLabel={shell("close")}
        footer={
          <>
            <Button pending={saving} onClick={() => void save()}>
              {ask("save")}
            </Button>
            <Button tone="quiet" onClick={() => setConfirming(false)}>
              {ask("back")}
            </Button>
          </>
        }
      >
        <div className={styles.confirm}>
          <p className={styles.confirmDecision}>{decision === "declined" ? ask("decline", { name: who }) : ask("grant", { name: who })}</p>
          <p>{ask("as", { guardian: name.trim(), relation: relation ? t(relation) : "" })}</p>
          <p>{ask("once")}</p>
        </div>
        {failed ? (
          <Notice tone="error" live>
            {words("failed")}
          </Notice>
        ) : null}
      </Dialog>
      <p className={styles.version}>{words("notice.version", { version: view.notice_version })}</p>
    </Card>
  );
}

function GuardianPage({ token, view, onGone }: { token: string; view: GuardianLinkView; onGone(): void }) {
  const t = useTranslations("euLegal.guardian");
  const [saved, setSaved] = useState<Decision | null>(null);
  const who = view.student_first_name ?? t("theStudent");

  if (saved) {
    return (
      <Said title={t(`done.${saved}`)} done>
        <p className={styles.saidBody}>{t("done.close")}</p>
      </Said>
    );
  }
  if (view.already) {
    return (
      <Said title={t("already.title")}>
        <p className={styles.saidBody}>{t(`already.${view.already}`)}</p>
        <p className={styles.saidBody}>{t("already.change", { name: who })}</p>
      </Said>
    );
  }
  if (!view.valid) {
    return (
      <Said title={t("invalid.title")}>
        <p className={styles.saidBody}>{t("invalid.body")}</p>
      </Said>
    );
  }

  return (
    <div className={styles.guardian}>
      <header className={styles.guardianHead}>
        <h1 className={styles.guardianH1}>{t("title")}</h1>
        <p className={styles.guardianLead}>{t("lead", { name: who })}</p>
      </header>
      <Card as="section" className={styles.guardianCard} aria-labelledby="eu-guardian-what">
        <h2 className={styles.guardianTitle} id="eu-guardian-what">
          {t("what.title")}
        </h2>
        <p>{t("what.body", { name: who })}</p>
        <h2 className={styles.guardianTitle}>{t("facts.title")}</h2>
        <ul className={styles.facts}>
          <li>{t("facts.who", { name: who })}</li>
          <li>{t("facts.never")}</li>
          <li>{t("facts.delete", { name: who })}</li>
          <li>{t("facts.practice")}</li>
          <li>{t("facts.withdraw", { name: who })}</li>
        </ul>
        <details className={styles.full}>
          <summary>{t("notice.toggle")}</summary>
          <NoticeItems />
        </details>
      </Card>
      <DecisionForm token={token} view={view} who={who} onSaved={setSaved} onGone={onGone} />
    </div>
  );
}

function LoadFailed({ onRetry, retrying }: { onRetry(): void; retrying: boolean }) {
  const t = useTranslations("euLegal.guardian");
  return (
    <Said title={t("loadFailed")}>
      <div>
        <Button tone="quiet" onClick={onRetry} pending={retrying}>
          {t("retry")}
        </Button>
      </div>
    </Said>
  );
}

function WithToken({ token }: { token: string }) {
  const view = useEuQuery("guardian.view", { token }, { staleMs: 0 });
  if (view.error) return <LoadFailed onRetry={() => void view.refresh()} retrying={view.fetching} />;
  if (!view.data) return <GuardianSkeleton />;
  return <GuardianPage token={token} view={view.data} onGone={view.refresh} />;
}

export function GuardianScreen() {
  const t = useTranslations("euLegal.guardian");
  const hash = useAddressHash();
  // The server's render never sees what follows `#`: until the browser reads it, the page waits.
  if (hash === null) return <GuardianSkeleton />;
  const token = guardianToken(hash);
  if (!token) {
    return (
      <Said title={t("invalid.title")}>
        <p className={styles.saidBody}>{t("invalid.body")}</p>
      </Said>
    );
  }
  return <WithToken key={token} token={token} />;
}
