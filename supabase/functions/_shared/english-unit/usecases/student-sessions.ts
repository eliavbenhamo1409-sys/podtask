/**
 * A student's session, action by action: creating it, the locked form, the
 * steps, recording, submitting, help, finishing, evaluating, the results.
 *
 * The rules that hold everywhere in this file:
 *
 * - The mode is on the session row and is checked here, on the server
 *   (`modes.ts`). Help, a retry or another set are refused in exam mode
 *   whatever a screen sends.
 * - Every action starts by settling the session (`settleSession`): an exam
 *   whose time ran out and that its browser never closed is closed first.
 * - Time and ids come from the store. One `now` is taken per action.
 * - What an answer is when it is submitted is decided from what the server
 *   saw happen (`sessions/availability.ts`), never from the absence of a file.
 * - `student.session_view` creates nothing. The open response of a slot is
 *   created by the action that makes the slot current.
 * - A student reaches a session or a response only through `ownSession` and
 *   `ownResponse`; nobody's id is ever read from the input.
 */
import { defineAction, type ActionContext, type RegisteredAction } from "../api/registry.ts";
import { actorOf, ownResponse, ownSession, ownStudent } from "../api/scope.ts";
import type { SessionStartInput, SessionSummaryView, SessionView, SubmitReason } from "../api/types.ts";
import * as v from "../api/validate.ts";
import { COBE_EXAM } from "../cobe-structure.ts";
import { loadConsent, mayRecord } from "../consent.ts";
import { questionSetUsable } from "../content-rules.ts";
import { fullSimulationBlockers, simulationBlockers, usableClips, usableSets } from "../content-select.ts";
import { goalFor, learnerSkill } from "../memory/skills.ts";
import { assertHelpAllowed, assertKindAllowed, assistanceLevel, modePolicy } from "../modes.ts";
import { activeRubric } from "../rubric-registry.ts";
import { EU_LIMITS, EU_PATHS } from "../services.ts";
import { conflict, forbidden, invalid, type EuStore } from "../store.ts";
import type { EuResponseRow, EuSessionRow, FormSlot, HelpAction, IsoTime, RecordingSignal, ResponseEvent, SessionGoal, SessionKind } from "../tables.ts";
import { EXAM_PARTS, PART_OF_RESPONSE, SESSION_MODES, type ExamPart, type SessionMode } from "../types.ts";
import { liveVoiceView, loadSessionResult, sessionPart, sessionSummary } from "../views/shared.ts";
import { decideAvailability } from "../sessions/availability.ts";
import { buildPartSlots, buildSimulationForm, loadUsage, swapSlot } from "../sessions/form.ts";
import { buildResultsView, resultsVisible } from "../sessions/results-view.ts";
import { clockExpired, examLimitSeconds, extraTimePercent, sessionEnded, SESSION_RULES, WAV_HEADER_BYTES } from "../sessions/rules.ts";
import { blankResponse, buildSessionView, closeSlot, currentSlot, isSubmitted, latestAttempts, settleSession } from "../sessions/view.ts";
import { evaluationDepsFor } from "./evaluation-deps.ts";
import { evaluateStoredResponse } from "./evaluation.ts";

const SESSION_KINDS = ["intro", "part", "focus", "simulation"] as const satisfies readonly SessionKind[];
const HELP_ACTIONS = ["repeat_question", "explain_question", "help", "retry"] as const satisfies readonly HelpAction[];
const SUBMIT_REASONS = ["done", "skipped", "time_expired"] as const satisfies readonly SubmitReason[];

/** The goal of a part's session when the student's own goal does not belong to that part. */
const DEFAULT_GOAL: Record<ExamPart, string> = { A: "answer_both_questions", B: "present_project", C: "retell_clip" };

type Ctx = Pick<ActionContext, "store" | "services">;

/* ------------------------------ inputs ------------------------------ */

function sessionIdInput(raw: unknown): { session_id: string } {
  return { session_id: v.uuid(v.object(raw).session_id, "session_id") };
}

function responseIdInput(raw: unknown): { response_id: string } {
  return { response_id: v.uuid(v.object(raw).response_id, "response_id") };
}

function signalInput(value: unknown): RecordingSignal {
  const o = v.object(value, "signal");
  return {
    peak_dbfs: v.number(o.peak_dbfs, "signal_peak_dbfs", { min: -400, max: 10 }),
    rms_dbfs: v.number(o.rms_dbfs, "signal_rms_dbfs", { min: -400, max: 10 }),
    clipping_ratio: v.number(o.clipping_ratio, "signal_clipping_ratio", { min: 0, max: 1 }),
  };
}

/* ------------------------------ shared steps ------------------------------ */

async function sessionResponses(store: EuStore, sessionId: string): Promise<EuResponseRow[]> {
  return await store.find("eu_responses", { where: { session_id: sessionId }, orderBy: "created_at" });
}

/** Settles the session of a response-scoped action, and reads the response again if settling closed it. */
async function settled(ctx: Ctx, scope: { response: EuResponseRow; session: EuSessionRow }, now: IsoTime): Promise<{ response: EuResponseRow; session: EuSessionRow }> {
  const session = await settleSession(ctx.store, scope.session, now);
  if (session === scope.session) return scope;
  return { session, response: (await ctx.store.get("eu_responses", scope.response.id)) ?? scope.response };
}

function requireActive(session: Pick<EuSessionRow, "status">): void {
  if (session.status === "active") return;
  // Only a timed session is ever interrupted: its time ran out.
  if (session.status === "interrupted") throw conflict("time_expired");
  throw conflict(session.status === "created" ? "session_not_begun" : "session_ended");
}

function event(type: ResponseEvent["type"], at: IsoTime, detail?: string): ResponseEvent {
  return detail ? { type, at, detail } : { type, at };
}

/** Every storage path an answer's recordings can have, committed or not. */
function recordingPaths(session: Pick<EuSessionRow, "id" | "student_id">, response: Pick<EuResponseRow, "id" | "files">): string[] {
  const paths = new Set(response.files.map((file) => file.path));
  for (let index = 1; index <= COBE_EXAM.maxAudioFilesPerQuestion; index++) paths.add(EU_PATHS.recording(session.student_id, session.id, response.id, index));
  return [...paths];
}

/**
 * Makes a slot's answer ready to record: creates its open response, or
 * points an empty one left by a swap at the set now chosen (it becomes a
 * fresh answer: the help and the log of the other set do not follow it).
 */
async function openResponse(store: EuStore, session: EuSessionRow, slot: FormSlot, latest: EuResponseRow | undefined, now: IsoTime): Promise<void> {
  const chosen = slot.chosen;
  if (!chosen) return;
  if (!latest) {
    await store.insert("eu_responses", blankResponse(store, session, slot.response, chosen, 1, now));
    return;
  }
  if (latest.status !== "open" || latest.question_set_id === chosen.question_set_id || latest.files.length > 0) return;
  await store.update(
    "eu_responses",
    latest.id,
    { question_set_id: chosen.question_set_id, content_version: chosen.content_version, assistance: { level: "independent", events: [] }, log: [], signal: null },
    { status: "open" },
  );
}

/** After an answer was closed: opens the next slot's answer, or completes the session when no slot is left. */
async function advance(store: EuStore, session: EuSessionRow, now: IsoTime): Promise<EuSessionRow> {
  const latest = latestAttempts(await sessionResponses(store, session.id));
  const slot = currentSlot(session.form, latest);
  if (slot) {
    await openResponse(store, session, slot, latest.get(slot.response), now);
    return session;
  }
  return (await store.update("eu_sessions", session.id, { status: "completed", ended_at: now }, { status: "active" })) ?? (await store.get("eu_sessions", session.id)) ?? session;
}

/**
 * Closes every slot that has no submitted answer and completes the session.
 * Each slot is decided by the availability table: a recorded answer counts,
 * a recording that never arrived is a technical failure, and only a slot
 * with nothing at all becomes "missing", with the reason in its log.
 */
async function closeRemaining(store: EuStore, session: EuSessionRow, reason: "skipped" | "time_expired", now: IsoTime): Promise<EuSessionRow> {
  const latest = latestAttempts(await sessionResponses(store, session.id));
  for (const slot of session.form) {
    const row = latest.get(slot.response) ?? null;
    if (isSubmitted(row)) continue;
    const decision = decideAvailability({ files: row ? row.files.length : 0, log: row ? row.log : [], reason });
    if (!decision.ok) continue;
    await closeSlot(store, session, slot, row, { availability: decision.availability, event: decision.event }, now);
  }
  return (await store.update("eu_sessions", session.id, { status: "completed", ended_at: now }, { status: "active" })) ?? (await store.get("eu_sessions", session.id)) ?? session;
}

/**
 * Ends a learning or practice session. Nothing unanswered becomes a zero
 * here: an open answer that was recorded is submitted as it is, one whose
 * recording never arrived as a technical failure, and one with nothing in
 * it is removed. The session is "completed" when every slot then has a
 * submitted answer, otherwise "abandoned".
 */
async function endOpenSession(ctx: Ctx, session: EuSessionRow, now: IsoTime): Promise<EuSessionRow> {
  const { store } = ctx;
  for (const row of await sessionResponses(store, session.id)) {
    if (row.status !== "open") continue;
    const decision = decideAvailability({ files: row.files.length, log: row.log, reason: "done" });
    if (decision.ok) {
      await store.update("eu_responses", row.id, { availability: decision.availability, status: "submitted", submitted_at: now }, { status: "open" });
    } else {
      await ctx.services.recordings.remove(recordingPaths(session, row));
      await store.remove("eu_responses", row.id);
    }
  }
  const latest = latestAttempts(await sessionResponses(store, session.id));
  const begun = session.status !== "created";
  const status: EuSessionRow["status"] = begun && currentSlot(session.form, latest) === null ? "completed" : "abandoned";
  return (await store.update("eu_sessions", session.id, { status, ended_at: now })) ?? session;
}

/** The request names a topic or a clip that an open session of the same part does not have (and that could be given). */
async function asksForOtherContent(store: EuStore, open: EuSessionRow, input: SessionStartInput): Promise<boolean> {
  if (modePolicy(open.mode).choice !== "free") return false;
  if (input.video_id) {
    const video = open.form.find((slot) => slot.video !== null)?.video ?? null;
    if (video && video.video_id !== input.video_id) {
      const clips = await usableClips(store, { level: open.unit_level, mode: open.mode });
      if (clips.some((clip) => clip.video.id === input.video_id)) return true;
    }
  }
  if (input.topic) {
    const slot = open.form.find((s) => s.response === "A");
    if (slot) {
      const ids = (slot.chosen ? [slot.chosen] : slot.offered).map((ref) => ref.question_set_id);
      const sets = await usableSets(store, { part: "A", level: open.unit_level, mode: open.mode });
      const has = sets.some((set) => ids.includes(set.id) && set.topic === input.topic);
      if (!has && sets.some((set) => set.topic === input.topic)) return true;
    }
  }
  return false;
}

export async function goalOf(store: EuStore, studentId: string, mode: SessionMode, part: ExamPart | null, focus: string | null): Promise<SessionGoal | null> {
  // An exam has no goal: nothing in it is adapted to the student.
  if (mode === "exam") return null;
  if (focus !== null) return goalFor(focus);
  const profile = await store.get("eu_learning_profiles", studentId);
  const own = profile ? profile.goal : null;
  const skill = own ? learnerSkill(own.skill) : null;
  if (part === null) return own && skill ? own : null;
  if (own && skill && skill.parts.includes(part)) return own;
  return goalFor(DEFAULT_GOAL[part]);
}

/* ------------------------------ the actions ------------------------------ */

export const STUDENT_SESSION_ACTIONS: RegisteredAction[] = [
  defineAction("student.simulation_view", {
    input: v.nothing,
    scope: (ctx) => ownStudent(ctx),
    handler: async (ctx, _input, student) => {
      const { store } = ctx;
      const now = store.now();
      const consent = await loadConsent(store, student.user_id);
      const blockers: string[] = [];
      if (!mayRecord(consent)) blockers.push("notice_not_read");
      blockers.push(...(await simulationBlockers(store, student.unit_level)));

      const sessions = await store.find("eu_sessions", { where: { student_id: student.user_id, kind: "simulation" }, orderBy: "created_at", descending: true, limit: 50 });
      const history: SessionSummaryView[] = [];
      let resume: { session_id: string } | null = null;
      for (const row of sessions) {
        const session = await settleSession(store, row, now);
        // A running simulation is never summarised: its results are not shown before it ends.
        if (!sessionEnded(session)) {
          if (resume === null) resume = { session_id: session.id };
          continue;
        }
        history.push(sessionSummary(await loadSessionResult(store, session)));
      }
      return {
        available: blockers.length === 0,
        blockers,
        // Said before she starts: a simulation on content nobody approved yet ends with no total (results.ts).
        full: blockers.length === 0 && (await fullSimulationBlockers(store, student.unit_level)).length === 0,
        limit_seconds: examLimitSeconds(student),
        extra_time_percent: extraTimePercent(student),
        history,
        resume,
      };
    },
  }),

  defineAction("student.session_start", {
    input: (raw) => {
      const o = v.object(raw);
      const input: SessionStartInput = { kind: v.oneOf(o.kind, "kind", SESSION_KINDS), mode: v.oneOf(o.mode, "mode", SESSION_MODES) };
      const part = v.optional(o.part, (x) => v.oneOf(x, "part", EXAM_PARTS));
      const skill = v.optional(o.skill, (x) => v.text(x, "skill", { min: 1, max: 64 }));
      const topic = v.optional(o.topic, (x) => v.text(x, "topic", { min: 1, max: 64 }));
      const video = v.optional(o.video_id, (x) => v.uuid(x, "video_id"));
      if (part !== undefined) input.part = part;
      if (skill !== undefined) input.skill = skill;
      if (topic !== undefined) input.topic = topic;
      if (video !== undefined) input.video_id = video;
      return input;
    },
    scope: (ctx) => ownStudent(ctx),
    handler: async (ctx, input, student) => {
      const { store } = ctx;
      const now = store.now();
      if (student.onboarded_at === null) throw invalid("not_onboarded");
      assertKindAllowed(input.mode, input.kind);
      const consent = await loadConsent(store, student.user_id);
      if (!mayRecord(consent)) throw forbidden("notice_not_read");
      const voice = liveVoiceView(input.mode, consent, ctx.services);

      let part: ExamPart | null = null;
      let focus: string | null = null;
      if (input.kind === "part") {
        if (!input.part) throw invalid("part_required");
        part = input.part;
      } else if (input.kind === "focus") {
        const skill = input.skill ? learnerSkill(input.skill) : null;
        if (!skill) throw invalid("skill_not_known");
        part = input.part && skill.parts.includes(input.part) ? input.part : skill.parts[0];
        focus = skill.id;
      } else if (input.kind === "intro" && !voice.available) {
        // The first conversation is a conversation: without a live voice there is nothing to hold it with.
        throw forbidden("live_voice_unavailable");
      }

      // A session of the same kind, mode and part that is still open is the one she gets back.
      const mine = await store.find("eu_sessions", { where: { student_id: student.user_id, kind: input.kind, mode: input.mode }, orderBy: "created_at", descending: true });
      for (const row of mine) {
        if (sessionEnded(row)) continue;
        const open = await settleSession(store, row, now);
        if (sessionEnded(open) || sessionPart(open) !== part) continue;
        if (focus !== null && (!open.goal || open.goal.skill !== focus)) continue;
        if (input.kind !== "simulation" && (open.unit_level !== student.unit_level || (await asksForOtherContent(store, open, input)))) {
          // She asked for something this session does not have: it is closed, and a new one is made.
          await endOpenSession(ctx, open, now);
          continue;
        }
        return { session_id: open.id };
      }

      const level = student.unit_level;
      const usage = await loadUsage(store, student.user_id);
      let form: FormSlot[] = [];
      if (input.kind === "simulation") form = await buildSimulationForm(store, level, usage);
      else if (part !== null) form = await buildPartSlots(store, part, { level, mode: input.mode, topic: input.topic, videoId: input.video_id }, usage);

      const policy = modePolicy(input.mode);
      const session: EuSessionRow = {
        id: store.newId(),
        student_id: student.user_id,
        mode: input.mode,
        kind: input.kind,
        unit_level: level,
        rubric_id: activeRubric(level).id,
        form,
        goal: await goalOf(store, student.user_id, input.mode, part, focus),
        status: "created",
        // No generative voice takes part in an exam. Elsewhere Aria speaks live only when she can for this student now.
        voice_engine: policy.liveVoice && voice.available && voice.engine ? voice.engine : "none",
        time_limit_seconds: policy.timed ? examLimitSeconds(student) : null,
        started_at: null,
        ended_at: null,
        created_at: now,
      };
      await store.insert("eu_sessions", session);
      return { session_id: session.id };
    },
  }),

  defineAction("student.session_view", {
    input: sessionIdInput,
    scope: (ctx, input) => ownSession(ctx, input.session_id),
    handler: async (ctx, _input, row) => {
      const now = ctx.store.now();
      return await buildSessionView(ctx, await settleSession(ctx.store, row, now), now);
    },
  }),

  defineAction("student.session_begin", {
    input: sessionIdInput,
    scope: (ctx, input) => ownSession(ctx, input.session_id),
    handler: async (ctx, _input, row) => {
      const { store } = ctx;
      const now = store.now();
      let session = await settleSession(store, row, now);
      if (sessionEnded(session)) throw conflict(session.status === "interrupted" ? "time_expired" : "session_ended");
      if (session.status === "created") {
        // The clock of a timed session starts here.
        session = (await store.update("eu_sessions", session.id, { status: "active", started_at: now }, { status: "created" })) ?? (await store.get("eu_sessions", session.id)) ?? session;
      }
      // Beginning again changes nothing; it only makes sure the current answer is open.
      const latest = latestAttempts(await sessionResponses(store, session.id));
      const slot = currentSlot(session.form, latest);
      if (slot) await openResponse(store, session, slot, latest.get(slot.response), now);
      return await buildSessionView(ctx, session, now);
    },
  }),

  defineAction("student.set_choose", {
    input: (raw) => {
      const o = v.object(raw);
      return { session_id: v.uuid(o.session_id, "session_id"), set_id: v.uuid(o.set_id, "set_id") };
    },
    scope: (ctx, input) => ownSession(ctx, input.session_id),
    handler: async (ctx, input, row) => {
      const { store } = ctx;
      const now = store.now();
      const session = await settleSession(store, row, now);
      requireActive(session);
      const latest = latestAttempts(await sessionResponses(store, session.id));
      const slot = currentSlot(session.form, latest);
      if (!slot) throw conflict("nothing_to_choose");
      if (slot.chosen) {
        // Chosen once. The same choice again changes nothing; another one is refused.
        if (slot.chosen.question_set_id !== input.set_id) throw conflict("already_chosen");
        await openResponse(store, session, slot, latest.get(slot.response), now);
        return await buildSessionView(ctx, session, now);
      }
      const ref = slot.offered.find((offered) => offered.question_set_id === input.set_id);
      if (!ref) throw invalid("set_not_offered");
      if (clockExpired(session, now)) throw conflict("time_expired");
      const chosen: FormSlot = { ...slot, chosen: ref };
      const form = session.form.map((s) => (s.response === slot.response ? chosen : s));
      const updated = await store.update("eu_sessions", session.id, { form }, { status: "active", form: session.form });
      if (!updated) throw conflict("already_chosen");
      await openResponse(store, updated, chosen, latest.get(slot.response), now);
      return await buildSessionView(ctx, updated, now);
    },
  }),

  defineAction("student.set_swap", {
    input: sessionIdInput,
    scope: (ctx, input) => ownSession(ctx, input.session_id),
    handler: async (ctx, _input, row) => {
      const { store } = ctx;
      const now = store.now();
      const session = await settleSession(store, row, now);
      // The exam form is locked: the student chooses one of the two sets she was given, nothing else.
      if (modePolicy(session.mode).choice !== "free") throw forbidden("swap_not_in_this_mode");
      requireActive(session);
      const latest = latestAttempts(await sessionResponses(store, session.id));
      const slot = currentSlot(session.form, latest);
      if (!slot) throw conflict("nothing_to_swap");
      const open = latest.get(slot.response);
      if (open && open.files.length > 0) throw conflict("answer_has_recording");
      const swapped = await swapSlot(store, session, slot, await loadUsage(store, session.student_id));
      const form = session.form.map((s) => (s.response === slot.response ? swapped : s));
      const updated = await store.update("eu_sessions", session.id, { form }, { status: "active", form: session.form });
      if (!updated) throw conflict("session_changed");
      // When the new slot is already chosen (Part B, or a single set), the empty answer follows it at once.
      if (open) await openResponse(store, updated, swapped, open, now);
      else if (swapped.chosen) await openResponse(store, updated, swapped, undefined, now);
      return await buildSessionView(ctx, updated, now);
    },
  }),

  defineAction("student.recording_start", {
    input: responseIdInput,
    scope: (ctx, input) => ownResponse(ctx, input.response_id),
    handler: async (ctx, _input, scope) => {
      const { store } = ctx;
      const now = store.now();
      const { response, session } = await settled(ctx, scope, now);
      requireActive(session);
      if (response.status !== "open") throw conflict("answer_not_open");
      if (clockExpired(session, now)) throw conflict("time_expired");
      if (response.files.length >= COBE_EXAM.maxAudioFilesPerQuestion) throw conflict("too_many_files");
      if (response.log.length >= SESSION_RULES.maxEventsPerAnswer) throw conflict("too_many_attempts");
      // The notice has to be on record when the recording is made, not only when the session was created.
      if (!mayRecord(await loadConsent(store, session.student_id))) throw forbidden("notice_not_read");
      const index = response.files.length + 1;
      const logged = await store.update("eu_responses", response.id, { log: [...response.log, event("recording_started", now)] }, { status: "open" });
      if (!logged) throw conflict("answer_not_open");
      const upload = await ctx.services.recordings.createUpload(EU_PATHS.recording(session.student_id, session.id, response.id, index), {
        contentType: "audio/wav",
        maxBytes: EU_LIMITS.recordingMaxBytes,
      });
      return { upload, file_index: index };
    },
  }),

  defineAction("student.recording_commit", {
    input: (raw) => {
      const o = v.object(raw);
      return {
        response_id: v.uuid(o.response_id, "response_id"),
        path: v.text(o.path, "path", { min: 1, max: 400, trim: false }),
        bytes: v.integer(o.bytes, "bytes", { min: 0, max: EU_LIMITS.recordingMaxBytes }),
        duration_ms: Math.round(v.number(o.duration_ms, "duration_ms", { min: 0, max: 3_600_000 })),
        signal: v.nullable(o.signal, signalInput),
      };
    },
    scope: (ctx, input) => ownResponse(ctx, input.response_id),
    handler: async (ctx, input, scope) => {
      const { store } = ctx;
      const now = store.now();
      // Past the limit and its grace the exam has been settled as interrupted: `requireActive` refuses with "time_expired".
      const { response, session } = await settled(ctx, scope, now);
      requireActive(session);
      if (response.status !== "open") throw conflict("answer_not_open");
      // The same commit again (a reply that was lost on the way) changes nothing.
      if (response.files.some((file) => file.path === input.path)) return { files: response.files.length };
      if (response.files.length >= COBE_EXAM.maxAudioFilesPerQuestion) throw conflict("too_many_files");
      // The server chose the path; the browser only sends it back.
      const expected = EU_PATHS.recording(session.student_id, session.id, response.id, response.files.length + 1);
      if (input.path !== expected) throw invalid("path_not_expected");
      const stored = await ctx.services.recordings.stat(expected);
      if (!stored) throw conflict("recording_not_uploaded");
      // The size is the stored object's, never the one the browser reports.
      if (stored.bytes <= WAV_HEADER_BYTES) throw invalid("recording_empty");
      if (stored.bytes > EU_LIMITS.recordingMaxBytes) {
        await ctx.services.recordings.remove([expected]);
        throw invalid("recording_too_large");
      }
      const files = [...response.files, { path: expected, mime: "audio/wav", bytes: stored.bytes, duration_ms: input.duration_ms }];
      const saved = await store.update("eu_responses", response.id, { files, signal: input.signal ?? response.signal }, { status: "open" });
      if (!saved) throw conflict("answer_not_open");
      return { files: files.length };
    },
  }),

  defineAction("student.recording_failed", {
    input: (raw) => {
      const o = v.object(raw);
      return { response_id: v.uuid(o.response_id, "response_id"), detail: v.text(o.detail, "detail", { max: 300 }) };
    },
    scope: (ctx, input) => ownResponse(ctx, input.response_id),
    handler: async (ctx, input, scope) => {
      const { store } = ctx;
      const now = store.now();
      const { response, session } = await settled(ctx, scope, now);
      requireActive(session);
      if (response.status !== "open") throw conflict("answer_not_open");
      if (response.log.length < SESSION_RULES.maxEventsPerAnswer) {
        await store.update("eu_responses", response.id, { log: [...response.log, event("upload_failed", now, input.detail)] }, { status: "open" });
      }
      return { ok: true as const };
    },
  }),

  defineAction("student.answer_discard", {
    input: responseIdInput,
    scope: (ctx, input) => ownResponse(ctx, input.response_id),
    handler: async (ctx, _input, scope) => {
      const { store } = ctx;
      const now = store.now();
      const { response, session } = await settled(ctx, scope, now);
      requireActive(session);
      if (response.status !== "open") throw conflict("answer_not_open");
      // Once the time is over nothing can be recorded again, so nothing is deleted either.
      if (clockExpired(session, now)) throw conflict("time_expired");
      // Storage first: a deleted answer leaves no recording behind, committed or not.
      await ctx.services.recordings.remove(recordingPaths(session, response));
      if (response.files.length > 0) {
        // Deleting an answer deletes all of its files (as in the exam). Only a deleted ANSWER is logged:
        // with no file there was none, and what the log says about a recording that never arrived stays true.
        await store.update("eu_responses", response.id, { files: [], signal: null, log: [...response.log, event("discarded", now)] }, { status: "open" });
      }
      return { files: 0 };
    },
  }),

  defineAction("student.answer_submit", {
    input: (raw) => {
      const o = v.object(raw);
      return { response_id: v.uuid(o.response_id, "response_id"), reason: v.oneOf(o.reason, "reason", SUBMIT_REASONS) };
    },
    scope: (ctx, input) => ownResponse(ctx, input.response_id),
    handler: async (ctx, input, scope) => {
      const { store } = ctx;
      const now = store.now();
      const { response, session } = await settled(ctx, scope, now);
      // Submitted already (an earlier call, or closed together with the session): nothing changes.
      if (response.status !== "open") return await buildSessionView(ctx, session, now);
      requireActive(session);
      // "The time ran out" is the server's clock to say. A browser may be a few seconds early, never more.
      if (input.reason === "time_expired" && !clockExpired(session, now, SESSION_RULES.clockToleranceSeconds)) throw conflict("time_not_expired");
      const decision = decideAvailability({ files: response.files.length, log: response.log, reason: input.reason });
      if (!decision.ok) throw invalid(decision.code);
      const log = decision.event ? [...response.log, event(decision.event, now)] : response.log;
      const submitted = await store.update("eu_responses", response.id, { availability: decision.availability, log, status: "submitted", submitted_at: now }, { status: "open" });
      if (!submitted) return await buildSessionView(ctx, session, now);
      // When the time is over nothing more can be recorded: whatever is left is closed with this answer.
      const over = input.reason === "time_expired" || clockExpired(session, now);
      const next = over ? await closeRemaining(store, session, "time_expired", now) : await advance(store, session, now);
      return await buildSessionView(ctx, next, now);
    },
  }),

  defineAction("student.clip_failed", {
    input: (raw) => {
      const o = v.object(raw);
      return { session_id: v.uuid(o.session_id, "session_id"), detail: v.text(o.detail, "detail", { max: 300 }) };
    },
    scope: (ctx, input) => ownSession(ctx, input.session_id),
    handler: async (ctx, input, row) => {
      const { store } = ctx;
      const now = store.now();
      const session = await settleSession(store, row, now);
      requireActive(session);
      const latest = latestAttempts(await sessionResponses(store, session.id));
      const slot = currentSlot(session.form, latest);
      if (!slot || PART_OF_RESPONSE[slot.response] !== "C") throw conflict("no_clip_in_this_step");
      // A clip that cannot be played takes every Part C answer not yet given with it. It is never counted against the student.
      for (const other of session.form) {
        if (PART_OF_RESPONSE[other.response] !== "C") continue;
        const answer = latest.get(other.response) ?? null;
        if (isSubmitted(answer)) continue;
        await closeSlot(store, session, other, answer, { availability: "content_unavailable", event: "clip_failed", detail: input.detail }, now);
      }
      const next = clockExpired(session, now) ? await closeRemaining(store, session, "time_expired", now) : await advance(store, session, now);
      return await buildSessionView(ctx, next, now);
    },
  }),

  defineAction("student.prompt_fallback", {
    input: (raw) => {
      const o = v.object(raw);
      return { response_id: v.uuid(o.response_id, "response_id"), detail: v.text(o.detail, "detail", { max: 300 }) };
    },
    scope: (ctx, input) => ownResponse(ctx, input.response_id),
    handler: async (ctx, input, scope) => {
      const { store } = ctx;
      const now = store.now();
      const { response, session } = await settled(ctx, scope, now);
      // Information for the teacher who listens later, and nothing else: it is not evidence of anything
      // about the answer (`availability.ts` never reads it), and it changes no score and no clock.
      // Recorded once per answer, and only where the wording is not shown anyway.
      if (session.status !== "active" || response.status !== "open") return { ok: true as const };
      if (modePolicy(session.mode).questionText === "shown") return { ok: true as const };
      if (response.log.some((entry) => entry.type === "prompt_shown_in_writing")) return { ok: true as const };
      if (response.log.length < SESSION_RULES.maxEventsPerAnswer) {
        await store.update("eu_responses", response.id, { log: [...response.log, event("prompt_shown_in_writing", now, input.detail)] }, { status: "open" });
      }
      return { ok: true as const };
    },
  }),

  defineAction("student.help", {
    input: (raw) => {
      const o = v.object(raw);
      return { response_id: v.uuid(o.response_id, "response_id"), action: v.oneOf(o.action, "action", HELP_ACTIONS) };
    },
    scope: (ctx, input) => ownResponse(ctx, input.response_id),
    handler: async (ctx, input, scope) => {
      const { store } = ctx;
      // The mode decides first, before anything about the answer is looked at.
      assertHelpAllowed(scope.session.mode, input.action);
      const now = store.now();
      const { response, session } = await settled(ctx, scope, now);

      if (input.action === "retry") {
        // Before an answer is submitted there is nothing to try again: the student deletes it and records it again.
        if (response.status === "open") throw conflict("answer_not_submitted");
        if (session.status === "created" || session.status === "interrupted") throw conflict("session_ended");
        const latest = latestAttempts(await sessionResponses(store, session.id)).get(response.response_key);
        if (!latest) throw conflict("answer_not_submitted");
        // A new attempt is already open: asking again opens no other.
        if (latest.status === "open") return await buildSessionView(ctx, session, now);
        if (latest.id !== response.id) throw conflict("not_latest_attempt");
        if (latest.attempt >= SESSION_RULES.maxAttemptsPerAnswer) throw conflict("too_many_attempts");
        const set = await store.get("eu_question_sets", latest.question_set_id);
        if (!set || !questionSetUsable(set, session.mode)) throw conflict("content_withdrawn");
        // The help she already had on this set is still help on the new attempt, and so it stays on its record.
        const events = [...latest.assistance.events, { action: input.action, at: now }].slice(-SESSION_RULES.maxEventsPerAnswer);
        await store.insert("eu_responses", {
          ...blankResponse(store, session, latest.response_key, { question_set_id: latest.question_set_id, content_version: latest.content_version }, latest.attempt + 1, now),
          assistance: { level: assistanceLevel(events), events },
        });
        const active = session.status === "active" ? session : ((await store.update("eu_sessions", session.id, { status: "active", ended_at: null })) ?? session);
        return await buildSessionView(ctx, active, now);
      }

      requireActive(session);
      if (response.status !== "open") throw conflict("answer_not_open");
      if (response.assistance.events.length < SESSION_RULES.maxEventsPerAnswer) {
        const events = [...response.assistance.events, { action: input.action, at: now }];
        await store.update("eu_responses", response.id, { assistance: { level: assistanceLevel(events), events } }, { status: "open" });
      }
      // The view reveals what was asked for and no more: "explain_question" the simpler wording,
      // "help" the ideas and the language, "repeat_question" nothing.
      return await buildSessionView(ctx, session, now);
    },
  }),

  defineAction("student.session_finish", {
    input: (raw) => {
      const o = v.object(raw);
      const input: { session_id: string; skip_rest?: boolean } = { session_id: v.uuid(o.session_id, "session_id") };
      const skip = v.optional(o.skip_rest, (x) => v.boolean(x, "skip_rest"));
      if (skip !== undefined) input.skip_rest = skip;
      return input;
    },
    scope: (ctx, input) => ownSession(ctx, input.session_id),
    handler: async (ctx, input, row) => {
      const { store } = ctx;
      const now = store.now();
      const session = await settleSession(store, row, now);
      // What the screen does next: the results when the ended session holds an answer, otherwise the unit's home.
      const ended = async () => ({ ok: true as const, results: (await sessionResponses(store, session.id)).some((response) => response.status !== "open") });
      // Finishing what has ended changes nothing.
      if (sessionEnded(session)) return await ended();
      if (session.status === "created" || !modePolicy(session.mode).timed) {
        // A session that never began ends with nothing in it; a learning or practice session never turns what is left into a zero.
        // An attempt opened again and left empty is dropped, so the answer before it stands.
        await endOpenSession(ctx, session, now);
        return await ended();
      }
      // An exam. Once its time is over there is nothing left to protect: what remains is closed as out of time.
      if (clockExpired(session, now)) {
        await closeRemaining(store, session, "time_expired", now);
        return await ended();
      }
      // With time left, parts are skipped only when the student says so.
      if (input.skip_rest !== true) throw conflict("answers_remaining");
      await closeRemaining(store, session, "skipped", now);
      return await ended();
    },
  }),

  defineAction("student.evaluate", {
    input: responseIdInput,
    scope: (ctx, input) => ownResponse(ctx, input.response_id),
    handler: async (ctx, _input, { response, session }) => {
      const { store } = ctx;
      if (response.status === "open") throw conflict("answer_not_submitted");
      if (!modePolicy(session.mode).assessed) return { status: "skipped" as const };
      // What the evaluation may use is decided by her consent: without AI consent no provider is handed over at all.
      const deps = evaluationDepsFor(ctx.services, await loadConsent(store, session.student_id));
      const result = await evaluateStoredResponse(store, deps, response.id);
      if (result.status === "evaluated" && !result.reused) {
        try {
          const evaluated = (await store.get("eu_responses", response.id)) ?? response;
          await ctx.hooks.afterEvaluation({ store, services: ctx.services, session, response: evaluated, evaluation: result.evaluation });
        } catch {
          // Feedback and learning evidence follow an evaluation; their failure never fails it.
        }
      }
      return { status: result.status };
    },
  }),

  defineAction("student.results_view", {
    input: sessionIdInput,
    scope: (ctx, input) => ownSession(ctx, input.session_id),
    handler: async (ctx, _input, row) => {
      const now = ctx.store.now();
      return await buildResultsView(ctx.store, await settleSession(ctx.store, row, now));
    },
  }),

  defineAction("student.review_request", {
    input: (raw) => {
      const o = v.object(raw);
      return { response_id: v.uuid(o.response_id, "response_id"), reason: v.text(o.reason, "reason", { min: 1, max: 1000 }) };
    },
    scope: (ctx, input) => ownResponse(ctx, input.response_id),
    handler: async (ctx, input, scope) => {
      const { store } = ctx;
      const now = store.now();
      const { response, session } = await settled(ctx, scope, now);
      // The same conditions under which the results screen offers it.
      if (!modePolicy(session.mode).assessed || !resultsVisible(session) || response.current_evaluation_id === null) throw conflict("review_not_available");
      if (response.review_requested !== null) throw conflict("review_already_requested");
      const saved = await store.update("eu_responses", response.id, { review_requested: { at: now, reason: input.reason } }, { review_requested: null });
      if (!saved) throw conflict("review_already_requested");
      // The audit row says that it happened; the student's words stay on the response.
      await store.insert("eu_audit_log", {
        id: store.newId(),
        at: now,
        actor_id: actorOf(ctx).userId,
        actor_role: "student",
        action: "review.request",
        target_type: "eu_response",
        target_id: response.id,
        details: { session_id: session.id },
      });
      return { ok: true as const };
    },
  }),
];

/** For the tests of the view type only: a session view is what every step-changing action returns. */
export type { SessionView };
