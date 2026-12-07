/**
 * The unit's one HTTP door: `POST { action, input }` → `{ data }` or
 * `{ error }`, the wire format the app's transport speaks
 * (lib/english-unit/client/transport.ts).
 *
 * Everything the `eu` edge function does with a request happens here, so
 * that it runs and is tested in Node as well (tests/english-unit/http.test.ts);
 * the function itself only builds the dependencies. In order:
 *  - CORS: only the unit's own sites get an `Access-Control-Allow-Origin`;
 *  - the body: JSON, small, with an action name;
 *  - who is calling: the bearer token is verified by the auth server (never
 *    decoded and trusted here); a missing or invalid token is nobody, which
 *    only the public guardian page may be;
 *  - the action: `dispatch` checks the role, the input and the scope.
 * Errors on the wire are codes only; an unexpected error is reported with
 * the action's name and nothing of its input.
 */
import { dispatch, errorBody, type ActionRegistry } from "../api/registry.ts";
import type { EuHooks, EuServices } from "../services.ts";
import type { EuStore } from "../store.ts";

export interface HandlerDeps {
  registry: ActionRegistry;
  /** A store for one request. */
  store(): EuStore;
  services: EuServices;
  hooks: EuHooks;
  /**
   * The id of the user a token belongs to, as the auth server says, or null
   * for a token that is not a user's session (expired, revoked, the public
   * key). Throws only when the auth server cannot be asked.
   */
  verify(token: string): Promise<string | null>;
  /** Browser origins allowed to call, exactly (scheme, host and port). */
  origins: readonly string[];
  /** Told about every request that failed on the server's side. */
  report?(action: string, error: unknown): void;
}

/** A request body larger than this is refused; files never come through here. */
export const MAX_BODY_BYTES = 256 * 1024;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACTION = /^[a-z]+\.[a-z_]+$/;

/** The origins the unit's sites are served from, plus the local development servers. */
export const DEFAULT_ORIGINS: readonly string[] = [
  "https://podtask.org",
  "https://www.podtask.org",
  "https://test.podtask.org",
  "http://localhost:3300",
  "http://localhost:3500",
];

/** `EU_ALLOWED_ORIGINS` (comma separated) when set, else the defaults. */
export function allowedOrigins(setting: string | undefined): readonly string[] {
  const listed = (setting ?? "")
    .split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter((origin) => /^https?:\/\/[^/\s]+$/.test(origin));
  return listed.length > 0 ? listed : DEFAULT_ORIGINS;
}

function corsHeaders(origin: string | null): Record<string, string> {
  return origin ? { "access-control-allow-origin": origin, vary: "Origin" } : { vary: "Origin" };
}

function respond(status: number, body: unknown, origin: string | null): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      ...corsHeaders(origin),
    },
  });
}

function bearer(header: string | null): string | null {
  const match = /^Bearer\s+(\S+)$/i.exec(header ?? "");
  return match ? match[1] : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function handle(request: Request, deps: HandlerDeps): Promise<Response> {
  const requested = request.headers.get("origin");
  const origin = requested !== null && deps.origins.includes(requested) ? requested : null;

  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        ...corsHeaders(origin),
        ...(origin
          ? {
              "access-control-allow-methods": "POST, OPTIONS",
              "access-control-allow-headers": "authorization, x-client-info, apikey, content-type",
              "access-control-max-age": "600",
            }
          : {}),
      },
    });
  }
  if (request.method !== "POST") return respond(405, { error: "method_not_allowed" }, origin);

  const declared = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return respond(413, { error: "too_large" }, origin);
  let text: string;
  try {
    text = await request.text();
  } catch {
    return respond(400, { error: "bad_request" }, origin);
  }
  if (new TextEncoder().encode(text).byteLength > MAX_BODY_BYTES) return respond(413, { error: "too_large" }, origin);
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return respond(400, { error: "bad_request" }, origin);
  }
  if (!isRecord(body) || typeof body.action !== "string" || body.action.length > 64 || !ACTION.test(body.action)) {
    return respond(400, { error: "bad_request" }, origin);
  }
  const action = body.action;

  let userId: string | null = null;
  const token = bearer(request.headers.get("authorization"));
  if (token) {
    try {
      const verified = await deps.verify(token);
      userId = verified !== null && UUID.test(verified) ? verified.toLowerCase() : null;
    } catch (error) {
      deps.report?.(action, error);
      return respond(503, { error: "auth_unavailable" }, origin);
    }
  }

  try {
    const data = await dispatch(deps.registry, { store: deps.store(), services: deps.services, hooks: deps.hooks, userId }, action, body.input ?? {});
    return respond(200, { data: data === undefined ? null : data }, origin);
  } catch (error) {
    const wire = errorBody(error);
    if (wire.status >= 500) deps.report?.(action, error);
    return respond(wire.status, wire.body, origin);
  }
}
