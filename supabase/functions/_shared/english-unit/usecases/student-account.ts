/**
 * A student's account in the unit: joining, the home screen, settings, the
 * class, the notice and consent, erasing her data, and the practice and
 * progress screens. Also the two public calls of a guardian's link.
 *
 * Joining asks only for what is needed (grade, 4 or 5 points, interface
 * language, an optional class code) and nothing missing ever stops a
 * student from practising: no class, no project and no AI consent all leave
 * her with a working unit.
 */
import { audit } from "../api/audit.ts";
import { defineAction, type ActionContext, type RegisteredAction } from "../api/registry.ts";
import { actorOf, ownRowsOnly, ownStudent } from "../api/scope.ts";
import type { Grade, HomeView, OnboardInput, PracticeView, ProgressView, SessionSummaryView, SettingsInput, SettingsView } from "../api/types.ts";
import * as v from "../api/validate.ts";
import { hashJoinCode, JOIN_CODE_LENGTH, normalizeJoinCode } from "../classes/code.ts";
import { CONSENT_NOTICE_VERSION, CONSENT_POLICY, loadConsent, type ConsentState } from "../consent.ts";
import { simulationBlockers, usableClips, usableSets } from "../content-select.ts";
import { getDomain, PART_A_DOMAINS } from "../content/taxonomy.ts";
import { skillLevel } from "../memory/profile.ts";
import { projectDocumentPaths } from "../project/facts.ts";
import { LEARNER_SKILLS, learnerSkill } from "../memory/skills.ts";
import { loadUsage } from "../sessions/form.ts";
import { sessionEnded } from "../sessions/rules.ts";
import { settleSession } from "../sessions/view.ts";
import { conflict, type EuStore } from "../store.ts";
import { EU_STUDENT_COLUMNS, type ConsentBasis, type EuConsentRow, type EuGuardianLinkRow, type EuSessionRow, type EuStudentRow, type EuTable, type IsoTime } from "../tables.ts";
import { EXAM_PARTS, UNIT_LEVELS, type UiLocale } from "../types.ts";
import { activityOf, nextStep, partCards, SESSION_MINUTES } from "../views/cards.ts";
import { liveVoiceView, loadSessionResult, sessionPart, sessionSummary, studentSummary } from "../views/shared.ts";
import { goalOf } from "./student-sessions.ts";

const GRADES = [10, 11, 12] as const;
const LOCALES = ["he", "en"] as const satisfies readonly UiLocale[];
/** Sessions shown in the progress history. */
const HISTORY_LIMIT = 12;

type Ctx = ActionContext;

function gradeInput(value: unknown): Grade {
  return v.nullable(value, (x) => v.oneOf(x, "grade", GRADES));
}

/* ------------------------------ shared steps ------------------------------ */

/** The student's sessions, newest first, with an exam whose time ran out already closed. */
async function recentSessions(store: EuStore, studentId: string, now: IsoTime, limit = 40): Promise<EuSessionRow[]> {
  const rows = await store.find("eu_sessions", { where: { student_id: studentId }, orderBy: "created_at", descending: true, limit });
  const out: EuSessionRow[] = [];
  for (const row of rows) out.push(sessionEnded(row) ? row : await settleSession(store, row, now));
  return out;
}

async function classOf(store: EuStore, studentId: string): Promise<{ id: string; name: string } | null> {
  const memberships = await store.find("eu_class_members", { where: { student_id: studentId, status: "active" }, orderBy: "joined_at", descending: true });
  for (const membership of memberships) {
    const found = await store.get("eu_classes", membership.class_id);
    if (found && found.status === "active") return { id: found.id, name: found.name };
  }
  return null;
}

function consentRow(store: EuStore, studentId: string, over: Pick<EuConsentRow, "scope" | "decision" | "basis" | "recorded_by" | "evidence">): EuConsentRow {
  return { id: store.newId(), student_id: studentId, notice_version: CONSENT_NOTICE_VERSION, created_at: store.now(), ...over };
}

/** A staff account trying the unit with her own voice is an adult who decides for herself. */
function isStaff(ctx: Ctx): boolean {
  return actorOf(ctx).roles.some((role) => role !== "student");
}

/** Records that the notice was read. For a staff account this is also her own consent to AI processing of her voice. */
async function acknowledgeNotice(ctx: Ctx, studentId: string): Promise<ConsentState> {
  const { store } = ctx;
  const state = await loadConsent(store, studentId);
  const basis: ConsentBasis = isStaff(ctx) ? "staff" : "student";
  if (!state.notice) await store.insert("eu_consents", consentRow(store, studentId, { scope: "notice", decision: "granted", basis, recorded_by: studentId, evidence: {} }));
  if (basis === "staff" && state.ai === "missing") {
    await store.insert("eu_consents", consentRow(store, studentId, { scope: "ai_processing", decision: "granted", basis: "staff", recorded_by: studentId, evidence: {} }));
  }
  return await loadConsent(store, studentId);
}

type JoinResult = { joined: boolean; problem: "not_found" | "other_school" | null; class: { id: string; name: string } | null };

/**
 * Joins the class a code belongs to. A student belongs to one school and to
 * one class of the unit at a time: joining another class of her school
 * replaces the one before; a class of another school is refused.
 */
async function joinClass(ctx: Ctx, student: EuStudentRow, rawCode: string): Promise<JoinResult> {
  const { store, services } = ctx;
  const code = normalizeJoinCode(rawCode);
  if (code.length !== JOIN_CODE_LENGTH) return { joined: false, problem: "not_found", class: null };
  const hash = await hashJoinCode(services, code);
  const found = (await store.find("eu_classes", { where: { join_code_hash: hash, status: "active" } }))[0] ?? null;
  if (!found) return { joined: false, problem: "not_found", class: null };
  const school = student.institution_id ?? actorOf(ctx).institutionId;
  if (school !== null && school !== found.institution_id) return { joined: false, problem: "other_school", class: null };

  const now = store.now();
  const memberships = await store.find("eu_class_members", { where: { student_id: student.user_id } });
  for (const membership of memberships) {
    if (membership.status === "active" && membership.class_id !== found.id) await store.update("eu_class_members", membership.id, { status: "removed", removed_at: now });
  }
  const own = memberships.find((membership) => membership.class_id === found.id) ?? null;
  if (own === null) {
    await store.insert("eu_class_members", { id: store.newId(), class_id: found.id, student_id: student.user_id, status: "active", joined_at: now, removed_at: null });
  } else if (own.status !== "active") {
    await store.update("eu_class_members", own.id, { status: "active", joined_at: now, removed_at: null });
  }
  if (student.institution_id !== found.institution_id) await store.update("eu_students", student.user_id, { institution_id: found.institution_id, updated_at: now });
  if (own === null || own.status !== "active") {
    await audit(ctx, { action: "class.member_add", role: "student", target: "eu_class", id: found.id, details: { student_id: student.user_id, by: "join_code" } });
  }
  return { joined: true, problem: null, class: { id: found.id, name: found.name } };
}

export async function buildHome(ctx: Ctx, student: EuStudentRow | null): Promise<HomeView> {
  const { store, services } = ctx;
  const actor = actorOf(ctx);
  const id = actor.userId;
  const now = store.now();
  const level = student ? student.unit_level : 5;
  const [consent, profile, responses, sessions, simulations, simBlockers, projects, klass] = await Promise.all([
    loadConsent(store, id),
    store.get("eu_learning_profiles", id),
    store.find("eu_responses", { where: { student_id: id } }),
    recentSessions(store, id, now),
    store.find("eu_sessions", { where: { student_id: id, kind: "simulation" } }),
    simulationBlockers(store, level),
    store.find("eu_projects", { where: { student_id: id } }),
    classOf(store, id),
  ]);
  const voice = liveVoiceView(null, consent, services);
  const parts = await partCards(store, { level, consent, profile, activity: activityOf(responses) });
  const goal = profile && profile.goal && learnerSkill(profile.goal.skill) ? profile.goal : null;
  const blockers = [...(consent.notice ? [] : ["notice_not_read"]), ...simBlockers];
  const project = projects[0] ?? null;
  return {
    student: studentSummary(actor, student),
    consent,
    voice,
    next: nextStep({ onboarded: !!student && student.onboarded_at !== null, consent, sessions, voice, goal, parts }),
    goal,
    parts,
    simulation: { available: blockers.length === 0, blockers, taken: simulations.filter((s) => s.status === "completed" || s.status === "interrupted").length },
    project: { exists: project !== null, title: project ? project.title : null, analysis_status: project ? project.analysis_status : "none" },
    class: klass,
  };
}

async function buildSettings(ctx: Ctx, student: EuStudentRow): Promise<SettingsView> {
  const { store } = ctx;
  const now = store.now();
  const [consent, klass, links] = await Promise.all([
    loadConsent(store, student.user_id),
    classOf(store, student.user_id),
    store.find("eu_guardian_links", { where: { student_id: student.user_id }, orderBy: "created_at", descending: true }),
  ]);
  const open = links.find((link) => link.used_at === null && link.expires_at > now) ?? null;
  return { student: studentSummary(actorOf(ctx), student), consent, class: klass, guardian_link: open ? { expires_at: open.expires_at } : null };
}

async function guardianLink(ctx: Pick<Ctx, "store" | "services">, token: string): Promise<EuGuardianLinkRow | null> {
  const hash = await ctx.services.sha256(`eu-guardian:${token}`);
  return (await ctx.store.find("eu_guardian_links", { where: { token_hash: hash } }))[0] ?? null;
}

function tokenInput(raw: unknown): string {
  return v.text(v.object(raw).token, "token", { min: 16, max: 200 });
}

/* ------------------------------ the actions ------------------------------ */

export const STUDENT_ACCOUNT_ACTIONS: RegisteredAction[] = [
  defineAction("student.home", {
    input: v.nothing,
    scope: ownRowsOnly,
    handler: async (ctx) => await buildHome(ctx, await ctx.store.get("eu_students", actorOf(ctx).userId)),
  }),

  defineAction("student.onboard", {
    input: (raw) => {
      const o = v.object(raw);
      const input: OnboardInput = {
        grade: gradeInput(o.grade),
        unit_level: v.oneOf(o.unit_level, "unit_level", UNIT_LEVELS),
        ui_language: v.oneOf(o.ui_language, "ui_language", LOCALES),
      };
      const feedback = v.optional(o.feedback_language, (x) => v.oneOf(x, "feedback_language", LOCALES));
      const code = v.optional(o.class_code, (x) => v.text(x, "class_code", { max: 40 }));
      const notice = v.optional(o.notice_read, (x) => v.boolean(x, "notice_read"));
      if (feedback !== undefined) input.feedback_language = feedback;
      if (code !== undefined && code !== "") input.class_code = code;
      if (notice !== undefined) input.notice_read = notice;
      return input;
    },
    scope: ownRowsOnly,
    handler: async (ctx, input) => {
      const { store } = ctx;
      const actor = actorOf(ctx);
      const now = store.now();
      const existing = await store.get("eu_students", actor.userId);
      let student: EuStudentRow;
      if (existing === null) {
        student = await store.insert("eu_students", {
          user_id: actor.userId,
          institution_id: null,
          grade: input.grade,
          unit_level: input.unit_level,
          ui_language: input.ui_language,
          // Written feedback follows the interface language unless she chose otherwise; English examples stay in English.
          feedback_language: input.feedback_language ?? input.ui_language,
          onboarded_at: now,
          accommodations: {},
          created_at: now,
          updated_at: now,
        });
      } else {
        student =
          (await store.update("eu_students", actor.userId, {
            grade: input.grade,
            unit_level: input.unit_level,
            ui_language: input.ui_language,
            ...(input.feedback_language ? { feedback_language: input.feedback_language } : {}),
            onboarded_at: existing.onboarded_at ?? now,
            updated_at: now,
          })) ?? existing;
      }
      // A wrong code never blocks joining the unit: the screen says so and she goes on.
      const joined = input.class_code ? await joinClass(ctx, student, input.class_code) : null;
      if (input.notice_read === true) await acknowledgeNotice(ctx, actor.userId);
      const fresh = (await store.get("eu_students", actor.userId)) ?? student;
      return { home: await buildHome(ctx, fresh), class_joined: joined !== null && joined.joined, class_code_problem: joined ? joined.problem : null };
    },
  }),

  defineAction("student.settings_view", {
    input: v.nothing,
    scope: (ctx) => ownStudent(ctx),
    handler: async (ctx, _input, student) => await buildSettings(ctx, student),
  }),

  defineAction("student.settings_save", {
    input: (raw) => {
      const o = v.object(raw);
      const input: SettingsInput = {};
      if (o.grade !== undefined) input.grade = gradeInput(o.grade);
      const level = v.optional(o.unit_level, (x) => v.oneOf(x, "unit_level", UNIT_LEVELS));
      const ui = v.optional(o.ui_language, (x) => v.oneOf(x, "ui_language", LOCALES));
      const feedback = v.optional(o.feedback_language, (x) => v.oneOf(x, "feedback_language", LOCALES));
      if (level !== undefined) input.unit_level = level;
      if (ui !== undefined) input.ui_language = ui;
      if (feedback !== undefined) input.feedback_language = feedback;
      return input;
    },
    scope: (ctx) => ownStudent(ctx),
    handler: async (ctx, input, student) => {
      const saved = (await ctx.store.update("eu_students", student.user_id, { ...input, updated_at: ctx.store.now() })) ?? student;
      return await buildSettings(ctx, saved);
    },
  }),

  defineAction("student.class_join", {
    input: (raw) => ({ code: v.text(v.object(raw).code, "code", { min: 1, max: 40 }) }),
    scope: (ctx) => ownStudent(ctx),
    handler: async (ctx, input, student) => await joinClass(ctx, student, input.code),
  }),

  defineAction("student.class_leave", {
    input: v.nothing,
    scope: (ctx) => ownStudent(ctx),
    handler: async (ctx, _input, student) => {
      const { store } = ctx;
      const now = store.now();
      for (const membership of await store.find("eu_class_members", { where: { student_id: student.user_id, status: "active" } })) {
        await store.update("eu_class_members", membership.id, { status: "removed", removed_at: now });
        await audit(ctx, { action: "class.member_remove", role: "student", target: "eu_class", id: membership.class_id, details: { student_id: student.user_id, by: "student" } });
      }
      return { ok: true as const };
    },
  }),

  defineAction("student.notice_ack", {
    input: v.nothing,
    scope: (ctx) => ownStudent(ctx),
    handler: async (ctx, _input, student) => await acknowledgeNotice(ctx, student.user_id),
  }),

  defineAction("student.guardian_link", {
    input: v.nothing,
    scope: (ctx) => ownStudent(ctx),
    handler: async (ctx, _input, student) => {
      const { store, services } = ctx;
      const now = store.now();
      // One open link at a time: making a new one cancels the one before.
      for (const old of await store.find("eu_guardian_links", { where: { student_id: student.user_id } })) {
        if (old.used_at === null) await store.remove("eu_guardian_links", old.id);
      }
      const token = services.randomToken(24);
      const expires = new Date(Date.parse(now) + CONSENT_POLICY.guardianLinkDays * 86_400_000).toISOString();
      await store.insert("eu_guardian_links", {
        id: store.newId(),
        student_id: student.user_id,
        token_hash: await services.sha256(`eu-guardian:${token}`),
        expires_at: expires,
        used_at: null,
        created_at: now,
      });
      // The token is returned this once and stored nowhere.
      return { token, expires_at: expires };
    },
  }),

  defineAction("student.ai_consent_withdraw", {
    input: v.nothing,
    scope: (ctx) => ownStudent(ctx),
    handler: async (ctx, _input, student) => {
      const { store } = ctx;
      const state = await loadConsent(store, student.user_id);
      if (state.ai !== "withdrawn") {
        // A student can always say no, whoever stood behind the yes.
        await store.insert("eu_consents", consentRow(store, student.user_id, { scope: "ai_processing", decision: "withdrawn", basis: "student", recorded_by: student.user_id, evidence: {} }));
        await audit(ctx, { action: "consent.withdraw", role: "student", target: "eu_student", id: student.user_id, details: { scope: "ai_processing", was: state.ai } });
      }
      return await loadConsent(store, student.user_id);
    },
  }),

  defineAction("student.data_delete", {
    input: (raw) => ({ scope: v.oneOf(v.object(raw).scope, "scope", ["recordings", "everything"] as const) }),
    scope: (ctx) => ownStudent(ctx),
    handler: async (ctx, input, student) => {
      const { store, services } = ctx;
      const id = student.user_id;
      const now = store.now();
      let removed = 0;
      for (const response of await store.find("eu_responses", { where: { student_id: id } })) {
        if (response.files.length === 0) continue;
        await services.recordings.remove(response.files.map((file) => file.path));
        removed += response.files.length;
        if (input.scope === "recordings") {
          await store.update("eu_responses", response.id, { files: [], signal: null, log: [...response.log, { type: "discarded", at: now, detail: "deleted_by_student" }] });
        }
      }
      if (input.scope === "everything") {
        // Every path a document of hers can have, so that a file uploaded and never committed goes too.
        const documents = (await store.find("eu_projects", { where: { student_id: id } })).flatMap((project) => projectDocumentPaths(id, project.id));
        if (documents.length > 0) await services.documents.remove(documents);
        await store.purgeStudent(id, Object.keys(EU_STUDENT_COLUMNS) as EuTable[]);
      }
      // What was erased, never what it contained.
      await audit(ctx, { action: "data.delete", role: "student", target: "eu_student", id, details: { scope: input.scope, recordings_removed: removed } });
      return { recordings_removed: removed };
    },
  }),

  defineAction("student.practice_view", {
    input: (raw) => ({ part: v.oneOf(v.object(raw).part, "part", EXAM_PARTS) }),
    scope: (ctx) => ownStudent(ctx),
    handler: async (ctx, input, student): Promise<PracticeView> => {
      const { store, services } = ctx;
      const id = student.user_id;
      const now = store.now();
      const level = student.unit_level;
      const { part } = input;
      const [consent, profile, responses, sessions, projects, usage] = await Promise.all([
        loadConsent(store, id),
        store.get("eu_learning_profiles", id),
        store.find("eu_responses", { where: { student_id: id } }),
        recentSessions(store, id, now),
        store.find("eu_projects", { where: { student_id: id } }),
        loadUsage(store, id),
      ]);
      const cards = await partCards(store, { level, consent, profile, activity: activityOf(responses) });
      const card = cards.find((c) => c.part === part) ?? cards[0];

      const topics: PracticeView["topics"] = [];
      if (part === "A") {
        const counts = new Map<string, number>();
        for (const set of await usableSets(store, { part: "A", level, mode: "practice" })) counts.set(set.topic, (counts.get(set.topic) ?? 0) + 1);
        // The bank's own order first, then anything an editor added under another topic.
        const ordered = [...PART_A_DOMAINS.map((domain) => domain.id).filter((topic) => counts.has(topic)), ...[...counts.keys()].filter((topic) => !getDomain("A", topic)).sort()];
        for (const topic of ordered) topics.push({ id: topic, label: getDomain("A", topic)?.name ?? { he: topic, en: topic }, sets: counts.get(topic) ?? 0 });
      }

      const clips: PracticeView["clips"] = [];
      if (part === "C") {
        for (const clip of await usableClips(store, { level, mode: "practice" })) {
          const end = clip.video.playback_end ?? clip.video.duration_seconds;
          clips.push({
            video_id: clip.video.id,
            title: clip.video.title,
            creator: clip.video.creator,
            seconds: end === null ? 0 : Math.max(0, end - clip.video.playback_start),
            practiced: usage.has(clip.c1.id) || usage.has(clip.c2.id),
            reviewed: [clip.video, clip.c1, clip.c2].every((row) => row.review_status === "approved"),
          });
        }
      }

      const running = sessions.find((session) => session.status === "active" && session.kind !== "simulation" && sessionPart(session) === part) ?? null;
      const project = projects[0] ?? null;
      return {
        part,
        unit_level: level,
        card,
        goal: await goalOf(store, id, "practice", part, null),
        voice: liveVoiceView(null, consent, services),
        modes: (["practice", "learning"] as const).map((mode) => ({ mode, available: card.blockers.length === 0, blockers: [...card.blockers] })),
        topics,
        clips,
        project: { exists: project !== null, title: project ? project.title : null },
        resume: running ? { session_id: running.id, mode: running.mode } : null,
        minutes: SESSION_MINUTES[part],
      };
    },
  }),

  defineAction("student.progress_view", {
    input: v.nothing,
    scope: (ctx) => ownStudent(ctx),
    handler: async (ctx, _input, student): Promise<ProgressView> => {
      const { store } = ctx;
      const id = student.user_id;
      const now = store.now();
      const [consent, profile, responses, sessions] = await Promise.all([
        loadConsent(store, id),
        store.get("eu_learning_profiles", id),
        store.find("eu_responses", { where: { student_id: id } }),
        recentSessions(store, id, now, 60),
      ]);
      const answered = new Set(responses.filter((r) => r.status !== "open").map((r) => r.session_id));
      const history: SessionSummaryView[] = [];
      for (const session of sessions) {
        if (history.length >= HISTORY_LIMIT) break;
        if (!sessionEnded(session) || !answered.has(session.id)) continue;
        history.push(sessionSummary(await loadSessionResult(store, session)));
      }
      return {
        goal: profile && profile.goal && learnerSkill(profile.goal.skill) ? profile.goal : null,
        parts: await partCards(store, { level: student.unit_level, consent, profile, activity: activityOf(responses) }),
        skills: LEARNER_SKILLS.map((skill) => ({
          skill: skill.id,
          label: skill.label,
          criterion: skill.criterion,
          level: skillLevel(profile, skill.id),
          sessions: profile?.skills[skill.id]?.sessions ?? 0,
        })),
        history,
        simulations: sessions.filter((s) => s.kind === "simulation" && (s.status === "completed" || s.status === "interrupted")).length,
      };
    },
  }),

  /* ---- a guardian's link: public, by token ---- */

  defineAction("guardian.view", {
    input: (raw) => ({ token: tokenInput(raw) }),
    scope: (ctx, input) => guardianLink(ctx, input.token),
    handler: async (ctx, _input, link) => {
      const { store } = ctx;
      if (!link) return { valid: false, student_first_name: null, notice_version: CONSENT_NOTICE_VERSION, already: null };
      const decided = (await store.find("eu_consents", { where: { student_id: link.student_id, scope: "ai_processing", basis: "guardian" }, orderBy: "created_at" })).filter(
        (row) => row.created_at >= link.created_at,
      );
      const last = decided.at(-1) ?? null;
      const already = link.used_at !== null && last ? (last.decision === "granted" ? ("granted" as const) : ("declined" as const)) : null;
      const valid = link.used_at === null && link.expires_at > store.now();
      // Only the first name, and only to someone who holds a link that is (or was) good.
      const name = valid || already ? ((await store.displayNames([link.student_id]))[link.student_id] ?? "").trim().split(/\s+/)[0] || null : null;
      return { valid, student_first_name: name, notice_version: CONSENT_NOTICE_VERSION, already };
    },
  }),

  defineAction("guardian.decide", {
    input: (raw) => {
      const o = v.object(raw);
      return {
        token: tokenInput(raw),
        guardian_name: v.text(o.guardian_name, "guardian_name", { min: 2, max: 120 }),
        relation: v.text(o.relation, "relation", { min: 2, max: 60 }),
        decision: v.oneOf(o.decision, "decision", ["granted", "declined"] as const),
      };
    },
    scope: (ctx, input) => guardianLink(ctx, input.token),
    handler: async (ctx, input, link) => {
      const { store } = ctx;
      const now = store.now();
      if (!link || link.used_at !== null || link.expires_at <= now) throw conflict("link_not_valid");
      // The link works once: whoever uses it first decides.
      const claimed = await store.update("eu_guardian_links", link.id, { used_at: now }, { used_at: null });
      if (!claimed) throw conflict("link_not_valid");
      await store.insert(
        "eu_consents",
        consentRow(store, link.student_id, {
          scope: "ai_processing",
          decision: input.decision === "granted" ? "granted" : "withdrawn",
          basis: "guardian",
          recorded_by: null,
          evidence: { guardian_name: input.guardian_name, relation: input.relation },
        }),
      );
      await audit(ctx, { action: input.decision === "granted" ? "consent.record" : "consent.withdraw", role: "system", target: "eu_student", id: link.student_id, details: { scope: "ai_processing", basis: "guardian" } });
      return { ok: true as const };
    },
  }),
];
