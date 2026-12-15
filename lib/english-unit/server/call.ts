import "server-only";
import { cookies, headers } from "next/headers";
import type { EuActionName, EuInput, EuOutput } from "@/lib/english-unit/types";
import type { EuPrefetched } from "@/lib/english-unit/client/transport";
import { euFunctionUrl } from "@/lib/english-unit/eu-endpoint";
import { refusalCode } from "@/lib/english-unit/guest";
import { euBackendKind } from "./backend";

export type EuServerResult<N extends EuActionName> = { ok: true; data: EuOutput<N> } | { ok: false; code: string; status: number };

const REFUSED = (code: string, status: number) => ({ ok: false as const, code, status });

/** How long the server's render waits for the backend before leaving the view to the browser. */
const PREFETCH_TIMEOUT_MS = 3500;

/** Calls an action from the server, as the signed-in visitor. Never throws. */
export async function euServerCall<N extends EuActionName>(action: N, input: EuInput<N>): Promise<EuServerResult<N>> {
  const kind = euBackendKind();
  if (kind === "dev") {
    // The branch below exists only in `next dev`; a production build drops it.
    if (process.env.NODE_ENV === "development") {
      const dev = await import("./dev-world");
      const store = await cookies();
      return (await dev.devCall(store.get(dev.DEV_PERSONA_COOKIE)?.value, action, input)) as EuServerResult<N>;
    }
    return REFUSED("not_connected", 503);
  }
  if (kind === "none") return REFUSED("not_connected", 503);

  try {
    const { createClient } = await import("@/lib/supabase/server");
    const supabase = await createClient();
    // The middleware refreshed the session before this render; this only reads the token to pass it on.
    // The edge function verifies it: nothing here trusts it.
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return REFUSED("not_signed_in", 401);
    // Read only to tell a guest account why the unit refuses it (`guest.ts`).
    const email = data.session?.user?.email ?? null;
    const response = await fetch(euFunctionUrl(process.env.NEXT_PUBLIC_SUPABASE_URL!), {
      method: "POST",
      headers: { "content-type": "application/json", apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, authorization: `Bearer ${token}` },
      body: JSON.stringify({ action, input }),
      cache: "no-store",
      signal: AbortSignal.timeout(PREFETCH_TIMEOUT_MS),
    });
    const body = (await response.json().catch(() => null)) as { data?: unknown; error?: unknown } | null;
    if (!response.ok) {
      const code = body && typeof body.error === "string" ? body.error : null;
      if (code === null && (response.status === 404 || response.status === 502 || response.status === 503)) return REFUSED("not_connected", 503);
      return REFUSED(refusalCode(code ?? "request_failed", response.status, email), response.status);
    }
    if (!body || !("data" in body)) return REFUSED("bad_response", 502);
    return { ok: true, data: body.data as EuOutput<N> };
  } catch {
    return REFUSED("network", 0);
  }
}

/**
 * For a page's server component: starts loading the page's view during the
 * server render and returns the promise, to be passed (not awaited) to the
 * client screen as `initial`. The shell streams at once; the view follows in
 * the same response, so a first visit needs no second round trip.
 *
 * It does this only for a full page load. An in-app navigation or a link
 * prefetch is answered with null at once: there the browser already has the
 * view cached, or fetches it straight from the backend.
 *
 * Never rejects. A failure that says nothing about the visitor (a timeout,
 * a network error) is also null: the browser tries by itself.
 */
export async function euPrefetch<N extends EuActionName>(action: N, input: EuInput<N>): Promise<EuPrefetched<N>> {
  try {
    const sent = await headers();
    const destination = sent.get("sec-fetch-dest");
    if (sent.get("rsc") === "1" || (destination !== null && destination !== "document")) return null;
    const result = await euServerCall(action, input);
    if (!result.ok && (result.status === 0 || result.status >= 500) && result.code !== "not_connected") return null;
    return result;
  } catch {
    return null;
  }
}
