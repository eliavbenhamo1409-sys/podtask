/**
 * The English Unit on Postgres, for tests: a `WorldStore` over the real
 * `SqlEuStore`, each on a database of its own (PGlite with the whole
 * migration chain, cloned from one migrated template per process, so a
 * world costs a fraction of a second and no test sees another's rows).
 *
 * The clock steps and the ids count exactly as in the in-memory store, so a
 * suite's expectations hold on both stores. Who a user is comes from
 * `setActor`, as in memory: the platform's own account tables are tested by
 * sql-store.test.ts against the real `actor()`. Before a row that names a
 * user is written, the user gets an account in `auth.users` (production
 * has one for everybody; the foreign keys require it).
 */
import { PGlite } from "@electric-sql/pglite";
import { uuid_ossp } from "@electric-sql/pglite/contrib/uuid_ossp";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { moddatetime } from "@electric-sql/pglite/contrib/moddatetime";
import { createPlatformDb } from "../sql/platform-db.ts";
import { SqlEuStore, type SqlExecutor } from "../../supabase/functions/_shared/english-unit/sql-store.ts";
import { EU_SCHEMA } from "../../supabase/functions/_shared/english-unit/sql-schema.ts";
import type { MemoryStoreOptions } from "../../supabase/functions/_shared/english-unit/memory-store.ts";
import type { EuActor, EuTable, EuTables } from "../../supabase/functions/_shared/english-unit/tables.ts";
import type { WorldStore } from "../../supabase/functions/_shared/english-unit/testing/world.ts";

/** The store's executor over PGlite. */
export function pgliteExecutor(db: PGlite): SqlExecutor {
  return async (text, params) => (await db.query<Record<string, unknown>>(text, [...params])).rows;
}

let template: Promise<File | Blob> | null = null;

/** The migrated database as a data directory, made once per process. */
function migrated(): Promise<File | Blob> {
  template ??= (async () => {
    const db = await createPlatformDb();
    const dump = await db.dumpDataDir("none");
    await db.close();
    return dump;
  })();
  return template;
}

const open = new Set<PGlite>();

/** A new database with the whole migration chain, nothing else in it. */
export async function freshDb(): Promise<PGlite> {
  const db = await PGlite.create({ loadDataDir: await migrated(), extensions: { uuid_ossp, pgcrypto, pg_trgm, moddatetime } });
  open.add(db);
  return db;
}

/** Closes every database opened so far (the SQL run calls it after each test). */
export async function closeAll(): Promise<void> {
  const dbs = [...open];
  open.clear();
  await Promise.all(dbs.map((db) => db.close()));
}

/** The columns of each table that name a user (a foreign key to `auth.users`). */
const USER_COLUMNS = Object.fromEntries(
  Object.entries(EU_SCHEMA).map(([table, columns]) => [
    table,
    Object.entries(columns)
      .filter(([, column]) => column.user)
      .map(([name]) => name),
  ]),
) as Record<EuTable, string[]>;

/** Makes an account the way GoTrue does (the platform's trigger adds the profile and the access row). */
export async function ensureAccount(db: PGlite, userId: string, name = "Test user"): Promise<void> {
  await db.query(
    `insert into auth.users (id, email, aud, role, raw_user_meta_data, raw_app_meta_data, email_confirmed_at)
     values ($1::uuid, $2, 'authenticated', 'authenticated', $3::jsonb, '{"provider":"email"}'::jsonb, now())
     on conflict (id) do nothing`,
    [userId, `${userId}@example.test`, JSON.stringify({ full_name: name, locale: "he" })],
  );
}

export class TestSqlStore extends SqlEuStore implements WorldStore {
  readonly db: PGlite;
  private readonly actors = new Map<string, EuActor>();
  private readonly accounts = new Set<string>();
  private readonly time: { at: number; realClock: boolean };

  constructor(db: PGlite, options: MemoryStoreOptions = {}) {
    const clock = { at: Date.parse(options.startAt ?? "2026-12-07T08:00:00.000Z"), realClock: options.realClock === true };
    const tick = options.tickMs ?? 1000;
    let ids = 0;
    super(pgliteExecutor(db), {
      now: () => {
        if (clock.realClock) return new Date().toISOString();
        const at = new Date(clock.at).toISOString();
        clock.at += tick;
        return at;
      },
      newId: () => {
        ids += 1;
        return `00000000-0000-4000-8000-${ids.toString(16).padStart(12, "0")}`;
      },
    });
    this.db = db;
    this.time = clock;
  }

  setActor(actor: EuActor): void {
    this.actors.set(actor.userId, structuredClone(actor));
  }

  advance(ms: number): void {
    this.time.at += ms;
  }

  peek(): string {
    return this.time.realClock ? new Date().toISOString() : new Date(this.time.at).toISOString();
  }

  async count(table: EuTable): Promise<number> {
    if (!(table in EU_SCHEMA)) throw new Error(`unknown table: ${table}`);
    const { rows } = await this.db.query<{ n: number }>(`select count(*)::integer as n from public."${table}"`);
    return rows[0].n;
  }

  /** As in memory: the people a test set, and a student for anyone else. */
  override async actor(userId: string): Promise<EuActor> {
    const found = this.actors.get(userId);
    return found ? structuredClone(found) : { userId, roles: ["student"], institutionId: null, displayName: null };
  }

  override async displayNames(userIds: readonly string[]): Promise<Record<string, string>> {
    const names: Record<string, string> = {};
    for (const id of userIds) {
      const name = this.actors.get(id)?.displayName;
      if (name) names[id] = name;
    }
    return names;
  }

  override async insert<T extends EuTable>(table: T, row: EuTables[T]): Promise<EuTables[T]> {
    await this.ensureAccounts(table, row as unknown as Record<string, unknown>);
    return await super.insert(table, row);
  }

  override async update<T extends EuTable>(
    table: T,
    id: string,
    patch: Partial<EuTables[T]>,
    expect?: Partial<EuTables[T]>,
  ): Promise<EuTables[T] | null> {
    await this.ensureAccounts(table, patch as Record<string, unknown>);
    return await super.update(table, id, patch, expect);
  }

  private async ensureAccounts(table: EuTable, values: Record<string, unknown>): Promise<void> {
    for (const column of USER_COLUMNS[table] ?? []) {
      const userId = values[column];
      if (typeof userId !== "string" || this.accounts.has(userId)) continue;
      await ensureAccount(this.db, userId, this.actors.get(userId)?.displayName ?? undefined);
      this.accounts.add(userId);
    }
  }
}

/** The factory the SQL run hands to `useWorldStore`. */
export async function sqlWorldStore(options?: MemoryStoreOptions): Promise<WorldStore> {
  return new TestSqlStore(await freshDb(), options);
}
