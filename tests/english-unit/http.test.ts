/**
 * The `eu` edge function's behaviour, in Node: `handle()` with the real
 * registry over the SQL store, on PGlite with the whole migration chain,
 * every statement run as `service_role` through the same executor the
 * function uses; and the storage adapter against a stand-in bucket. The
 * function file itself only wires these together.
 */
import { after, test } from "node:test";
import assert from "node:assert/strict";
import type { PGlite } from "@electric-sql/pglite";
import { rejects, signUp } from "../sql/platform-db.ts";
import { closeAll, freshDb } from "./sql-harness.ts";
import { allowedOrigins, DEFAULT_ORIGINS, handle, MAX_BODY_BYTES, type HandlerDeps } from "../../supabase/functions/_shared/english-unit/http/handle.ts";
import { serviceRoleExecutor, type PgClient } from "../../supabase/functions/_shared/english-unit/http/pg-executor.ts";
import { storageFiles, type StorageBucket } from "../../supabase/functions/_shared/english-unit/http/storage.ts";
import { SqlEuStore } from "../../supabase/functions/_shared/english-unit/sql-store.ts";
import { EU_HOOKS, EU_REGISTRY } from "../../supabase/functions/_shared/english-unit/api/actions.ts";
import { memoryServices } from "../../supabase/functions/_shared/english-unit/memory-services.ts";
import type { EuStore } from "../../supabase/functions/_shared/english-unit/store.ts";

after(closeAll);

/** PGlite as the driver the executor expects (postgres.js's `begin` and `unsafe`). */
function pgliteClient(db: PGlite): PgClient {
  return {
    begin: (work) => db.transaction((tx) => work({ unsafe: async (text, params) => (await tx.query<Record<string, unknown>>(text, params ?? [])).rows })),
  };
}

/* ------------------------------ the executor ------------------------------ */

test("every statement runs as the service role, with a timeout, in a transaction of its own that leaves nothing behind", async () => {
  const db = await freshDb();
  const run = serviceRoleExecutor(pgliteClient(db), { statementTimeoutMs: 5000 });
  assert.deepEqual(await run("select current_user as who, current_setting('statement_timeout') as timeout", []), [{ who: "service_role", timeout: "5s" }]);
  // Nothing leaks to the connection's next user.
  assert.deepEqual((await db.query("select current_user as who, current_setting('statement_timeout') as timeout")).rows, [{ who: "postgres", timeout: "0" }]);
  // The database's privileges apply although the connection's own user owns the tables.
  await rejects(run("delete from public.eu_audit_log", []), "permission denied");
  await rejects(run("select * from auth.users", []), "permission denied");
  // A failed statement is rolled back and the next one runs.
  await rejects(run("select 1/0", []), "division by zero");
  assert.deepEqual(await run("select $1::integer + 1 as n", [41]), [{ n: 42 }]);
});

/* ------------------------------ storage ------------------------------ */

/** A stand-in for `storage.from(bucket)` that keeps objects in a Map and remembers the calls. */
function fakeBucket(failing: string | null = null) {
  const objects = new Map<string, Uint8Array>();
  const calls: string[] = [];
  const no = (what: string) => (failing === what ? { data: null, error: { message: `${what} refused` } } : null);
  const bucket: StorageBucket = {
    async createSignedUploadUrl(path, options) {
      calls.push(`upload ${path} upsert=${options?.upsert}`);
      return no("upload") ?? { data: { signedUrl: `https://project.supabase.co/storage/v1/object/upload/sign/eu-recordings/${path}?token=t`, token: "t", path }, error: null };
    },
    async createSignedUrl(path, seconds) {
      calls.push(`url ${path} ${seconds}`);
      return no("url") ?? { data: { signedUrl: `https://project.supabase.co/storage/v1/object/sign/eu-recordings/${path}?token=r` }, error: null };
    },
    async download(path) {
      const found = objects.get(path);
      return no("download") ?? (found ? { data: new Blob([new Uint8Array(found)]), error: null } : { data: null, error: { message: "Object not found" } });
    },
    async remove(paths) {
      calls.push(`remove ${paths.length}`);
      for (const path of paths) objects.delete(path);
      return no("remove") ?? { data: [], error: null };
    },
    async list(folder, options) {
      calls.push(`list ${folder} ${options?.search}`);
      const prefix = folder ? `${folder}/` : "";
      const found = [...objects.entries()]
        .filter(([path]) => path.startsWith(prefix) && !path.slice(prefix.length).includes("/") && path.slice(prefix.length).startsWith(options?.search ?? ""))
        .map(([path, bytes]) => ({ name: path.slice(prefix.length), metadata: { size: bytes.byteLength } }));
      return no("list") ?? { data: found, error: null };
    },
  };
  return { bucket, objects, calls };
}

test("a private bucket: the server names the path, the browser gets a signed upload for exactly it, sizes are checked by name", async () => {
  const { bucket, objects, calls } = fakeBucket();
  const files = storageFiles(bucket, { publicKey: "public-key", now: () => Date.parse("2026-12-07T10:00:00.000Z") });
  const target = await files.createUpload("s1/sess/resp/1.wav", { contentType: "audio/wav", maxBytes: 1000 });
  assert.deepEqual(target, {
    url: "https://project.supabase.co/storage/v1/object/upload/sign/eu-recordings/s1/sess/resp/1.wav?token=t",
    method: "PUT",
    headers: { "content-type": "audio/wav", "x-upsert": "true", apikey: "public-key" },
    path: "s1/sess/resp/1.wav",
    expires_at: "2026-12-07T10:10:00.000Z",
  });
  assert.equal(await files.stat("s1/sess/resp/1.wav"), null, "nothing uploaded yet");
  objects.set("s1/sess/resp/1.wav.bak", new Uint8Array(5));
  assert.equal(await files.stat("s1/sess/resp/1.wav"), null, "a name that only starts the same is another object");
  objects.set("s1/sess/resp/1.wav", new Uint8Array(321));
  assert.deepEqual(await files.stat("s1/sess/resp/1.wav"), { bytes: 321 });
  assert.deepEqual([...(await files.read("s1/sess/resp/1.wav"))].length, 321);
  assert.match(await files.signedUrl("s1/sess/resp/1.wav", 300), /token=r$/);
  await files.remove(Array.from({ length: 250 }, (_, i) => `s1/x/${i}.wav`));
  await files.remove([]);
  assert.deepEqual(calls.filter((c) => c.startsWith("remove")), ["remove 100", "remove 100", "remove 50"], "in batches, and nothing for nothing");
  assert.ok(calls.includes("url s1/sess/resp/1.wav 300"));

  for (const what of ["upload", "url", "download", "remove", "list"]) {
    const broken = storageFiles(fakeBucket(what).bucket, { publicKey: "k" });
    const attempt =
      what === "upload" ? broken.createUpload("a/b.wav", { contentType: "audio/wav", maxBytes: 1 })
      : what === "url" ? broken.signedUrl("a/b.wav", 60)
      : what === "download" ? broken.read("a/b.wav")
      : what === "remove" ? broken.remove(["a/b.wav"])
      : broken.stat("a/b.wav");
    await rejects(attempt, `${what} refused`);
  }
});

/* ------------------------------ the door ------------------------------ */

interface Door {
  db: PGlite;
  deps: HandlerDeps;
  reports: Array<[string, string]>;
  tokens: Map<string, string>;
}

async function door(over: Partial<HandlerDeps> = {}): Promise<Door> {
  const db = await freshDb();
  const executor = serviceRoleExecutor(pgliteClient(db));
  const tokens = new Map<string, string>();
  const reports: Array<[string, string]> = [];
  const deps: HandlerDeps = {
    registry: EU_REGISTRY,
    store: () => new SqlEuStore(executor),
    services: memoryServices(),
    hooks: EU_HOOKS,
    origins: DEFAULT_ORIGINS,
    verify: async (token) => tokens.get(token) ?? null,
    report: (action, error) => reports.push([action, error instanceof Error ? error.message : String(error)]),
    ...over,
  };
  return { db, deps, reports, tokens };
}

function post(body: unknown, headers: Record<string, string> = {}): Request {
  return new Request("https://project.supabase.co/functions/v1/eu", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "https://podtask.org", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

async function answer(response: Response): Promise<[number, unknown]> {
  return [response.status, await response.json()];
}

test("the door: CORS for the unit's sites only, JSON in and out, codes for every refusal", async () => {
  const { deps } = await door();
  const preflight = await handle(new Request("https://x/functions/v1/eu", { method: "OPTIONS", headers: { origin: "https://test.podtask.org" } }), deps);
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), "https://test.podtask.org");
  assert.match(preflight.headers.get("access-control-allow-headers") ?? "", /authorization/);
  const stranger = await handle(new Request("https://x/functions/v1/eu", { method: "OPTIONS", headers: { origin: "https://elsewhere.example" } }), deps);
  assert.equal(stranger.headers.get("access-control-allow-origin"), null, "another site gets no permission");

  assert.deepEqual(await answer(await handle(new Request("https://x/functions/v1/eu", { method: "GET" }), deps)), [405, { error: "method_not_allowed" }]);
  assert.deepEqual(await answer(await handle(post("{not json"), deps)), [400, { error: "bad_request" }]);
  assert.deepEqual(await answer(await handle(post({ input: {} }), deps)), [400, { error: "bad_request" }]);
  assert.deepEqual(await answer(await handle(post({ action: "student.home; drop table x" }), deps)), [400, { error: "bad_request" }]);
  assert.deepEqual(await answer(await handle(post({ action: "student.home", input: "x".repeat(MAX_BODY_BYTES) }), deps)), [413, { error: "too_large" }]);
  assert.deepEqual(await answer(await handle(post({ action: "student.nothing_like_this" }), deps)), [404, { error: "unknown_action" }]);
  assert.deepEqual(await answer(await handle(post({ action: "student.home" }), deps)), [401, { error: "not_signed_in" }]);
  assert.deepEqual(await answer(await handle(post({ action: "student.home" }, { authorization: "Bearer not-a-session" }), deps)), [401, { error: "not_signed_in" }]);

  const ok = await handle(post({ action: "guardian.view", input: { token: "0".repeat(64) } }), deps);
  assert.equal(ok.headers.get("content-type"), "application/json; charset=utf-8");
  assert.equal(ok.headers.get("cache-control"), "no-store");
  assert.equal(ok.headers.get("access-control-allow-origin"), "https://podtask.org");

  assert.deepEqual(allowedOrigins(undefined), DEFAULT_ORIGINS);
  assert.deepEqual(allowedOrigins(" https://a.example/ , nonsense, http://localhost:4000 "), ["https://a.example", "http://localhost:4000"]);
  assert.deepEqual(allowedOrigins(" , "), DEFAULT_ORIGINS);
});

test("a signed-in student goes through the door to the database as the service role; a guest gets nothing", async () => {
  const { db, deps, tokens } = await door();
  const noa = await signUp(db, { name: "Noa Levi" });
  const guest = await signUp(db, { email: `guest-${Math.random().toString(36).slice(2)}@guest.podtask.app`, name: "Guest visitor" });
  tokens.set("token-noa", noa.id.toUpperCase());
  tokens.set("token-guest", guest.id);
  const as = (token: string) => ({ authorization: `Bearer ${token}` });

  const [status, body] = await answer(await handle(post({ action: "student.home" }, as("token-noa")), deps));
  assert.equal(status, 200);
  assert.deepEqual((body as { data: { next: unknown } }).data.next, { kind: "onboard" });
  const [joined, result] = await answer(await handle(post({ action: "student.onboard", input: { grade: 11, unit_level: 5, ui_language: "he", notice_read: true } }, as("token-noa")), deps));
  assert.equal(joined, 200);
  assert.equal((result as { data: { home: { student: { onboarded: boolean } } } }).data.home.student.onboarded, true);
  const rows = (await db.query<{ user_id: string }>("select user_id from public.eu_students")).rows;
  assert.deepEqual(rows, [{ user_id: noa.id }], "the row was written, under the id the auth server gave (normalised)");

  assert.deepEqual(await answer(await handle(post({ action: "student.home" }, as("token-guest")), deps)), [403, { error: "forbidden" }]);
  assert.deepEqual(await answer(await handle(post({ action: "student.onboard", input: { grade: 9, unit_level: 5, ui_language: "he" } }, as("token-noa")), deps)), [422, { error: "grade_not_allowed" }]);
});

test("when something breaks on the server's side, the wire says only a code and the report names only the action", async () => {
  const noAuth = await door({ verify: async () => { throw new Error("auth server down"); } });
  assert.deepEqual(await answer(await handle(post({ action: "student.home" }, { authorization: "Bearer x" }), noAuth.deps)), [503, { error: "auth_unavailable" }]);
  assert.deepEqual(noAuth.reports, [["student.home", "auth server down"]]);

  const broken = await door({
    store: () => ({ actor: async () => { throw new Error("connection reset by peer at 10.0.0.1"); } }) as unknown as EuStore,
  });
  broken.tokens.set("t", "aaaaaaaa-0000-4000-a000-000000000001");
  const [status, body] = await answer(await handle(post({ action: "student.home" }, { authorization: "Bearer t" }), broken.deps));
  assert.deepEqual([status, body], [500, { error: "internal_error" }]);
  assert.equal(JSON.stringify(body).includes("10.0.0.1"), false);
  assert.deepEqual(broken.reports, [["student.home", "connection reset by peer at 10.0.0.1"]]);
});
