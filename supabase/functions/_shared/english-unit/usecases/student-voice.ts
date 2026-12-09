/**
 * Aria's live voice in a session, the natural reading of a step's fixed
 * lines, and the timings a browser reports about the voice.
 *
 * `student.session_voice` hands the browser a grant for a live conversation
 * with Aria, with prompts the server builds for this session
 * (`voice/instructions.ts`). The mode decides first: no generative voice
 * model takes part in an exam (`modes.ts`), so an exam gets no grant and the
 * provider is never called. Then the gate every screen shows
 * (`liveVoiceView`): AI consent on record now, the current notice read
 * (it names the provider), and a provider configured. The `voice_engine`
 * the session was created with decides nothing. On GPT-Live the browser
 * sends its WebRTC offer and the grant is the provider's answer; on
 * Realtime it is a short-lived client secret.
 *
 * A grant goes to her browser once. It is never stored or logged, and the
 * audit log records only that one was handed out (`voice.grant`); those rows
 * are what limits a session's grants.
 *
 * `student.read_aloud` reads one fixed line of the step on screen in a
 * natural voice: the line is taken from the session's own view on the
 * server, never from the browser, so nothing else can be read with it. It
 * is held to the live voice's gate (learning and practice only, AI consent,
 * the notice), although only the line is sent: the notice promises no model
 * hears anything in a session without that consent, and this keeps the
 * promise simple.
 *
 * In an exam the provider is never called, whatever is configured and
 * whatever she consented to. A simulation plays only lines recorded in
 * advance (`voice/recorded.ts`), and only when every line it reads is
 * recorded; otherwise the device voice reads them, as written. A recording
 * is the same for every student and nothing of hers is sent for it, so it
 * asks for no consent.
 *
 * `student.voice_metric` stores one timing of a live voice session, for the
 * P50/P95 targets (docs/english-unit/VOICE-PERFORMANCE.md): no audio, no
 * text, bounded values, a bounded number of rows per session.
 */
import { audit } from "../api/audit.ts";
import { defineAction, type RegisteredAction } from "../api/registry.ts";
import { actorOf, ownSession } from "../api/scope.ts";
import type { ReadAloudView, VoiceGrantView } from "../api/types.ts";
import * as v from "../api/validate.ts";
import { loadConsent, mayUseAi, type ConsentState } from "../consent.ts";
import { isApproved, videoUsable } from "../content-rules.ts";
import { assertLiveVoiceAllowed, modePolicy } from "../modes.ts";
import { projectForModels } from "../project/facts.ts";
import type { EuServices, VoiceGrant } from "../services.ts";
import { loadFormContent } from "../sessions/form.ts";
import { sessionEnded } from "../sessions/rules.ts";
import { buildSessionView, currentSlot, isSubmitted, latestAttempts, promptView, revealedSupport, settleSession } from "../sessions/view.ts";
import { conflict, invalid, type EuStore } from "../store.ts";
import type { AnswerKey, EuQuestionSetRow, EuSessionRow, EuVideoRow, EuVoiceMetricRow } from "../tables.ts";
import { PART_OF_RESPONSE } from "../types.ts";
import { SESSION_MINUTES } from "../views/cards.ts";
import { liveVoiceView, sessionPart } from "../views/shared.ts";
import { LIVE_VOICE } from "../voice/live-provider.ts";
import { recordedLine } from "../voice/recorded.ts";
import {
  buildVoicePrompts,
  VOICE_RULES,
  VOICE_TURN,
  type VoiceBrief,
  type VoiceClipBrief,
  type VoiceExpected,
  type VoiceMode,
  type VoiceSetBrief,
  type VoiceSlotBrief,
} from "../voice/instructions.ts";

/** Product decisions (ours): the bounds of a reported timing. The migration's checks hold the same bounds. */
export const VOICE_METRIC_RULES = {
  /** Any timing, in milliseconds: two minutes is far past any target, so more is a broken clock. */
  maxMs: 120_000,
  maxReconnects: 100,
  /** Rows per session: a browser that reports in a loop stops here. */
  maxPerSession: 500,
} as const;

const VOICE_METRICS = ["connect_ms", "first_audio_ms", "response_start_ms", "reconnects"] as const satisfies ReadonlyArray<EuVoiceMetricRow["metric"]>;

function sessionIdInput(raw: unknown): { session_id: string } {
  return { session_id: v.uuid(v.object(raw).session_id, "session_id") };
}

/** Product decision (ours): the most lines a step reads; a step reads at most three per offered set. */
const READ_ALOUD_MAX_INDEX = 19;

/** Base64 without Buffer: the same code runs in Deno and in Node. */
function base64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let at = 0; at < bytes.length; at += chunk) binary += String.fromCharCode(...bytes.subarray(at, at + chunk));
  return btoa(binary);
}

/** The reading voice's gate: the live voice's, with its own provider. */
function readingBlocker(consent: ConsentState, services: Pick<EuServices, "reading">): string | null {
  if (consent.ai !== "granted") return "no_ai_consent";
  if (!mayUseAi(consent)) return "notice_not_read";
  if (!services.reading) return "not_configured";
  return null;
}

/* ------------------------------ the brief ------------------------------ */

/** The elements of one question with their alternatives and, for a clip, their moment. Never the key's notes or guidance: those stay the assessor's. */
function expectedOf(key: AnswerKey, index: 0 | 1): VoiceExpected[] {
  return (key.questions[index]?.expected ?? []).map((e) => ({
    element: e.element,
    open: e.open,
    alternatives: [...e.alternatives],
    time: e.video_time ? { from: e.video_time.from, to: e.video_time.to } : null,
  }));
}

/** A set as Aria may know it in this mode. The confidential bank never leaves the server outside an exam (`promptView` refuses it). */
function setBrief(set: EuQuestionSetRow, mode: VoiceMode): VoiceSetBrief {
  const prompt = promptView(set, mode);
  const learning = mode === "learning";
  return {
    intro: prompt.intro,
    questions: prompt.questions,
    sensitive: prompt.sensitive,
    support: learning ? set.support : null,
    // Only what a person approved is spoken as what a good answer includes.
    expected: learning && isApproved(set) && set.answer_key ? [expectedOf(set.answer_key, 0), expectedOf(set.answer_key, 1)] : null,
  };
}

/** A clip as Aria may know it: its title; what happens in it only in learning mode, and only when a person approved it. */
function clipBrief(video: EuVideoRow, mode: VoiceMode): VoiceClipBrief {
  const known = mode === "learning" && isApproved(video) && videoUsable(video, mode);
  return {
    title: video.title,
    knowledge: known
      ? {
          main_idea: video.main_idea,
          spoken_summary: video.spoken_summary,
          visual_summary: video.visual_summary,
          events: video.events,
          key_facts: video.key_facts,
          vocabulary: video.vocabulary,
        }
      : null,
  };
}

/** Everything Aria is told about this session, read for it now. */
export async function loadVoiceBrief(store: EuStore, session: EuSessionRow, mode: VoiceMode): Promise<VoiceBrief> {
  const policy = modePolicy(mode);
  const hasPartB = session.form.some((slot) => PART_OF_RESPONSE[slot.response] === "B");
  const [content, responses, projects] = await Promise.all([
    loadFormContent(store, session.form),
    store.find("eu_responses", { where: { session_id: session.id } }),
    hasPartB ? store.find("eu_projects", { where: { student_id: session.student_id }, limit: 1 }) : Promise.resolve([]),
  ]);
  const latest = latestAttempts(responses);
  const current = session.status === "active" ? currentSlot(session.form, latest) : null;
  const slots = session.form.map((slot): VoiceSlotBrief => {
    const sets = (slot.chosen ? [slot.chosen] : slot.offered).map((ref) => {
      const set = content.sets.get(ref.question_set_id);
      if (!set) throw conflict("content_withdrawn");
      return setBrief(set, mode);
    });
    const video = slot.video ? (content.videos.get(slot.video.video_id) ?? null) : null;
    const attempt = latest.get(slot.response);
    const chosen = slot.chosen ? content.sets.get(slot.chosen.question_set_id) : undefined;
    return {
      response: slot.response,
      state: isSubmitted(attempt) ? "done" : current !== null && current.response === slot.response ? "current" : "upcoming",
      chosen: slot.chosen !== null,
      sets,
      clip: video ? clipBrief(video, mode) : null,
      // In practice the support reaches Aria as it reaches the screen: what she asked for on this answer, no more.
      revealed: mode === "practice" && chosen && attempt && attempt.status === "open" ? revealedSupport(policy, chosen.support, attempt.assistance.events) : null,
    };
  });
  const part = sessionPart(session);
  return {
    mode,
    kind: session.kind,
    level: session.unit_level,
    part,
    // The goal the session was made with: nothing about her is read again for Aria.
    goal: session.goal,
    minutes: session.kind === "intro" ? SESSION_MINUTES.intro : part ? SESSION_MINUTES[part] : null,
    slots,
    project: projects[0] ? projectForModels(projects[0]) : null,
    // The tool records help on an answer: a session with no answers has nothing to record it on.
    help: session.form.length > 0 ? policy.help : [],
  };
}

/* ------------------------------ the actions ------------------------------ */

export const STUDENT_VOICE_ACTIONS: RegisteredAction[] = [
  defineAction("student.session_voice", {
    input: (raw) => {
      const o = v.object(raw);
      const session_id = v.uuid(o.session_id, "session_id");
      const sdp = v.optional(o.sdp, (value) => v.text(value, "sdp", { min: 1, max: LIVE_VOICE.maxOfferChars, trim: false }));
      return sdp === undefined ? { session_id } : { session_id, sdp };
    },
    scope: (ctx, input) => ownSession(ctx, input.session_id),
    handler: async (ctx, input, found): Promise<VoiceGrantView> => {
      const { store, services } = ctx;
      const now = store.now();
      const session = await settleSession(store, found, now);
      // The mode decides first: in an exam no generative voice takes part, whatever else is true.
      const mode = session.mode;
      if (mode === "exam" || !modePolicy(mode).liveVoice) return { grant: null, reason: "exam_mode" };
      if (sessionEnded(session)) throw conflict("session_ended");
      const voice = liveVoiceView(mode, await loadConsent(store, session.student_id), services);
      if (!voice.available || !services.voice) return { grant: null, reason: voice.reason };

      const recent = await store.find("eu_audit_log", {
        where: { target_type: "eu_session", target_id: session.id, action: "voice.grant" },
        orderBy: "at",
        descending: true,
        limit: VOICE_RULES.grantsPerWindow,
      });
      const oldest = recent[recent.length - 1];
      if (recent.length >= VOICE_RULES.grantsPerWindow && oldest && Date.parse(now) - Date.parse(oldest.at) < VOICE_RULES.grantWindowMs) {
        return { grant: null, reason: "too_many_grants" };
      }

      const engine = services.voice.engine;
      // A Live session is opened with the browser's offer: one that sends none is out of step with the view it was given.
      const offer = input.sdp ?? null;
      if (engine === "live" && offer === null) throw invalid("sdp_required");

      const brief = await loadVoiceBrief(store, session, mode);
      // A grant handed out in this session before: the connection dropped, and Aria comes back rather than greeting again.
      const prompts = buildVoicePrompts(brief, engine, { resumed: recent.length > 0 });
      let grant: VoiceGrant;
      try {
        grant = await services.voice.mint({
          session,
          instructions: prompts.voice,
          backend: prompts.backend,
          greeting: prompts.greeting,
          offer: engine === "live" ? offer : null,
          safety_id: (await services.sha256(`eu-voice:${session.student_id}`)).slice(0, 48),
          turn: { mode: VOICE_TURN[mode] },
          help: brief.help,
          choice: prompts.choice,
        });
      } catch {
        // No voice this time: the screen goes on with written support.
        return { grant: null, reason: "voice_unavailable" };
      }
      if (session.voice_engine === "none") await store.update("eu_sessions", session.id, { voice_engine: grant.engine }, { voice_engine: "none" });
      // That a grant was handed out, never the grant.
      await audit(ctx, { action: "voice.grant", role: "student", target: "eu_session", id: session.id, details: { engine: grant.engine } });
      return { grant, reason: null };
    },
  }),

  defineAction("student.read_aloud", {
    input: (raw) => {
      const o = v.object(raw);
      return { session_id: v.uuid(o.session_id, "session_id"), index: v.integer(o.index, "index", { min: 0, max: READ_ALOUD_MAX_INDEX }) };
    },
    scope: (ctx, input) => ownSession(ctx, input.session_id),
    handler: async (ctx, input, found): Promise<ReadAloudView> => {
      const { store, services } = ctx;
      const now = store.now();
      const session = await settleSession(store, found, now);
      if (sessionEnded(session)) throw conflict("session_ended");
      const recordedOnly = session.mode === "exam" || !modePolicy(session.mode).liveVoice;
      if (!recordedOnly) {
        const blocker = readingBlocker(await loadConsent(store, session.student_id), services);
        if (blocker !== null || !services.reading) return { clip: null, reason: blocker ?? "not_configured" };
      }
      // The line as the screen has it now: nothing the browser sends can be read in its place.
      const view = await buildSessionView({ store, services }, session, now);
      const say = view.step.kind === "finished" ? [] : view.step.say;
      const text = say[input.index];
      if (typeof text !== "string" || text.trim() === "") return { clip: null, reason: "no_line" };
      if (recordedOnly) {
        // An exam plays what was recorded in advance and nothing else: no provider is called from it, and one voice reads all of it or none.
        const recorded = view.recorded_reading ? await recordedLine(store, services, text) : null;
        return recorded ? { clip: { text, audio: recorded.audio, mime: recorded.mime }, reason: null } : { clip: null, reason: "not_recorded" };
      }
      if (!services.reading) return { clip: null, reason: "not_configured" };
      try {
        const clip = await services.reading.read(text);
        return { clip: { text, audio: base64(clip.audio), mime: clip.mime }, reason: null };
      } catch {
        return { clip: null, reason: "reading_unavailable" };
      }
    },
  }),

  defineAction("student.voice_metric", {
    input: (raw) => {
      const o = v.object(raw);
      const metric = v.oneOf(o.metric, "metric", VOICE_METRICS);
      const value =
        metric === "reconnects"
          ? v.integer(o.value, "value", { min: 0, max: VOICE_METRIC_RULES.maxReconnects })
          : v.number(o.value, "value", { min: 0, max: VOICE_METRIC_RULES.maxMs });
      return { session_id: v.uuid(o.session_id, "session_id"), metric, value };
    },
    scope: (ctx, input) => ownSession(ctx, input.session_id),
    handler: async (ctx, input, session) => {
      const { store } = ctx;
      // An exam has no live voice to time.
      assertLiveVoiceAllowed(session.mode);
      if (session.voice_engine === "none") throw conflict("no_live_voice");
      const seen = await store.find("eu_voice_metrics", { where: { session_id: session.id }, limit: VOICE_METRIC_RULES.maxPerSession });
      if (seen.length >= VOICE_METRIC_RULES.maxPerSession) throw conflict("too_many_metrics");
      await store.insert("eu_voice_metrics", { id: store.newId(), session_id: session.id, student_id: actorOf(ctx).userId, metric: input.metric, value: input.value, at: store.now() });
      return { ok: true as const };
    },
  }),
];
