/**
 * Aria's live voice in a session, and the timings a browser reports about it.
 *
 * `student.session_voice` hands the browser a short-lived grant for a live
 * conversation with Aria, with instructions the server builds for this
 * session (`voice/instructions.ts`). The mode decides first: no generative
 * voice model takes part in an exam (`modes.ts`), so an exam gets no grant
 * and the provider is never called. Then the gate every screen shows
 * (`liveVoiceView`): AI consent on record now, and a provider configured.
 * The `voice_engine` the session was created with decides nothing.
 *
 * The grant's secret goes to her browser once. It is never stored or
 * logged, and the audit log records only that a grant was handed out
 * (`voice.grant`); those rows are what limits a session's grants.
 *
 * `student.voice_metric` stores one timing of a live voice session, for the
 * P50/P95 targets (docs/english-unit/VOICE-PERFORMANCE.md): no audio, no
 * text, bounded values, a bounded number of rows per session.
 */
import { audit } from "../api/audit.ts";
import { defineAction, type RegisteredAction } from "../api/registry.ts";
import { actorOf, ownSession } from "../api/scope.ts";
import type { VoiceGrantView } from "../api/types.ts";
import * as v from "../api/validate.ts";
import { loadConsent } from "../consent.ts";
import { isApproved, videoUsable } from "../content-rules.ts";
import { assertLiveVoiceAllowed, modePolicy } from "../modes.ts";
import { projectForModels } from "../project/facts.ts";
import type { VoiceGrant } from "../services.ts";
import { loadFormContent } from "../sessions/form.ts";
import { sessionEnded } from "../sessions/rules.ts";
import { currentSlot, isSubmitted, latestAttempts, promptView, revealedSupport, settleSession } from "../sessions/view.ts";
import { conflict, type EuStore } from "../store.ts";
import type { AnswerKey, EuQuestionSetRow, EuSessionRow, EuVideoRow, EuVoiceMetricRow } from "../tables.ts";
import { PART_OF_RESPONSE } from "../types.ts";
import { SESSION_MINUTES } from "../views/cards.ts";
import { liveVoiceView, sessionPart } from "../views/shared.ts";
import {
  buildVoiceInstructions,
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
    input: sessionIdInput,
    scope: (ctx, input) => ownSession(ctx, input.session_id),
    handler: async (ctx, _input, found): Promise<VoiceGrantView> => {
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

      const brief = await loadVoiceBrief(store, session, mode);
      let grant: VoiceGrant;
      try {
        grant = await services.voice.mint({ session, instructions: buildVoiceInstructions(brief), turn: { mode: VOICE_TURN[mode] }, help: brief.help });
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
