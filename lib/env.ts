/**
 * Build-time feature flags read from `NEXT_PUBLIC_*` env vars.
 *
 * Next.js inlines `process.env.NEXT_PUBLIC_*` references at build time, so
 * these constants are safe in server components, client components and the
 * middleware alike. Keep every flag here so the rule lives in one place.
 */

/**
 * Mock mode drives every screen from `lib/student/mock-data.ts` and never
 * touches Supabase or OpenAI. NOTE the default: mock mode is ON unless the
 * variable is explicitly set to the string "false".
 */
export const MOCK_MODE = process.env.NEXT_PUBLIC_MOCK_MODE !== "false";

/**
 * Voice adapter for the interview room: "openai" or "live" opens a real
 * WebRTC voice session; anything else runs the local timer-driven mock. Even
 * with a real adapter, non-UUID (demo) interview ids fall back to mock, see
 * `isUuidLike` in `lib/utils.ts`.
 */
const adapterEnv = process.env.NEXT_PUBLIC_REALTIME_ADAPTER;
export const REALTIME_ADAPTER: "openai" | "mock" =
  adapterEnv === "openai" || adapterEnv === "live" ? "openai" : "mock";

/**
 * Which engine a real voice session starts on: "realtime" (OpenAI Realtime
 * through `create-realtime-session`, the original engine) or "live"
 * (GPT-Live through `live-session`). Only the literal value "live" selects
 * Live, so an environment that says "openai" keeps the original engine.
 * The room can override this per browser, see `lib/realtime/voice-adapter.ts`.
 */
export const VOICE_ENGINE_DEFAULT: "live" | "realtime" =
  adapterEnv === "live" ? "live" : "realtime";
