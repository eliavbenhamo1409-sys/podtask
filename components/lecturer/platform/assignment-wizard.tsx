"use client";

/**
 * Creating / editing an assignment (spec §9), five steps with progressive
 * disclosure: details -> pedagogical focus -> interview -> who gets it ->
 * review and publish. A draft can be saved from any step; publishing is
 * offered only when the server would accept it (approved lecturer, weights
 * summing to 100, linked recipients), and the server re-checks everything.
 */
import { useMemo, useState, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "@/lib/i18n/navigation";
import { CRITERIA, PRESETS, isCustomized, isValidWeights, presetWeights, sumWeights } from "@/lib/pedagogy";
import { CheckBadge } from "@/components/podtask/check-badge";
import { MOCK_MODE } from "@/lib/env";
import { saveAssignment } from "@/lib/lecturer/platform-client";
import type { AssignmentDraft, WizardInitial } from "@/lib/lecturer/platform-types";
import { WeightsEditor } from "./weights-editor";
import s from "./workspace.module.css";

const STEPS = ["details", "focus", "interview", "assign", "review"] as const;
type Step = (typeof STEPS)[number];

function Field({ label, optional, hint, children, htmlFor }: { label: string; optional?: string; hint?: string; children: ReactNode; htmlFor?: string }) {
  return (
    <div className={s.field}>
      <label className={s.label} htmlFor={htmlFor}>
        {label}
        {optional ? <span className={s.optional}>{optional}</span> : null}
      </label>
      {children}
      {hint ? <span className={s.hint}>{hint}</span> : null}
    </div>
  );
}

function Toggle({ checked, onChange, title, hint, disabled }: { checked: boolean; onChange: (v: boolean) => void; title: string; hint?: string; disabled?: boolean }) {
  return (
    <label className={s.toggle}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} disabled={disabled} />
      <span className={s.toggleText}>
        <span className={s.label}>{title}</span>
        {hint ? <span className={s.hint}>{hint}</span> : null}
      </span>
    </label>
  );
}

export function AssignmentWizard({ initial }: { initial: WizardInitial }) {
  const t = useTranslations("platformLecturer.wizard");
  const te = useTranslations("platformLecturer.errors");
  const locale = (useLocale() === "en" ? "en" : "he") as "he" | "en";
  const router = useRouter();
  const [draft, setDraft] = useState<AssignmentDraft>(initial.draft);
  const [step, setStep] = useState<Step>("details");
  const [assignmentId, setAssignmentId] = useState<string | null>(initial.assignmentId);
  const [status, setStatus] = useState(initial.status);
  const [busy, setBusy] = useState<null | "draft" | "publish">(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [topicInput, setTopicInput] = useState("");
  const [showCriteriaNotes, setShowCriteriaNotes] = useState(false);

  const total = sumWeights(draft.weights);
  const approved = initial.access.lecturerApproval === "approved" && initial.access.platformEnabled;
  const customized = isCustomized(draft.presetKey, draft.weights, (k) => presetWeights(k, initial.presetOverrides, isValidWeights)) ||
    Object.values(draft.details).some((d) => d?.notes);
  const published = status === "published";

  const blockers = useMemo(() => {
    const out: string[] = [];
    if (!approved) out.push(initial.access.platformEnabled ? t("blockApproval") : t("blockPlatform"));
    if (!draft.title.trim()) out.push(t("blockTitle"));
    if (total !== 100) out.push(t("blockWeights", { total }));
    if (draft.audience === "recipients" && draft.recipientIds.length === 0) out.push(t("blockRecipients"));
    if (draft.externalAllowed && !draft.externalScope.trim()) out.push(t("blockScope"));
    return out;
  }, [approved, draft, total, t, initial.access.platformEnabled]);

  function patch(p: Partial<AssignmentDraft>) {
    setDraft((d) => ({ ...d, ...p }));
    setNotice(null);
  }

  async function save(publish: boolean) {
    setError(null);
    setNotice(null);
    if (!draft.title.trim()) {
      setStep("details");
      setError(t("blockTitle"));
      return;
    }
    setBusy(publish ? "publish" : "draft");
    const r = await saveAssignment(assignmentId, draft, publish, customized);
    setBusy(null);
    if (!r.ok) {
      setError(te.has(r.error.code) ? te(r.error.code) : te("unexpected_error"));
      return;
    }
    setStatus(r.data.status as typeof status);
    if (MOCK_MODE) {
      setNotice(t("savedDemo"));
      return;
    }
    if (publish || r.data.status === "published") {
      router.push(`/lecturer/assignments/${r.data.assignmentId}`);
      return;
    }
    if (!assignmentId) {
      setAssignmentId(r.data.assignmentId);
      router.replace(`/lecturer/assignments/${r.data.assignmentId}/edit`);
    }
    setNotice(r.data.warnings.includes("no_linked_students") ? t("savedNoStudents") : t("savedDraft"));
  }

  const idx = STEPS.indexOf(step);
  const presetName = draft.presetKey ? PRESETS.find((p) => p.key === draft.presetKey)?.label[locale] : t("noPreset");

  return (
    <div className={s.wrap}>
      <div className={s.head}>
        <div>
          <div className={s.eyebrow}>{assignmentId ? t("eyebrowEdit") : t("eyebrowNew")}</div>
          <h1 className={s.title}>{draft.title.trim() || t("untitled")}</h1>
          <p className={s.subtitle}>{t("subtitle")}</p>
        </div>
        {published ? <span className={s.badge}>{t("statusPublished")}</span> : <span className={s.badge}>{t("statusDraft")}</span>}
      </div>

      {MOCK_MODE ? (
        <div className={s.banner} role="note">
          <span>{t("demoNote")}</span>
        </div>
      ) : null}

      <ol className={s.steps} aria-label={t("stepsLabel")}>
        {STEPS.map((key, i) => (
          <li key={key}>
            <button type="button" className={`${s.step} ${key === step ? s.stepActive : ""}`} aria-current={key === step ? "step" : undefined} onClick={() => setStep(key)}>
              {i < idx ? <CheckBadge size={22} /> : <span className={s.stepNum}>{i + 1}</span>}
              {t(`step_${key}`)}
            </button>
          </li>
        ))}
      </ol>

      {step === "details" ? (
        <section className={s.card} aria-labelledby="wz-details">
          <h2 id="wz-details" className={s.cardTitle}>{t("detailsTitle")}</h2>
          <p className={s.cardHint}>{t("detailsHint")}</p>
          <div className={s.stack} style={{ marginTop: 18 }}>
            <Field label={t("fTitle")} htmlFor="wz-title">
              <input id="wz-title" className="input" value={draft.title} maxLength={200} onChange={(e) => patch({ title: e.target.value })} />
            </Field>
            <Field label={t("fInstructions")} hint={t("fInstructionsHint")} htmlFor="wz-instr">
              <textarea id="wz-instr" className={`input ${s.textarea}`} value={draft.instructions} maxLength={8000} onChange={(e) => patch({ instructions: e.target.value })} />
            </Field>
            <div className={s.grid2}>
              <Field label={t("fSubject")} optional={t("optional")} htmlFor="wz-subject">
                <input id="wz-subject" className="input" value={draft.subject} maxLength={120} onChange={(e) => patch({ subject: e.target.value })} />
              </Field>
              <Field label={t("fLevel")} optional={t("optional")} htmlFor="wz-level">
                <input id="wz-level" className="input" value={draft.level} maxLength={120} placeholder={t("fLevelPlaceholder")} onChange={(e) => patch({ level: e.target.value })} />
              </Field>
              <Field label={t("fProductType")} optional={t("optional")} htmlFor="wz-product">
                <select id="wz-product" className="input" value={draft.productType} onChange={(e) => patch({ productType: e.target.value })}>
                  <option value="">{t("productAny")}</option>
                  {["research_paper", "book", "essay", "literary_work", "project_report", "presentation", "portfolio", "performance_task", "other"].map((k) => (
                    <option key={k} value={k}>{t(`product_${k}`)}</option>
                  ))}
                </select>
              </Field>
              <Field label={t("fDueAt")} optional={t("optional")} htmlFor="wz-due">
                <input
                  id="wz-due"
                  type="date"
                  className="input"
                  value={draft.dueAt ? draft.dueAt.slice(0, 10) : ""}
                  onChange={(e) => patch({ dueAt: e.target.value ? new Date(`${e.target.value}T21:59:00Z`).toISOString() : null })}
                />
              </Field>
            </div>
            <Field label={t("fLanguage")} hint={t("fLanguageHint")}>
              <div className={s.segmented} role="radiogroup" aria-label={t("fLanguage")}>
                {(["he", "en"] as const).map((l) => (
                  <button key={l} type="button" role="radio" aria-checked={draft.language === l} className={`${s.segment} ${draft.language === l ? s.segmentOn : ""}`} onClick={() => patch({ language: l })}>
                    {l === "he" ? "עברית" : "English"}
                  </button>
                ))}
              </div>
            </Field>
          </div>
        </section>
      ) : null}

      {step === "focus" ? (
        <section className={s.card} aria-labelledby="wz-focus">
          <h2 id="wz-focus" className={s.cardTitle}>{t("focusTitle")}</h2>
          <p className={s.cardHint}>{t("focusHint")}</p>
          <div style={{ marginTop: 18 }}>
            <WeightsEditor
              locale={locale}
              value={{ presetKey: draft.presetKey, weights: draft.weights }}
              presetOverrides={initial.presetOverrides}
              onChange={(v) => patch({ presetKey: v.presetKey, weights: v.weights })}
            />
          </div>
          <div className={s.row} style={{ marginTop: 16, justifyContent: "space-between" }}>
            {initial.rubrics.length ? (
              <label className={s.row}>
                <span className={s.hint}>{t("loadRubric")}</span>
                <select
                  className="input"
                  style={{ width: "auto" }}
                  value=""
                  onChange={(e) => {
                    const r = initial.rubrics.find((x) => x.id === e.target.value);
                    if (r) patch({ presetKey: r.presetKey, weights: r.weights, details: r.details });
                  }}
                >
                  <option value="">{t("chooseRubric")}</option>
                  {initial.rubrics.map((r) => (
                    <option key={r.id} value={r.id}>{r.name}</option>
                  ))}
                </select>
              </label>
            ) : (
              <span />
            )}
            <button type="button" className={s.linkButton} aria-expanded={showCriteriaNotes} onClick={() => setShowCriteriaNotes((v) => !v)}>
              {showCriteriaNotes ? t("hideCriteriaNotes") : t("showCriteriaNotes")}
            </button>
          </div>
          {showCriteriaNotes ? (
            <div className={s.stack} style={{ marginTop: 14 }}>
              <p className={s.hint}>{t("criteriaNotesHint")}</p>
              {CRITERIA.filter((c) => (draft.weights[c.key] ?? 0) > 0).map((c) => (
                <Field key={c.key} label={c.label[locale]} optional={t("optional")} htmlFor={`wz-note-${c.key}`}>
                  <textarea
                    id={`wz-note-${c.key}`}
                    className={`input ${s.textarea}`}
                    style={{ minHeight: 64 }}
                    maxLength={600}
                    placeholder={c.evidenceFocus[locale]}
                    value={draft.details[c.key]?.notes ?? ""}
                    onChange={(e) => patch({ details: { ...draft.details, [c.key]: { ...(draft.details[c.key] ?? {}), notes: e.target.value } } })}
                  />
                </Field>
              ))}
            </div>
          ) : null}
        </section>
      ) : null}

      {step === "interview" ? (
        <section className={s.card} aria-labelledby="wz-interview">
          <h2 id="wz-interview" className={s.cardTitle}>{t("interviewTitle")}</h2>
          <p className={s.cardHint}>{t("interviewHint")}</p>
          <div className={s.stack} style={{ marginTop: 18 }}>
            <div className={s.grid2}>
              <Field label={t("fDuration")} hint={t("fDurationHint", { max: initial.limits.maxDurationMinutes })} htmlFor="wz-duration">
                <input
                  id="wz-duration"
                  type="number"
                  className="input"
                  min={5}
                  max={initial.limits.maxDurationMinutes}
                  value={draft.durationMinutes}
                  onChange={(e) => patch({ durationMinutes: Math.max(5, Math.min(initial.limits.maxDurationMinutes, Number(e.target.value) || 5)) })}
                />
              </Field>
              <Field label={t("fQuestions")} hint={t("fQuestionsHint", { max: initial.limits.maxQuestionCount })} htmlFor="wz-q">
                <input
                  id="wz-q"
                  type="number"
                  className="input"
                  min={3}
                  max={initial.limits.maxQuestionCount}
                  value={draft.questionCount}
                  onChange={(e) => patch({ questionCount: Math.max(3, Math.min(initial.limits.maxQuestionCount, Number(e.target.value) || 3)) })}
                />
              </Field>
            </div>
            <Field label={t("fComplexity")}>
              <div className={s.segmented} role="radiogroup" aria-label={t("fComplexity")}>
                {(["basic", "standard", "advanced"] as const).map((c) => (
                  <button key={c} type="button" role="radio" aria-checked={draft.complexity === c} className={`${s.segment} ${draft.complexity === c ? s.segmentOn : ""}`} onClick={() => patch({ complexity: c })}>
                    {t(`complexity_${c}`)}
                  </button>
                ))}
              </div>
            </Field>
            <Toggle checked={draft.allowDocumentReference} onChange={(v) => patch({ allowDocumentReference: v })} title={t("fDocRef")} hint={t("fDocRefHint")} />
            <Toggle checked={draft.externalAllowed} onChange={(v) => patch({ externalAllowed: v })} title={t("fExternal")} hint={t("fExternalHint")} />
            {draft.externalAllowed ? (
              <div className={s.grid2}>
                <Field label={t("fExternalScope")} htmlFor="wz-scope">
                  <textarea id="wz-scope" className={`input ${s.textarea}`} maxLength={600} value={draft.externalScope} onChange={(e) => patch({ externalScope: e.target.value })} />
                </Field>
                <Field label={t("fMaterials")} optional={t("optional")} htmlFor="wz-materials">
                  <textarea id="wz-materials" className={`input ${s.textarea}`} maxLength={2000} value={draft.approvedMaterials} onChange={(e) => patch({ approvedMaterials: e.target.value })} />
                </Field>
              </div>
            ) : null}
            <Field label={t("fMandatory")} optional={t("optional")} hint={t("fMandatoryHint")}>
              <div className={s.stack} style={{ gap: 8 }}>
                {draft.mandatoryQuestions.map((q, i) => (
                  <div key={i} className={s.row} style={{ flexWrap: "nowrap" }}>
                    <input
                      className="input"
                      value={q}
                      maxLength={400}
                      aria-label={t("mandatoryN", { n: i + 1 })}
                      onChange={(e) => patch({ mandatoryQuestions: draft.mandatoryQuestions.map((x, j) => (j === i ? e.target.value : x)) })}
                    />
                    <button type="button" className={s.linkButton} onClick={() => patch({ mandatoryQuestions: draft.mandatoryQuestions.filter((_, j) => j !== i) })}>
                      {t("remove")}
                    </button>
                  </div>
                ))}
                {draft.mandatoryQuestions.length < 5 && draft.mandatoryQuestions.length < draft.questionCount ? (
                  <button type="button" className={s.linkButton} onClick={() => patch({ mandatoryQuestions: [...draft.mandatoryQuestions, ""] })}>
                    {t("addMandatory")}
                  </button>
                ) : null}
              </div>
            </Field>
            <Field label={t("fExcluded")} optional={t("optional")} hint={t("fExcludedHint")} htmlFor="wz-topic">
              <div className={s.chips}>
                {draft.excludedTopics.map((topic) => (
                  <span key={topic} className={s.chip}>
                    {topic}
                    <button type="button" className={s.chipX} aria-label={t("removeTopic", { topic })} onClick={() => patch({ excludedTopics: draft.excludedTopics.filter((x) => x !== topic) })}>
                      ×
                    </button>
                  </span>
                ))}
              </div>
              <input
                id="wz-topic"
                className="input"
                value={topicInput}
                maxLength={120}
                placeholder={t("fExcludedPlaceholder")}
                disabled={draft.excludedTopics.length >= 10}
                onChange={(e) => setTopicInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    const v = topicInput.trim();
                    if (v && !draft.excludedTopics.includes(v)) patch({ excludedTopics: [...draft.excludedTopics, v] });
                    setTopicInput("");
                  }
                }}
              />
            </Field>
            <Toggle checked={draft.extraTime} onChange={(v) => patch({ extraTime: v })} title={t("fExtraTime")} hint={t("fExtraTimeHint")} />
            <Field label={t("fAccessibility")} optional={t("optional")} htmlFor="wz-a11y">
              <textarea id="wz-a11y" className={`input ${s.textarea}`} style={{ minHeight: 64 }} maxLength={600} value={draft.accessibilityNotes} onChange={(e) => patch({ accessibilityNotes: e.target.value })} />
            </Field>
            <Field label={t("fCamera")} hint={t("fCameraHint")}>
              <div className={s.segmented} role="radiogroup" aria-label={t("fCamera")}>
                {(["required", "on", "off"] as const).map((c) => (
                  <button key={c} type="button" role="radio" aria-checked={draft.camera === c} className={`${s.segment} ${draft.camera === c ? s.segmentOn : ""}`} onClick={() => patch({ camera: c })}>
                    {t(`camera_${c}`)}
                  </button>
                ))}
              </div>
            </Field>
          </div>
        </section>
      ) : null}

      {step === "assign" ? (
        <section className={s.card} aria-labelledby="wz-assign">
          <h2 id="wz-assign" className={s.cardTitle}>{t("assignTitle")}</h2>
          <p className={s.cardHint}>{t("assignHint")}</p>
          <div className={s.stack} style={{ marginTop: 18 }}>
            <div className={s.segmented} role="radiogroup" aria-label={t("assignTitle")}>
              {(["recipients", "all_linked"] as const).map((a) => (
                <button key={a} type="button" role="radio" aria-checked={draft.audience === a} className={`${s.segment} ${draft.audience === a ? s.segmentOn : ""}`} onClick={() => patch({ audience: a })}>
                  {t(`audience_${a}`)}
                </button>
              ))}
            </div>
            {initial.students.length === 0 ? (
              <div className={s.empty}>{t("noStudents")}</div>
            ) : draft.audience === "all_linked" ? (
              <p className={s.hint}>{t("allLinkedHint", { n: initial.students.length })}</p>
            ) : (
              <>
                <div className={s.row} style={{ justifyContent: "space-between" }}>
                  <span className={s.hint}>{t("selectedN", { n: draft.recipientIds.length, total: initial.students.length })}</span>
                  <button
                    type="button"
                    className={s.linkButton}
                    onClick={() => patch({ recipientIds: draft.recipientIds.length === initial.students.length ? [] : initial.students.map((x) => x.studentId) })}
                  >
                    {draft.recipientIds.length === initial.students.length ? t("selectNone") : t("selectAll")}
                  </button>
                </div>
                <ul className={s.list}>
                  {initial.students.map((st) => {
                    const on = draft.recipientIds.includes(st.studentId);
                    return (
                      <li key={st.studentId}>
                        <label className={s.listItem} style={{ cursor: "pointer" }}>
                          <span className={s.listMain}>
                            <span className={s.listName}>{st.fullName}</span>
                            <span className={s.meta}>{st.username ?? st.email}</span>
                          </span>
                          <input
                            type="checkbox"
                            checked={on}
                            style={{ width: 18, height: 18, accentColor: "rgb(var(--cyan))" }}
                            onChange={() => patch({ recipientIds: on ? draft.recipientIds.filter((x) => x !== st.studentId) : [...draft.recipientIds, st.studentId] })}
                          />
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
            <Field label={t("fResults")} hint={t("fResultsHint")}>
              <div className={s.segmented} role="radiogroup" aria-label={t("fResults")}>
                {(["after_approval", "immediate", "hidden"] as const).map((v) => (
                  <button key={v} type="button" role="radio" aria-checked={draft.resultsVisibility === v} className={`${s.segment} ${draft.resultsVisibility === v ? s.segmentOn : ""}`} onClick={() => patch({ resultsVisibility: v })}>
                    {t(`results_${v}`)}
                  </button>
                ))}
              </div>
            </Field>
          </div>
        </section>
      ) : null}

      {step === "review" ? (
        <section className={s.card} aria-labelledby="wz-review">
          <h2 id="wz-review" className={s.cardTitle}>{t("reviewTitle")}</h2>
          <p className={s.cardHint}>{t("reviewHint")}</p>
          <dl className={s.summary} style={{ marginTop: 18 }}>
            <dt>{t("fTitle")}</dt>
            <dd>{draft.title.trim() || "—"}</dd>
            <dt>{t("sumFocus")}</dt>
            <dd>
              {presetName}
              {customized ? ` · ${t("sumCustomized")}` : ""}
            </dd>
            <dt>{t("sumWeights")}</dt>
            <dd>
              {CRITERIA.filter((c) => (draft.weights[c.key] ?? 0) > 0)
                .map((c) => `${c.label[locale]} ${draft.weights[c.key]}%`)
                .join(" · ")}{" "}
              ({t("total", { total })})
            </dd>
            <dt>{t("sumInterview")}</dt>
            <dd>{t("sumInterviewValue", { minutes: draft.durationMinutes, questions: draft.questionCount, complexity: t(`complexity_${draft.complexity}`) })}</dd>
            <dt>{t("sumKnowledge")}</dt>
            <dd>{draft.externalAllowed ? t("sumExternalYes", { scope: draft.externalScope.trim() || "—" }) : t("sumExternalNo")}</dd>
            <dt>{t("sumDocRef")}</dt>
            <dd>{draft.allowDocumentReference ? t("yes") : t("no")}</dd>
            {draft.mandatoryQuestions.filter((q) => q.trim()).length ? (
              <>
                <dt>{t("fMandatory")}</dt>
                <dd>{draft.mandatoryQuestions.filter((q) => q.trim()).join(" · ")}</dd>
              </>
            ) : null}
            {draft.excludedTopics.length ? (
              <>
                <dt>{t("fExcluded")}</dt>
                <dd>{draft.excludedTopics.join(" · ")}</dd>
              </>
            ) : null}
            <dt>{t("sumAudience")}</dt>
            <dd>{draft.audience === "all_linked" ? t("audience_all_linked") : t("sumRecipients", { n: draft.recipientIds.length })}</dd>
            <dt>{t("fResults")}</dt>
            <dd>{t(`results_${draft.resultsVisibility}`)}</dd>
          </dl>
          {blockers.length ? (
            <div className={`${s.banner} ${s.bannerWarn}`} role="status" style={{ marginTop: 18 }}>
              <div>
                <div className={s.bannerTitle}>{t("cannotPublish")}</div>
                <ul style={{ margin: "6px 0 0", paddingInlineStart: 18 }}>
                  {blockers.map((b) => (
                    <li key={b}>{b}</li>
                  ))}
                </ul>
              </div>
            </div>
          ) : (
            <div className={s.banner} role="status" style={{ marginTop: 18 }}>
              <CheckBadge size={22} />
              <span>{published ? t("readyToUpdate") : t("readyToPublish")}</span>
            </div>
          )}
          <p className={s.hint} style={{ marginTop: 12 }}>{t("versionNote")}</p>
        </section>
      ) : null}

      <div className={s.footer}>
        <div className={s.row}>
          {idx > 0 ? (
            <button type="button" className="btn btn-ghost" onClick={() => setStep(STEPS[idx - 1])}>
              {t("back")}
            </button>
          ) : null}
          <button type="button" className="btn btn-secondary" disabled={busy !== null} onClick={() => void save(false)}>
            {busy === "draft" ? t("saving") : published ? t("saveChanges") : t("saveDraft")}
          </button>
        </div>
        <div className={s.row}>
          {error ? (
            <span className={s.error} role="alert">
              {error}
            </span>
          ) : notice ? (
            <span className={s.footerNote} role="status">
              {notice}
            </span>
          ) : null}
          {step !== "review" ? (
            <button type="button" className="btn btn-primary" onClick={() => setStep(STEPS[idx + 1])}>
              {t("next")}
            </button>
          ) : published ? null : (
            <button type="button" className="btn btn-primary" disabled={busy !== null || blockers.length > 0} onClick={() => void save(true)}>
              {busy === "publish" ? t("publishing") : t("publish")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
