/**
 * live-session: the GPT-Live interview engine (podtask2 experiment).
 *
 * A separate function on purpose. It sits next to `create-realtime-session`
 * and never replaces it: the original product keeps minting Realtime
 * sessions exactly as before, and the room falls back to that path when
 * this one refuses.
 *
 * Actions (POST, authenticated student):
 *   { interviewId, sdp }                        create a Live session
 *   { action: "report", interviewId, metrics }  store the room's measurements
 *
 * Create: the browser sends its WebRTC SDP offer here; this function builds
 * the session (voice prompt, director prompt, tools, greeting) and exchanges
 * the offer with `POST /v1/live/sessions`. The OpenAI key never leaves the
 * server and the browser never sees a client secret; it gets the SDP answer
 * and the session id.
 *
 * Guards are the ones `create-realtime-session` has: the caller owns the
 * interview, the interview is `in_progress`, session creation is rate
 * limited per interview, and one `realtime` capacity slot is held per
 * interview (released by `complete-interview`).
 */
import { CORS_HEADERS, errorResponse, jsonResponse } from "../_shared/cors.ts";
import { serviceClient, userClient } from "../_shared/supabase.ts";
import { buildLivePrompts, type LiveLanguage } from "../_shared/live-instructions.ts";
import { scopeFromPlan } from "../_shared/interview-scope.ts";
import {
  isGuestIdentity,
  isPersonalCourseCode,
  resolveIntegritySettings,
} from "../_shared/integrity-settings.ts";

declare const Deno: {
  serve: (h: (req: Request) => Response | Promise<Response>) => void;
  env: { get(key: string): string | undefined };
};
declare const EdgeRuntime: { waitUntil?: (p: Promise<unknown>) => void } | undefined;

/** Finish a write after the response went out (falls back to fire-and-forget). */
function inBackground(work: PromiseLike<unknown>): void {
  const p = Promise.resolve(work).catch(() => {});
  try {
    if (typeof EdgeRuntime !== "undefined" && EdgeRuntime?.waitUntil) EdgeRuntime.waitUntil(p);
  } catch {
    /* the promise keeps running on its own */
  }
}

// Bumped on every deploy so the selfcheck shows which build is serving.
const BUILD = "live-4";
const LIVE_URL = "https://api.openai.com/v1/live/sessions";
const LIVE_MODEL = "gpt-live-1.1";
// The reasoning engine behind the voice (Responses delegation). The function
// secret `live_backend_model` overrides it without a redeploy.
const BACKEND_MODEL_DEFAULT = "gpt-6.2-sol";
const BACKEND_MODELS: readonly string[] = ["gpt-6.2-sol", "gpt-6-sol", "gpt-6-luna"];
const BACKEND_EFFORTS: readonly string[] = ["minimal", "low", "medium", "high"];
const VOICE_DEFAULT = "marin";
const EXPECTED_QUESTION_COUNT = 5;

// Same limits as create-realtime-session; both engines count the same event.
const MINT_WINDOW_MS = 10 * 60 * 1000;
const MAX_MINTS_PER_WINDOW = 8;
const MAX_MINTS_TOTAL = 40;
const MAX_REPORTS_PER_INTERVIEW = 30;
// Admission slot lifetime: a long interview plus a margin. It is renewed on
// every reconnect and released when the interview completes.
const SLOT_TTL_SECONDS = 25 * 60;

// What the room's data channel may send. `session.update` is left out on
// purpose: the browser can steer the conversation but cannot replace the
// director's model, prompt or tools.
const ALLOWED_CLIENT_EVENTS = [
  "session.instructions.append",
  "session.thinking.append",
  "session.commentary.append",
  "session.input_audio.mute",
  "session.input_audio.unmute",
  "session.close",
  "response.item.create",
  "response.create",
];

// What the room's data channel may receive. `session.started`,
// `session.updated` and `session.closed` are left out on purpose: they carry
// the whole session configuration, including the director's prompt with the
// anchors and key points of every planned question. The forwarded Responses
// lifecycle events carry no instructions and no tools.
const ALLOWED_SERVER_EVENTS: Record<string, string>[] = [
  { type: "session.output_transcript.delta" },
  { type: "session.input_transcript.delta" },
  { type: "session.delegation.created" },
  { type: "session.usage.updated" },
  { type: "error" },
  { type: "response.event", response_event: "response.created" },
  { type: "response.event", response_event: "response.output_text.done" },
  { type: "response.event", response_event: "response.output_item.done" },
  { type: "response.event", response_event: "response.completed" },
  { type: "response.event", response_event: "response.failed" },
  { type: "response.event", response_event: "response.incomplete" },
];

function toLanguage(value: unknown): "he" | "en" | "ar" | null {
  return value === "he" || value === "en" || value === "ar" ? value : null;
}

function asStringArray(value: unknown, max = 4): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
    .map((v) => v.trim())
    .slice(0, max);
}

function pickString(obj: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const v = obj[key];
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return "";
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** Numbers and short codes only: the report never stores what was said. */
function sanitizeMetrics(input: unknown): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!input || typeof input !== "object") return out;
  let kept = 0;
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (kept >= 60 || !/^[a-z0-9_]{1,40}$/.test(key)) continue;
    if (typeof value === "number" && Number.isFinite(value)) {
      out[key] = Math.round(value * 1000) / 1000;
    } else if (typeof value === "boolean" || value === null) {
      out[key] = value;
    } else if (typeof value === "string") {
      out[key] = value.slice(0, 80);
    } else if (Array.isArray(value)) {
      out[key] = value
        .filter((v): v is number => typeof v === "number" && Number.isFinite(v))
        .slice(0, 40)
        .map((v) => Math.round(v));
    } else {
      continue;
    }
    kept += 1;
  }
  return out;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  if (req.method !== "POST") return errorResponse("method_not_allowed", 405);

  const startedAt = Date.now();
  const apiKey = Deno.env.get("openai_realtime");
  if (!apiKey) return errorResponse("missing_secret_openai_realtime", 500);

  const body = await req.json().catch(() => null);

  // Deploy check: hashes of the prompts built from a fixed fixture, compared
  // with the same build run from the repo (scripts/live-selfcheck.mjs). It
  // returns hashes only, so it needs no signed-in user.
  if (body?.action === "selfcheck") {
    const fixture = {
      planLanguage: "he" as const,
      assignmentTitle: "כותרת לבדיקה",
      interviewDurationMinutes: 12,
      questions: [
        { id: "q1", topic: "נושא", question: "שאלה ראשונה?", kind: "opening", anchor: "עוגן", keyPoints: ["נקודה"] },
        { id: "q2", topic: "topic", question: "Second question?", keyPoints: [] },
      ],
      analysis: { summary: "תקציר", main_argument: "טיעון", key_concepts: ["מושג"], weak_points: ["חולשה"] },
      integrity: { silenceNudges: true, ownWords: true, hostFlags: true },
      resume: null,
      studentFirstName: "נועה",
    };
    const he = buildLivePrompts({ ...fixture, language: "he" });
    const en = buildLivePrompts({ ...fixture, language: "en", resume: { questionNumber: 2, answeredCount: 1 } });
    const text = [he.voice, he.director, he.greeting, en.voice, en.director, en.greeting].join("\u0001");
    return jsonResponse({ ok: true, promptsSha256: await sha256Hex(text), chars: text.length, build: BUILD });
  }

  const interviewId = body?.interviewId;
  if (typeof interviewId !== "string" || !/^[0-9a-f-]{36}$/i.test(interviewId)) {
    return errorResponse("invalid_interview_id", 400);
  }

  const sb = serviceClient();

  // The caller's identity and the interview row are fetched together; the
  // row is only used after the ownership check below.
  const [auth, { data: interview, error: interviewError }] = await Promise.all([
    userClient(req),
    sb
      .from("interviews")
      .select("id, student_id, submission_id, assignment_id, language, status, metadata")
      .eq("id", interviewId)
      .maybeSingle(),
  ]);
  if (!auth) return errorResponse("not_authenticated", 401);
  if (interviewError) return errorResponse("interview_lookup_failed", 500);
  if (!interview) return errorResponse("interview_not_found", 404);
  if (interview.student_id !== auth.userId) return errorResponse("forbidden", 403);

  // ---- report: the room's own measurements for one session ----
  if (body?.action === "report") {
    const { count } = await sb
      .from("system_events")
      .select("id", { count: "exact", head: true })
      .eq("entity_type", "interview")
      .eq("entity_id", interview.id)
      .eq("event_type", "live.session.report");
    if ((count ?? 0) >= MAX_REPORTS_PER_INTERVIEW) return jsonResponse({ ok: true, stored: false });
    await sb.from("system_events").insert({
      event_type: "live.session.report",
      actor_id: auth.userId,
      entity_type: "interview",
      entity_id: interview.id,
      payload: { severity: "info", source: "client", ...sanitizeMetrics(body?.metrics) },
    });
    return jsonResponse({ ok: true, stored: true });
  }

  // ---- create ----
  const sdp = body?.sdp;
  if (typeof sdp !== "string" || !sdp.trim() || sdp.length > 60_000) {
    return errorResponse("invalid_sdp", 400);
  }
  if (interview.status === "completed") return errorResponse("interview_completed", 409);
  if (interview.status !== "in_progress") return errorResponse("interview_not_started", 409);

  // One round trip: the creation counts, everything the prompts need, and
  // the admission slot (same pool and holder as the Realtime engine; the
  // slot is renewed on reconnects and released by `complete-interview`).
  const since = new Date(Date.now() - MINT_WINDOW_MS).toISOString();
  const [
    { count: recentMints },
    { count: totalMints },
    { data: assignment },
    { data: plan },
    { data: analysis },
    { data: profile },
    { data: admission },
  ] = await Promise.all([
    sb
      .from("system_events")
      .select("id", { count: "exact", head: true })
      .eq("entity_type", "interview")
      .eq("entity_id", interview.id)
      .eq("event_type", "realtime.client_secret.created")
      .gte("created_at", since),
    sb
      .from("system_events")
      .select("id", { count: "exact", head: true })
      .eq("entity_type", "interview")
      .eq("entity_id", interview.id)
      .eq("event_type", "realtime.client_secret.created"),
    sb
      .from("assignments")
      .select("id, title, language, interview_duration_minutes, settings, course:courses ( code )")
      .eq("id", interview.assignment_id)
      .maybeSingle(),
    sb.from("interview_plans").select("plan").eq("interview_id", interview.id).maybeSingle(),
    sb
      .from("document_analyses")
      .select("summary, main_argument, key_concepts, claims, weak_points, interview_targets")
      .eq("submission_id", interview.submission_id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    sb.from("profiles").select("full_name").eq("id", auth.userId).maybeSingle(),
    sb.rpc("acquire_ai_slot", {
      p_pool: "realtime",
      p_holder: `interview:${interview.id}`,
      p_ttl_seconds: SLOT_TTL_SECONDS,
    }),
  ]);
  if ((recentMints ?? 0) >= MAX_MINTS_PER_WINDOW || (totalMints ?? 0) >= MAX_MINTS_TOTAL) {
    inBackground(
      sb.from("system_events").insert({
        event_type: "realtime.client_secret.rate_limited",
        actor_id: auth.userId,
        entity_type: "interview",
        entity_id: interview.id,
        payload: { severity: "warn", engine: "live", recent: recentMints ?? 0, total: totalMints ?? 0 },
      }),
    );
    return errorResponse("too_many_sessions", 429);
  }
  if (admission && admission.ok === false) {
    const retryAfterSeconds = Math.max(5, Number(admission.retry_after_seconds) || 30);
    inBackground(
      sb.from("system_events").insert({
        event_type: "realtime.admission_refused",
        actor_id: auth.userId,
        entity_type: "interview",
        entity_id: interview.id,
        payload: { severity: "warn", engine: "live", in_flight: admission.in_flight ?? null, max: admission.max ?? null, retry_after_seconds: retryAfterSeconds },
      }),
    );
    return jsonResponse(
      { ok: false, error: "at_capacity", retryAfterSeconds, inFlight: admission.in_flight ?? null, max: admission.max ?? null },
      503,
    );
  }

  // This engine speaks Hebrew and English. Arabic interviews stay on the
  // Realtime engine; the room falls back on this code.
  const requested = toLanguage(interview.language) ?? toLanguage(assignment?.language) ?? "he";
  if (requested === "ar") return errorResponse("live_language_unsupported", 409);
  const language: LiveLanguage = requested;
  const planLanguage: "he" | "en" = assignment?.language === "en" ? "en" : "he";

  const settings = (assignment?.settings ?? null) as {
    realtime_voice?: string;
    live_backend_model?: string;
    live_backend_effort?: string;
    live_service_tier?: string;
  } | null;
  const voice = settings?.realtime_voice ?? VOICE_DEFAULT;
  const backendOverride = (settings?.live_backend_model ?? Deno.env.get("live_backend_model") ?? "").trim();
  const backendModel = BACKEND_MODELS.includes(backendOverride) ? backendOverride : BACKEND_MODEL_DEFAULT;
  const effortOverride = (settings?.live_backend_effort ?? Deno.env.get("live_backend_effort") ?? "").trim();
  // Medium: at "low" the model skipped reasoning altogether and left the
  // status tag out of some replies (measured 2026-11-28: 1 of 10 tagged at
  // low on the first prompt, 3 of 3 at medium).
  const backendEffort = BACKEND_EFFORTS.includes(effortOverride) ? effortOverride : "medium";
  const tierOverride = (settings?.live_service_tier ?? Deno.env.get("live_service_tier") ?? "").trim();
  // Priority (fast mode) by default: the student is waiting on this reply.
  // Measured: about 2.3 s to the note with a tool call, against about 4 s on
  // the standard tier. "default" or "auto" as an override turns it off.
  const serviceTier = ["auto", "default", "priority"].includes(tierOverride) ? tierOverride : "priority";

  const courseRaw = (assignment as { course?: { code: string } | { code: string }[] | null } | null)?.course;
  const course = Array.isArray(courseRaw) ? courseRaw[0] : courseRaw;
  const guest = isGuestIdentity({ email: auth.email, metadata: auth.userMetadata });
  const integrity = resolveIntegritySettings(assignment?.settings, {
    personal: isPersonalCourseCode(course?.code),
    guest,
  });

  const rawPlanQuestions = Array.isArray((plan?.plan as { questions?: unknown[] } | null)?.questions)
    ? (plan!.plan as { questions: unknown[] }).questions
    : [];
  const plannedQuestions = rawPlanQuestions
    .map((q) => {
      const obj = (q ?? {}) as Record<string, unknown>;
      return {
        id: typeof obj.id === "string" ? obj.id : "",
        topic: pickString(obj, ["topic", "topic_he", "topic_en", "topicEn"]),
        question: pickString(obj, ["question", "question_he", "question_en", "questionEn", "text"]),
        kind: typeof obj.kind === "string" ? obj.kind : undefined,
        anchor: typeof obj.anchor === "string" ? obj.anchor.trim() : undefined,
        keyPoints: asStringArray(obj.key_points),
        // Grounded plans only (absent in legacy plans, so their prompt is unchanged).
        purpose: typeof obj.purpose === "string" && obj.purpose.trim() ? obj.purpose.trim() : undefined,
        section:
          obj.source && typeof obj.source === "object" && typeof (obj.source as { sectionTitle?: unknown }).sectionTitle === "string"
            ? ((obj.source as { sectionTitle: string }).sectionTitle.trim() || undefined)
            : undefined,
      };
    })
    .filter((q) => q.question.length > 0)
    .slice(0, EXPECTED_QUESTION_COUNT);
  if (plannedQuestions.length === 0) return errorResponse("interview_plan_missing", 409);

  // Resume after a drop: where the conversation was, and what was said, so
  // the new session starts with the earlier conversation in its history.
  const metadata = (interview.metadata ?? {}) as { attempts?: number };
  const attempt = typeof metadata.attempts === "number" ? metadata.attempts : 1;
  let resume: {
    questionNumber: number;
    answeredCount: number;
    lastHostLine: string | null;
    nextQuestionNumber: number;
  } | null = null;
  const history: { type: "message"; role: "user" | "assistant"; content: { type: string; text: string }[] }[] = [];
  if (attempt > 1) {
    const { data: rows } = await sb
      .from("interview_messages")
      .select("speaker, message_type, plan_question_id, content")
      .eq("interview_id", interview.id)
      .order("created_at", { ascending: true });
    const ids = plannedQuestions.map((q) => q.id);
    let lastIdx = -1;
    const answered = new Set<string>();
    const spoken: { role: "user" | "assistant"; text: string }[] = [];
    for (const row of (rows ?? []) as { speaker: string; message_type: string; plan_question_id: string | null; content: string | null }[]) {
      const text = (row.content ?? "").trim();
      const isNote = /^\s*\[(SYSTEM NOTE|הודעת מערכת)\]/.test(text);
      if (!isNote && text.length > 2 && (row.speaker === "ai_host" || row.speaker === "student")) {
        spoken.push({ role: row.speaker === "ai_host" ? "assistant" : "user", text: text.slice(0, 1200) });
      }
      if (!row.plan_question_id) continue;
      const idx = ids.indexOf(row.plan_question_id);
      if (idx < 0) continue;
      if (row.speaker === "ai_host" && idx > lastIdx) lastIdx = idx;
      if (row.speaker === "student" && row.message_type === "answer" && text.length > 2 && !isNote) {
        answered.add(row.plan_question_id);
      }
    }
    if (lastIdx >= 0 || answered.size > 0) {
      const onQuestion = Math.max(1, lastIdx + 1);
      const onAnswered = lastIdx >= 0 && answered.has(ids[lastIdx]);
      // Her last real line after the student's last word (a bare "okay" is
      // not a question to repeat).
      let lastHostLine: string | null = null;
      for (let i = spoken.length - 1; i >= 0 && spoken[i].role === "assistant"; i--) {
        if (spoken[i].text.length >= 15) {
          lastHostLine = spoken[i].text.slice(0, 400);
          break;
        }
      }
      resume = {
        questionNumber: onQuestion,
        answeredCount: answered.size,
        // Her question was left hanging: she asks it again after the drop.
        lastHostLine,
        nextQuestionNumber: onAnswered ? Math.min(plannedQuestions.length, onQuestion + 1) : onQuestion,
      };
    }
    // session.input: at most 128 messages and 8,192 tokens. Keep the most
    // recent exchange within a conservative character budget.
    let budget = 7000;
    const tail: typeof spoken = [];
    for (let i = spoken.length - 1; i >= 0 && tail.length < 60; i--) {
      if (spoken[i].text.length > budget) break;
      budget -= spoken[i].text.length;
      tail.unshift(spoken[i]);
    }
    for (const m of tail) {
      history.push({
        type: "message",
        role: m.role,
        content: [{ type: m.role === "assistant" ? "output_text" : "input_text", text: m.text }],
      });
    }
  }

  const fullName = typeof profile?.full_name === "string" ? profile.full_name : "";
  const firstName = guest ? "" : (fullName.split("/")[0] ?? "").trim().split(/\s+/)[0] ?? "";
  const studentFirstName = firstName && !firstName.includes("@") && firstName.length <= 24 ? firstName : null;

  const prompts = buildLivePrompts({
    language,
    planLanguage,
    assignmentTitle: assignment?.title ?? "",
    interviewDurationMinutes: assignment?.interview_duration_minutes ?? 12,
    questions: plannedQuestions,
    analysis: analysis as Record<string, unknown> | null,
    integrity: {
      silenceNudges: integrity.silenceNudgeSeconds > 0,
      ownWords: integrity.overlapCheck,
      hostFlags: integrity.hostFlags,
    },
    resume,
    studentFirstName,
    scope: scopeFromPlan(plan?.plan ?? null),
  });

  const tools: Record<string, unknown>[] = [];
  if (integrity.hostFlags) {
    tools.push({
      type: "function",
      name: "flag_answer",
      description:
        "Silently notes one answer for the lecturer to look at later. Never changes the conversation and is never mentioned aloud. Use only after a clarifying question did not resolve the concern.",
      strict: true,
      parameters: {
        type: "object",
        additionalProperties: false,
        required: ["category", "description", "quote", "confidence"],
        properties: {
          category: {
            type: "string",
            enum: [
              "contradiction",
              "generic_answer",
              "cannot_explain_term",
              "verbatim_document",
              "cannot_explain_decision",
              "technical_context",
              "other",
            ],
          },
          description: { type: "string" },
          quote: { type: "string" },
          confidence: { type: "string", enum: ["low", "medium", "high"] },
        },
      },
    });
  }

  const responses: Record<string, unknown> = {
    model: backendModel,
    instructions: prompts.director,
    reasoning: { effort: backendEffort },
    text: { verbosity: "low" },
    max_output_tokens: 4000,
    parallel_tool_calls: false,
  };
  if (tools.length) {
    responses.tools = tools;
    responses.tool_choice = "auto";
  }
  responses.service_tier = serviceTier;

  const session = {
    model: LIVE_MODEL,
    instructions: prompts.voice,
    audio: { output: { voice } },
    input: [
      ...history,
      { type: "message", role: "developer", content: [{ type: "input_text", text: prompts.greeting }] },
    ],
    delegation: { type: "responses", responses },
    client: {
      data_channel: {
        allowed_client_events: ALLOWED_CLIENT_EVENTS,
        allowed_server_events: ALLOWED_SERVER_EVENTS,
      },
    },
    safety_identifier: (await sha256Hex(`podtask:${auth.userId}`)).slice(0, 48),
    store: false,
  };

  const openaiStartedAt = Date.now();
  let r: Response;
  try {
    r = await fetch(LIVE_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ session, transport: { type: "webrtc", sdp } }),
    });
  } catch (err) {
    await sb.from("system_events").insert({
      event_type: "live.session.failed",
      actor_id: auth.userId,
      entity_type: "interview",
      entity_id: interview.id,
      payload: { severity: "error", stage: "fetch", message: String(err).slice(0, 300) },
    });
    return errorResponse("openai_unreachable", 502);
  }
  const openaiMs = Date.now() - openaiStartedAt;

  // Rate-limit headers, when present: the only place the session limits show.
  const limits: Record<string, string> = {};
  r.headers.forEach((value, key) => {
    if (/ratelimit|retry-after|concurren|openai-processing/i.test(key)) limits[key] = value.slice(0, 80);
  });

  if (!r.ok) {
    const errText = await r.text();
    await sb.from("system_events").insert({
      event_type: "live.session.failed",
      actor_id: auth.userId,
      entity_type: "interview",
      entity_id: interview.id,
      payload: {
        severity: "error",
        stage: "create",
        status: r.status,
        body: errText.slice(0, 600),
        model: LIVE_MODEL,
        backend_model: backendModel,
        openai_ms: openaiMs,
        limits,
      },
    });
    return jsonResponse({ ok: false, error: `openai_error_${r.status}`, engine: "live" }, 502);
  }

  const data = (await r.json()) as {
    session?: { id?: string };
    transport?: { type?: string; sdp?: string };
  };
  const answer = data.transport?.sdp;
  const sessionId = data.session?.id;
  if (!answer || !sessionId) {
    await sb.from("system_events").insert({
      event_type: "live.session.failed",
      actor_id: auth.userId,
      entity_type: "interview",
      entity_id: interview.id,
      payload: { severity: "error", stage: "parse", openai_ms: openaiMs },
    });
    return errorResponse("openai_bad_response", 502);
  }

  inBackground(sb.from("system_events").insert({
    // Same event the Realtime engine writes: it is the server-side fact
    // behind the per-interview session count and this function's rate limit.
    event_type: "realtime.client_secret.created",
    actor_id: auth.userId,
    entity_type: "interview",
    entity_id: interview.id,
    payload: {
      severity: "info",
      engine: "live",
      model: LIVE_MODEL,
      backend_model: backendModel,
      backend_effort: backendEffort,
      service_tier: serviceTier,
      session_id: sessionId,
      voice,
      language,
      plan_language: planLanguage,
      question_count_in_prompt: plannedQuestions.length,
      expected_question_count: EXPECTED_QUESTION_COUNT,
      attempt,
      resumed: resume !== null,
      history_messages: history.length,
      host_flags: integrity.hostFlags,
      silence_nudges: integrity.silenceNudgeSeconds > 0,
      own_words: integrity.overlapCheck,
      voice_prompt_chars: prompts.voice.length,
      director_prompt_chars: prompts.director.length,
      openai_ms: openaiMs,
      total_ms: Date.now() - startedAt,
      limits,
    },
  }));

  return jsonResponse({
    ok: true,
    engine: "live",
    sessionId,
    sdp: answer,
    model: LIVE_MODEL,
    backendModel,
    voice,
    language,
    resume,
    timings: { openaiMs, totalMs: Date.now() - startedAt },
  });
});
