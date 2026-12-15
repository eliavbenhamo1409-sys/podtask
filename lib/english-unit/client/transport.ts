/**
 * How a screen reaches the unit's API.
 *
 *   supabase  straight from the browser to the `eu` edge function, with the
 *             signed-in user's token. No hop through this app's server.
 *   dev       the local development gate (`/api/eu-dev/call`), which runs
 *             the same actions in memory. It exists only in `next dev`.
 *   none      this deployment has no backend for the unit: every call says
 *             so (`not_connected`) and the screens show an honest state.
 *
 * The server decides which one applies and hands it to `EuProvider`; a
 * screen never chooses.
 */
import type { EuActionName, EuInput, EuOutput } from "@/lib/english-unit/types";
import { euFunctionUrl } from "@/lib/english-unit/eu-endpoint";
import { refusalCode } from "@/lib/english-unit/guest";
import { EuClientError } from "./errors";

export type EuBackendKind = "dev" | "supabase" | "none";

/** What the server's first render hands to a screen: the view, a refusal, or nothing (the screen loads it itself). */
export type EuPrefetched<N extends EuActionName> = { ok: true; data: EuOutput<N> } | { ok: false; code: string; status: number } | null;

export interface EuCallOptions {
  signal?: AbortSignal;
}

export interface EuTransport {
  readonly kind: EuBackendKind;
  call<N extends EuActionName>(action: N, input: EuInput<N>, options?: EuCallOptions): Promise<EuOutput<N>>;
}

/** The one wire format: `{ action, input }` in, `{ data }` or `{ error }` out. */
export async function postAction(url: string, headers: Record<string, string>, action: string, input: unknown, signal?: AbortSignal): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify({ action, input }),
      cache: "no-store",
      signal,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new EuClientError("network", 0);
  }
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  if (!response.ok) {
    const code = body !== null && typeof body === "object" && typeof (body as { error?: unknown }).error === "string" ? (body as { error: string }).error : null;
    // No answer of ours at all (the function is not deployed, the gate is closed): the backend is not there.
    if (code === null && (response.status === 404 || response.status === 502 || response.status === 503)) throw new EuClientError("not_connected", 503);
    throw new EuClientError(code ?? "request_failed", response.status);
  }
  if (body === null || typeof body !== "object" || !("data" in body)) throw new EuClientError("bad_response", 502);
  return (body as { data: unknown }).data;
}

/** Actions that need no account (a guardian acting through a one-time link). */
function isPublicAction(action: string): boolean {
  return action.startsWith("guardian.");
}

function supabaseTransport(): EuTransport {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  type Client = { auth: { getSession(): Promise<{ data: { session: { access_token: string; user?: { email?: string | null } | null } | null } }> } };
  let client: Promise<Client> | null = null;

  /** The signed-in visitor's token, and her address (read only to tell a guest account why the unit refuses it). */
  async function signedIn(): Promise<{ token: string; email: string | null } | null> {
    // Loaded on the first call, so that the Supabase client is not part of a screen's first paint.
    client ??= import("@/lib/supabase/client").then((module) => module.createClient() as unknown as Client);
    const { data } = await (await client).auth.getSession();
    return data.session ? { token: data.session.access_token, email: data.session.user?.email ?? null } : null;
  }

  return {
    kind: "supabase",
    async call(action, input, options) {
      if (!base || !anon) throw new EuClientError("not_connected", 503);
      const open = isPublicAction(action);
      const visitor = open ? null : await signedIn();
      if (!open && !visitor) throw new EuClientError("not_signed_in", 401);
      try {
        const data = await postAction(euFunctionUrl(base), { apikey: anon, authorization: `Bearer ${visitor?.token ?? anon}` }, action, input, options?.signal);
        return data as never;
      } catch (error) {
        // A guest account has no role in the unit: the screen says so and offers a real sign-in (`guest.ts`).
        if (visitor && error instanceof EuClientError) {
          const code = refusalCode(error.code, error.status, visitor.email);
          if (code !== error.code) throw new EuClientError(code, error.status);
        }
        throw error;
      }
    },
  };
}

export function createTransport(kind: EuBackendKind): EuTransport {
  if (kind === "supabase") return supabaseTransport();
  if (kind === "dev") {
    return {
      kind,
      async call(action, input, options) {
        return (await postAction("/api/eu-dev/call", {}, action, input, options?.signal)) as never;
      },
    };
  }
  return {
    kind: "none",
    async call() {
      throw new EuClientError("not_connected", 503);
    },
  };
}
