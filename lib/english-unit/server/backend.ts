import "server-only";
import { MOCK_MODE } from "@/lib/env";
import type { EuBackendKind } from "@/lib/english-unit/client/transport";

/**
 * Which backend this deployment has for the unit.
 *
 * The local development gate is closed unless BOTH hold: the process is
 * `next dev`, and the server-only variable `EU_DEV_GATEWAY=memory` is set
 * (the `eu-dev` launch configuration sets it). A production build can never
 * satisfy the first, so it can never serve the in-memory world. It is
 * deliberately not tied to `MOCK_MODE`, whose default is "on".
 */
export function devGateOpen(): boolean {
  return process.env.NODE_ENV === "development" && process.env.EU_DEV_GATEWAY === "memory";
}

export function euBackendKind(): EuBackendKind {
  if (devGateOpen()) return "dev";
  if (!MOCK_MODE && process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) return "supabase";
  return "none";
}
