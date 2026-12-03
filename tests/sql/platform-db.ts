/**
 * A Supabase-shaped Postgres in PGlite for the platform tests: the real
 * migration chain from supabase/migrations (in order), on top of stubs for
 * what Supabase provides (roles with default grants, auth.users / sessions,
 * auth.uid() / role() / jwt(), storage). Skipped: 20260515000002_grading_cron
 * (pg_cron, pg_net, Vault). pgvector is not available in PGlite, so the one
 * vector column becomes text.
 *
 * Acting as a user: `as(db, user, fn)` switches to the `authenticated` role
 * with that user's JWT claims (including the MFA level), exactly what
 * PostgREST does per request, so RLS and SECURITY DEFINER behave as in
 * production. Without `as`, statements run as the owner (= SQL editor /
 * service role: RLS bypassed, auth.role() null).
 */
import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { uuid_ossp } from "@electric-sql/pglite/contrib/uuid_ossp";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { moddatetime } from "@electric-sql/pglite/contrib/moddatetime";

const here = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = resolve(here, "../../supabase/migrations");
const SKIP = new Set(["20260515000002_grading_cron.sql"]);

const SUPABASE_STUBS = `
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create role supabase_auth_admin nologin;
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;

create schema auth;
create schema storage;
create schema extensions;
grant usage on schema auth, extensions to anon, authenticated, service_role;

create table auth.users (
  instance_id uuid,
  id uuid primary key,
  aud text, role text, email text, encrypted_password text,
  email_confirmed_at timestamptz, confirmation_token text, recovery_token text,
  email_change_token_new text, email_change text,
  raw_app_meta_data jsonb not null default '{}'::jsonb,
  raw_user_meta_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  last_sign_in_at timestamptz, banned_until timestamptz, is_anonymous boolean not null default false
);
create table auth.identities (
  id uuid primary key default gen_random_uuid(),
  provider_id text, user_id uuid references auth.users(id) on delete cascade, identity_data jsonb,
  provider text, last_sign_in_at timestamptz, created_at timestamptz, updated_at timestamptz
);
create table auth.sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
create function auth.role() returns text language sql stable as $$
  select nullif(current_setting('request.jwt.claim.role', true), '')
$$;
create function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb)
$$;
grant execute on function auth.uid(), auth.role(), auth.jwt() to anon, authenticated, service_role;

create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as $$
  select (string_to_array(name, '/'))[1:greatest(array_length(string_to_array(name, '/'), 1) - 1, 0)]
$$;
`;

function preprocess(sql: string): string {
  return sql
    .replace(/create extension if not exists "vector";/gi, "")
    .replace(/vector\(1536\)/gi, "text");
}

export const PLATFORM_MIGRATION = "20261203000001_pedagogical_platform.sql";

/**
 * `beforePlatform` runs after the legacy chain and before the platform
 * migration, to seed "production as it is today" and test the backfill.
 */
export async function createPlatformDb(opts: { beforePlatform?: (db: PGlite) => Promise<void> } = {}): Promise<PGlite> {
  const db = new PGlite({ extensions: { uuid_ossp, pgcrypto, pg_trgm, moddatetime } });
  await db.exec(SUPABASE_STUBS);
  const files = readdirSync(MIGRATIONS)
    .filter((f) => f.endsWith(".sql") && !SKIP.has(f))
    .sort();
  for (const f of files) {
    if (f === PLATFORM_MIGRATION && opts.beforePlatform) await opts.beforePlatform(db);
    try {
      await db.exec(preprocess(readFileSync(resolve(MIGRATIONS, f), "utf8")));
    } catch (e) {
      throw new Error(`migration ${f} failed: ${(e as Error).message}`);
    }
  }
  return db;
}

export interface TestUser {
  id: string;
  email: string;
}

let seq = 0;

/** Creates an auth user the way GoTrue does (the trigger makes the profile + access row). */
export async function signUp(
  db: PGlite,
  opts: { email?: string; name?: string; requestedRole?: "student" | "lecturer"; appInstitution?: string; userInstitution?: string; confirmed?: boolean } = {},
): Promise<TestUser> {
  seq += 1;
  const email = opts.email ?? `user${seq}-${Math.random().toString(36).slice(2, 7)}@example.test`;
  const meta: Record<string, unknown> = { full_name: opts.name ?? `User ${seq}`, locale: "he" };
  if (opts.requestedRole) meta.requested_role = opts.requestedRole;
  if (opts.userInstitution) meta.institution_id = opts.userInstitution;
  const app: Record<string, unknown> = { provider: "email" };
  if (opts.appInstitution) app.institution_id = opts.appInstitution;
  const { rows } = await db.query<{ id: string }>(
    `insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data, email_confirmed_at, aud, role)
     values (gen_random_uuid(), $1, $2::jsonb, $3::jsonb, $4, 'authenticated', 'authenticated') returning id`,
    [email, JSON.stringify(meta), JSON.stringify(app), opts.confirmed === false ? null : new Date().toISOString()],
  );
  return { id: rows[0].id, email };
}

/** Runs `fn` as `user` through the authenticated role, like a PostgREST request. */
export async function as<T>(db: PGlite, user: TestUser | null, fn: () => Promise<T>, opts: { aal?: "aal1" | "aal2" } = {}): Promise<T> {
  const role = user ? "authenticated" : "anon";
  const claims = user ? { sub: user.id, role, aal: opts.aal ?? "aal1", email: user.email } : { role };
  await db.query("select set_config('request.jwt.claim.sub', $1, false), set_config('request.jwt.claim.role', $2, false), set_config('request.jwt.claims', $3, false)", [
    user?.id ?? "",
    role,
    JSON.stringify(claims),
  ]);
  await db.exec(`set role ${role}`);
  try {
    return await fn();
  } finally {
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claim.role', '', false), set_config('request.jwt.claims', '', false)");
  }
}

export async function rpc<T = unknown>(db: PGlite, name: string, args: Record<string, unknown> = {}): Promise<T> {
  const keys = Object.keys(args);
  const placeholders = keys.map((k, i) => `${k} := $${i + 1}`).join(", ");
  const { rows } = await db.query<{ r: T }>(`select public.${name}(${placeholders}) as r`, keys.map((k) => args[k]));
  return rows[0].r;
}

/** Expects `p` to fail with a message containing `code`. */
export async function rejects(p: Promise<unknown>, code: string | RegExp): Promise<void> {
  try {
    await p;
  } catch (e) {
    const msg = (e as Error).message;
    if (typeof code === "string" ? msg.includes(code) : code.test(msg)) return;
    throw new Error(`expected error ${code}, got: ${msg}`);
  }
  throw new Error(`expected error ${code}, but it succeeded`);
}
