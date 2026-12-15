/**
 * `eu`: the English Unit's API (podtask.org/englishunit). Wiring only: the
 * behaviour is `handle()` in `_shared/english-unit/http/handle.ts`, tested
 * in Node with the real migration chain (tests/english-unit/http.test.ts).
 *
 *  - Database: postgres.js on `SUPABASE_DB_URL`, two connections at most,
 *    no prepared statements (safe behind a transaction pooler); every
 *    statement runs as `service_role` with a timeout (`pg-executor.ts`).
 *  - Who is calling: the auth server checks the bearer token
 *    (`auth.getUser`); the gateway's own JWT check stays on.
 *  - Files: the private buckets `eu-recordings` and `eu-documents`, through
 *    signed URLs only (`storage.ts`).
 *  - Models: only Aria's voice: her live voice on GPT-Live
 *    (`voice/live-provider.ts`) and the natural reading of fixed lines
 *    (`voice/reading-provider.ts`), in learning and practice, for a student
 *    with AI consent. The key is the unit's own secret `EU_OPENAI_API_KEY`
 *    when it is set; until then, by the owner's decision of 2026-12-15, the
 *    main product's `openai_realtime`, the key `live-session` uses for the
 *    same GPT-Live model (so the unit shares its limits and bill with the
 *    live interviews). With neither, and for everything else, the unit
 *    takes the paths that need no model (a teacher assesses; written
 *    support and the device voice instead of a live voice) and says so on
 *    screen. No other secret of the main product is read here.
 *
 * Deploy only with the owner's approval, together with every
 * `_shared/english-unit` file it imports, after the migration
 * 20261207000001_english_unit.sql (supabase/functions/README.md).
 */
// @ts-expect-error -- Deno import URL, resolved at runtime in Edge Functions.
import postgres from "https://deno.land/x/postgresjs@v3.4.5/mod.js";
// @ts-expect-error -- Deno import URL, resolved at runtime in Edge Functions.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { handle, allowedOrigins } from "../_shared/english-unit/http/handle.ts";
import { serviceRoleExecutor } from "../_shared/english-unit/http/pg-executor.ts";
import { storageFiles } from "../_shared/english-unit/http/storage.ts";
import { SqlEuStore } from "../_shared/english-unit/sql-store.ts";
import { EU_HOOKS, EU_REGISTRY } from "../_shared/english-unit/api/actions.ts";
import { randomToken, sha256Hex } from "../_shared/english-unit/crypto.ts";
import type { EuServices } from "../_shared/english-unit/services.ts";
import { liveVoiceService } from "../_shared/english-unit/voice/live-provider.ts";
import { speechReadingService } from "../_shared/english-unit/voice/reading-provider.ts";

declare const Deno: {
  env: { get(key: string): string | undefined };
  serve(handler: (request: Request) => Response | Promise<Response>): void;
};

function required(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`eu: missing ${name}`);
  return value;
}

const url = required("SUPABASE_URL");
const publicKey = required("SUPABASE_ANON_KEY");
const sql = postgres(required("SUPABASE_DB_URL"), { prepare: false, max: 2, idle_timeout: 20, connect_timeout: 10 });
const executor = serviceRoleExecutor(sql, { statementTimeoutMs: 8000 });
const admin = createClient(url, required("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false, autoRefreshToken: false } });
const auth = createClient(url, publicKey, { auth: { persistSession: false, autoRefreshToken: false } });

// The unit's own key when it is set; until then the main product's GPT-Live key (the owner's
// decision of 2026-12-15). With neither, Aria has no live voice and the device reads the lines.
const voiceKey = Deno.env.get("EU_OPENAI_API_KEY") || Deno.env.get("openai_realtime") || null;

const services: EuServices = {
  recordings: storageFiles(admin.storage.from("eu-recordings"), { publicKey }),
  documents: storageFiles(admin.storage.from("eu-documents"), { publicKey }),
  evaluation: { speech: null, assessor: null, versions: { engine: "eu-engine-1", prompt: "none", models: {} } },
  feedback: null,
  projectAnalysis: null,
  videoAnalysis: null,
  voice: voiceKey ? liveVoiceService({ apiKey: voiceKey }) : null,
  reading: voiceKey ? speechReadingService({ apiKey: voiceKey }) : null,
  randomToken,
  sha256: sha256Hex,
};

Deno.serve((request) =>
  handle(request, {
    registry: EU_REGISTRY,
    store: () => new SqlEuStore(executor),
    services,
    hooks: EU_HOOKS,
    origins: allowedOrigins(Deno.env.get("EU_ALLOWED_ORIGINS")),
    async verify(token) {
      const { data, error } = await auth.auth.getUser(token);
      if (error) {
        // A token that is not a user's session is nobody; the auth server being unreachable is an outage.
        if (typeof error.status === "number" && error.status >= 500) throw error;
        return null;
      }
      return data.user?.id ?? null;
    },
    report(action, error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(JSON.stringify({ fn: "eu", action, error: message.slice(0, 300) }));
    },
  }),
);
