/**
 * Aria's live voice on GPT-Live: the `VoiceService` the unit's edge function
 * wires when its key is set (`eu/index.ts`), and the local development gate
 * wires with a key of its own.
 *
 * The browser sends its WebRTC offer with `student.session_voice`; this
 * adapter opens the session with `POST /v1/live/sessions` and returns the
 * provider's answer. The key stays on the server and the browser never
 * receives a client secret: the connection its offer opened is the session.
 *
 * What the session is told:
 * - the voice's instructions and the backend's prompt
 *   (`buildVoicePrompts`), and the greeting as a developer message;
 * - the tools, on the backend only (Responses delegation): `use_help`, and
 *   `choose_set` while a set is still to be chosen. Live has no tools of
 *   its own, and a voice model never calls one;
 * - the data channel's events, both ways, as lists: the browser may add a
 *   room note, mute its microphone, answer a tool call and close; it never
 *   receives the session's configuration (`session.started`,
 *   `session.updated` and `session.closed` carry it), the student's
 *   transcript, or usage;
 * - `store: false`, and a one-way safety identifier, never who she is.
 *
 * Nothing here reads the environment: the key and the fetch are given, so
 * tests run it against a stub. It never logs. A failure throws an error
 * whose message is a short code with the provider's status, never its body;
 * the action turns any failure into "voice_unavailable".
 *
 * The request mirrors the main product's verified `live-session` function,
 * which this module neither imports nor changes.
 */
import type { VoiceService } from "../services.ts";
import { chooseSetTool, useHelpTool } from "./instructions.ts";

/** Provider facts and our choices for the unit's Live sessions. */
export const LIVE_VOICE = {
  url: "https://api.openai.com/v1/live/sessions",
  model: "gpt-live-1.1",
  /** The reasoning model behind the voice, and the ones it may be switched to. */
  backendModel: "gpt-6.2-sol",
  backendModels: ["gpt-6.2-sol", "gpt-6-sol", "gpt-6-luna"],
  /** Help is short work: a low effort keeps the handover quick. */
  backendEffort: "low",
  backendEfforts: ["minimal", "low", "medium", "high"],
  voice: "marin",
  /** Reasoning counts toward it: the main product's bound, so that a short answer is never cut off. */
  maxOutputTokens: 4000,
  /** The largest SDP offer we accept from a browser (a real one is a few kilobytes). */
  maxOfferChars: 60_000,
  timeoutMs: 15_000,
} as const;

/** What the room's data channel may send. `session.update` is left out: the browser can add a note, never replace the prompts or the tools. */
export const LIVE_CLIENT_EVENTS = [
  "session.instructions.append",
  "session.input_audio.mute",
  "session.input_audio.unmute",
  "session.close",
  "response.item.create",
  "response.create",
] as const;

/**
 * What the room's data channel may receive: Aria's words as she says them,
 * the handover, errors, and the backend's lifecycle (a tool call arrives in
 * `response.output_item.done`). These carry no instructions and no tools.
 */
export const LIVE_SERVER_EVENTS: ReadonlyArray<Record<string, string>> = [
  { type: "session.output_transcript.delta" },
  { type: "session.delegation.created" },
  { type: "error" },
  { type: "response.event", response_event: "response.created" },
  { type: "response.event", response_event: "response.output_item.done" },
  { type: "response.event", response_event: "response.completed" },
  { type: "response.event", response_event: "response.failed" },
  { type: "response.event", response_event: "response.incomplete" },
];

export interface LiveVoiceOptions {
  apiKey: string;
  fetch?: typeof fetch;
  backendModel?: string;
  backendEffort?: string;
  voice?: string;
  /** "priority" answers faster at a higher price; the default tier when unset. */
  serviceTier?: "priority" | "default";
}

type MintInput = Parameters<VoiceService["mint"]>[0];

function pick(value: string | undefined, allowed: readonly string[], fallback: string): string {
  return value !== undefined && allowed.includes(value) ? value : fallback;
}

/** The request body for one session. Exported for the tests: they check what is sent, not only that something is. */
export function liveSessionRequest(input: MintInput, options: Omit<LiveVoiceOptions, "apiKey" | "fetch"> = {}): Record<string, unknown> {
  if (input.turn.mode !== "patient") throw new Error("turn_mode_unsupported");
  if (!input.offer || input.offer.length > LIVE_VOICE.maxOfferChars) throw new Error("offer_required");
  if (!input.backend || !input.greeting) throw new Error("prompts_required");
  const responses: Record<string, unknown> = {
    model: pick(options.backendModel, LIVE_VOICE.backendModels, LIVE_VOICE.backendModel),
    instructions: input.backend,
    reasoning: { effort: pick(options.backendEffort, LIVE_VOICE.backendEfforts, LIVE_VOICE.backendEffort) },
    text: { verbosity: "low" },
    max_output_tokens: LIVE_VOICE.maxOutputTokens,
    parallel_tool_calls: false,
  };
  const tools = [useHelpTool(input.help), chooseSetTool(input.choice)].filter((tool) => tool !== null);
  if (tools.length > 0) {
    responses.tools = tools;
    responses.tool_choice = "auto";
  }
  if (options.serviceTier) responses.service_tier = options.serviceTier;
  return {
    session: {
      model: LIVE_VOICE.model,
      instructions: input.instructions,
      audio: { output: { voice: options.voice && /^[a-z]{2,20}$/.test(options.voice) ? options.voice : LIVE_VOICE.voice } },
      input: [{ type: "message", role: "developer", content: [{ type: "input_text", text: input.greeting }] }],
      delegation: { type: "responses", responses },
      client: {
        data_channel: {
          allowed_client_events: [...LIVE_CLIENT_EVENTS],
          allowed_server_events: LIVE_SERVER_EVENTS.map((event) => ({ ...event })),
        },
      },
      safety_identifier: input.safety_id,
      store: false,
    },
    transport: { type: "webrtc", sdp: input.offer },
  };
}

export function liveVoiceService(options: LiveVoiceOptions): VoiceService {
  const send = options.fetch ?? fetch;
  return {
    engine: "live",
    async mint(input) {
      const body = liveSessionRequest(input, options);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), LIVE_VOICE.timeoutMs);
      let response: Response;
      try {
        response = await send(LIVE_VOICE.url, {
          method: "POST",
          headers: { Authorization: `Bearer ${options.apiKey}`, "Content-Type": "application/json" },
          body: JSON.stringify(body),
          signal: controller.signal,
        });
      } catch {
        throw new Error("live_unreachable");
      } finally {
        clearTimeout(timer);
      }
      if (!response.ok) {
        // The status only: the body may echo what was sent.
        await response.body?.cancel().catch(() => {});
        throw new Error(`live_status_${response.status}`);
      }
      let data: { session?: { id?: unknown }; transport?: { sdp?: unknown } };
      try {
        data = (await response.json()) as typeof data;
      } catch {
        throw new Error("live_bad_response");
      }
      const sdp = data.transport?.sdp;
      const id = data.session?.id;
      if (typeof sdp !== "string" || sdp.trim() === "" || typeof id !== "string" || id.trim() === "") throw new Error("live_bad_response");
      return { engine: "live", model: LIVE_VOICE.model, session_id: id, sdp };
    },
  };
}
