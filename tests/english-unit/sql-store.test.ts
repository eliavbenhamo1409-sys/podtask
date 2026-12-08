/**
 * The English Unit's tables in Postgres (migration
 * 20261207000001_english_unit.sql) and the SQL store over them, on PGlite
 * with the real migration chain:
 *  - the database has exactly the tables, columns, keys and checks the
 *    store's schema says, and every column reads back as it was written;
 *  - the SQL store and the in-memory store answer the same contract alike
 *    (filters, nulls, jsonb, order and ties, limits, refusals, erasure);
 *  - nothing is reachable from the browser: RLS on, no policies, no grants
 *    to anon or authenticated, append-only tables closed to updates;
 *  - deleting an account deletes the student's unit data, and the erasure
 *    function deletes append-only rows too, but never the audit log;
 *  - who a user is comes from the platform's access model.
 */
import { after, test } from "node:test";
import assert from "node:assert/strict";
import type { PGlite } from "@electric-sql/pglite";
import { as, rejects, rpc, signUp, type TestUser } from "../sql/platform-db.ts";
import { closeAll, ensureAccount, freshDb, pgliteExecutor, TestSqlStore } from "./sql-harness.ts";
import { SqlEuStore } from "../../supabase/functions/_shared/english-unit/sql-store.ts";
import { EU_DELETE_ORDER, EU_SCHEMA, SQL_TYPE, type ColumnSpec } from "../../supabase/functions/_shared/english-unit/sql-schema.ts";
import { MemoryEuStore } from "../../supabase/functions/_shared/english-unit/memory-store.ts";
import { activeRubric } from "../../supabase/functions/_shared/english-unit/index.ts";
import { CONSENT_NOTICE_VERSION } from "../../supabase/functions/_shared/english-unit/consent.ts";
import { fixtureSet, type WorldStore } from "../../supabase/functions/_shared/english-unit/testing/world.ts";
import {
  EU_APPEND_ONLY,
  EU_PRIMARY_KEYS,
  EU_STUDENT_COLUMNS,
  EU_UNIQUE_RULES,
  type EuSessionRow,
  type EuTable,
} from "../../supabase/functions/_shared/english-unit/tables.ts";
import { brokenUniqueRule } from "../../supabase/functions/_shared/english-unit/store.ts";

after(closeAll);

const TABLES = Object.keys(EU_SCHEMA).sort() as EuTable[];
type Row = Record<string, unknown>;

async function rows<T = Row>(db: PGlite, sql: string, params: unknown[] = []): Promise<T[]> {
  return (await db.query<T>(sql, params)).rows;
}

/* ------------------------------ the schema in the database ------------------------------ */

interface Shape {
  /** Foreign keys of each table: column → referenced table and what a delete does. */
  fks: Record<string, Record<string, { ref: string; onDelete: string }>>;
  /** jsonb columns that must hold an array (the others hold an object). */
  arrays: Record<string, Set<string>>;
}

async function shape(db: PGlite): Promise<Shape> {
  const fks: Shape["fks"] = {};
  for (const fk of await rows<{ tbl: string; col: string; ref: string; on_delete: string }>(
    db,
    `select c.conrelid::regclass::text as tbl, a.attname as col, c.confrelid::regclass::text as ref, c.confdeltype::text as on_delete
       from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
      where c.contype = 'f' and c.conrelid::regclass::text like 'eu\\_%'`,
  )) {
    (fks[fk.tbl] ??= {})[fk.col] = { ref: fk.ref, onDelete: fk.on_delete };
  }
  const arrays: Shape["arrays"] = {};
  for (const check of await rows<{ tbl: string; def: string }>(
    db,
    `select c.conrelid::regclass::text as tbl, pg_get_constraintdef(c.oid) as def
       from pg_constraint c where c.contype = 'c' and c.conrelid::regclass::text like 'eu\\_%'`,
  )) {
    for (const match of check.def.matchAll(/jsonb_typeof\((\w+)\) = 'array'/g)) (arrays[check.tbl] ??= new Set()).add(match[1]);
  }
  return { fks, arrays };
}

test("the database has exactly the tables and columns of the store's schema, each with its key", async () => {
  const db = await freshDb();
  const tables = await rows<{ name: string }>(db, `select table_name as name from information_schema.tables where table_schema = 'public' and table_name like 'eu\\_%' order by 1`);
  assert.deepEqual(tables.map((t) => t.name), TABLES);

  const columns = await rows<{ tbl: string; col: string; type: string; nullable: string }>(
    db,
    `select table_name as tbl, column_name as col, data_type as type, is_nullable as nullable
       from information_schema.columns where table_schema = 'public' and table_name like 'eu\\_%' and column_name <> 'seq'
      order by table_name, ordinal_position`,
  );
  const actual: Record<string, Record<string, string>> = {};
  for (const c of columns) (actual[c.tbl] ??= {})[c.col] = `${c.type}${c.nullable === "YES" ? " null" : ""}`;
  const expected: Record<string, Record<string, string>> = {};
  for (const table of TABLES) {
    for (const [name, column] of Object.entries(EU_SCHEMA[table] as unknown as Record<string, ColumnSpec>)) {
      (expected[table] ??= {})[name] = `${SQL_TYPE[column.kind]}${column.nullable ? " null" : ""}`;
    }
  }
  assert.deepEqual(actual, expected);

  // The hidden order column: generated, never written by the store.
  const seq = await rows<{ tbl: string; type: string; generation: string }>(
    db,
    `select table_name as tbl, data_type as type, identity_generation as generation from information_schema.columns
      where table_schema = 'public' and table_name like 'eu\\_%' and column_name = 'seq' order by 1`,
  );
  assert.deepEqual(seq.map((s) => [s.tbl, s.type, s.generation]), TABLES.map((t) => [t, "bigint", "ALWAYS"]));

  const keys = await rows<{ tbl: string; col: string }>(
    db,
    `select tc.table_name as tbl, kcu.column_name as col from information_schema.table_constraints tc
       join information_schema.key_column_usage kcu on kcu.constraint_name = tc.constraint_name and kcu.table_schema = tc.table_schema
      where tc.table_schema = 'public' and tc.table_name like 'eu\\_%' and tc.constraint_type = 'PRIMARY KEY' order by 1`,
  );
  assert.deepEqual(Object.fromEntries(keys.map((k) => [k.tbl, k.col])), Object.fromEntries(TABLES.map((t) => [t, EU_PRIMARY_KEYS[t]])));

  // A user column is a key to the account, and goes with it; nothing else points at accounts.
  const { fks } = await shape(db);
  const toAccounts = Object.entries(fks).flatMap(([tbl, cols]) => Object.entries(cols).filter(([, fk]) => fk.ref === "auth.users").map(([col, fk]) => `${tbl}.${col}:${fk.onDelete}`));
  const userColumns = TABLES.flatMap((t) => Object.entries(EU_SCHEMA[t] as unknown as Record<string, ColumnSpec>).filter(([, c]) => c.user).map(([col]) => `${t}.${col}:c`));
  assert.deepEqual(toAccounts.sort(), userColumns.sort());

  // The tables the erasure covers are exactly the tables that hold a student's data.
  assert.deepEqual([...EU_DELETE_ORDER].sort(), (Object.keys(EU_STUDENT_COLUMNS) as EuTable[]).sort());
});

/* ------------------------------ one full row per table ------------------------------ */

interface People {
  student: string;
  teacher: string;
  staff: string;
}

const AT = "2026-12-07T10:11:12.345Z";
const TEXT = `O'Brien said "fine" — עברית ✓ 😀`;
const OBJECT = { n: 1.5, he: "עברית", list: [1, "two", null], deep: { flag: false, none: null } };
const ARRAY = [{ n: 1, he: "עברית", nested: { ok: true, none: null } }, "two"];

/** A value for every column (never null, so that every column is read back), with keys that hold together. */
function fullRows(db: Shape, people: People): Record<EuTable, Row> {
  const ids = Object.fromEntries(TABLES.map((t, i) => [t, `eeeeeeee-0000-4000-a000-${(i + 1).toString(16).padStart(12, "0")}`])) as Record<EuTable, string>;
  let other = 0;
  const out = {} as Record<EuTable, Row>;
  for (const table of TABLES) {
    const row: Row = {};
    for (const [name, column] of Object.entries(EU_SCHEMA[table] as unknown as Record<string, ColumnSpec>)) {
      const fk = db.fks[table]?.[name];
      if (column.user) row[name] = table === "eu_classes" ? people.teacher : table === "eu_staff" ? people.staff : people.student;
      // A key that is itself a key into another table (a recorded line and its sound share one id) takes that table's id.
      else if (fk && name === EU_PRIMARY_KEYS[table]) row[name] = ids[fk.ref as EuTable];
      else if (name === EU_PRIMARY_KEYS[table]) row[name] = ids[table];
      else if (fk) row[name] = ids[fk.ref as EuTable];
      else if (column.values) row[name] = column.values[0];
      else if (column.kind === "uuid") row[name] = `dddddddd-0000-4000-a000-${(++other).toString(16).padStart(12, "0")}`;
      else if (column.kind === "text") row[name] = `${name}: ${TEXT}`;
      else if (column.kind === "int") row[name] = 2;
      else if (column.kind === "float") row[name] = 12.75;
      else if (column.kind === "bool") row[name] = true;
      else if (column.kind === "time") row[name] = AT;
      else row[name] = db.arrays[table]?.has(name) ? structuredClone(ARRAY) : structuredClone(OBJECT);
    }
    out[table] = row;
  }
  return out;
}

/** Parents before children, from the database's own foreign keys. */
function insertOrder(db: Shape): EuTable[] {
  const order: EuTable[] = [];
  const pending = new Set(TABLES);
  while (pending.size > 0) {
    const ready = [...pending].filter((t) => Object.values(db.fks[t] ?? {}).every((fk) => !pending.has(fk.ref as EuTable) || fk.ref === t));
    assert.ok(ready.length > 0, "the foreign keys have no cycle");
    for (const t of ready) {
      order.push(t);
      pending.delete(t);
    }
  }
  return order;
}

async function people(db: PGlite): Promise<People> {
  const [student, teacher, staff] = [await signUp(db, { name: "Noa Levi" }), await signUp(db, { name: "Tamar Golan" }), await signUp(db, { name: "Content Editor" })];
  return { student: student.id, teacher: teacher.id, staff: staff.id };
}

/** A database with one full row in every table. */
async function populated(): Promise<{ db: PGlite; store: SqlEuStore; full: Record<EuTable, Row>; who: People; order: EuTable[] }> {
  const db = await freshDb();
  const shaped = await shape(db);
  const who = await people(db);
  const full = fullRows(shaped, who);
  const store = new SqlEuStore(pgliteExecutor(db));
  const order = insertOrder(shaped);
  for (const table of order) await store.insert(table, full[table] as never);
  return { db, store, full, who, order };
}

test("every column of every table reads back exactly as it was written", async () => {
  const { store, full } = await populated();
  for (const table of TABLES) {
    const key = full[table][EU_PRIMARY_KEYS[table]] as string;
    assert.deepEqual(await store.get(table, key), full[table], `${table} by key`);
    assert.deepEqual(await store.find(table, { where: { [EU_PRIMARY_KEYS[table]]: key } as never }), [full[table]], `${table} by filter`);
  }
  // A row with every nullable column null reads back with nulls (not undefined, not missing).
  const session = full.eu_sessions;
  const bare = { ...session, id: "eeeeeeee-0000-4000-a000-0000000000ff", goal: null, time_limit_seconds: null, ended_at: null };
  assert.deepEqual(await store.insert("eu_sessions", bare as never), bare);
  assert.deepEqual(await store.get("eu_sessions", bare.id), bare);
});

test("the database refuses what the schema does not allow: closed sets, shapes, ranges, unique rules", async () => {
  const { db, store, full } = await populated();
  for (const table of TABLES) {
    const key = EU_PRIMARY_KEYS[table];
    for (const [name, column] of Object.entries(EU_SCHEMA[table] as unknown as Record<string, ColumnSpec>)) {
      if (!column.values) continue;
      const set = (value: unknown) => db.query(`update public."${table}" set "${name}" = $1::${SQL_TYPE[column.kind]} where "${key}" = $2::uuid`, [value, full[table][key]]);
      for (const value of column.values) await set(value);
      await rejects(set(column.kind === "int" ? 99 : "bogus"), "violates check constraint");
      await set(full[table][name]);
    }
  }
  const session = full.eu_sessions.id as string;
  await rejects(db.query(`update public.eu_students set accommodations = '[]'::jsonb`), "violates check constraint");
  await rejects(db.query(`update public.eu_question_sets set questions = '["one", "two", "three"]'::jsonb`), "violates check constraint");
  await rejects(db.query(`update public.eu_responses set files = '[{}, {}, {}]'::jsonb`), "violates check constraint");
  await rejects(db.query(`update public.eu_responses set attempt = 0`), "violates check constraint");
  await rejects(db.query(`update public.eu_question_sets set content_version = 0`), "violates check constraint");
  await rejects(db.query(`update public.eu_sessions set form = '{}'::jsonb where id = $1`, [session]), "violates check constraint");

  // One question set per key and version; one attempt per number; one run per number; one active membership.
  const set = full.eu_question_sets;
  await rejects(store.insert("eu_question_sets", { ...set, id: "eeeeeeee-0000-4000-a000-0000000000f1" } as never), "eu_question_sets: duplicate eu_question_sets_key_version");
  await store.insert("eu_question_sets", { ...set, id: "eeeeeeee-0000-4000-a000-0000000000f2", content_version: 3 } as never);
  const response = full.eu_responses;
  await rejects(store.insert("eu_responses", { ...response, id: "eeeeeeee-0000-4000-a000-0000000000f3" } as never), "eu_responses: duplicate eu_responses_slot_attempt");
  const evaluation = full.eu_evaluations;
  await rejects(store.insert("eu_evaluations", { ...evaluation, id: "eeeeeeee-0000-4000-a000-0000000000f4" } as never), "eu_evaluations: duplicate eu_evaluations_response_run");
  const member = full.eu_class_members;
  await rejects(store.insert("eu_class_members", { ...member, id: "eeeeeeee-0000-4000-a000-0000000000f5" } as never), "eu_class_members: duplicate eu_class_members_active");
  await store.insert("eu_class_members", { ...member, id: "eeeeeeee-0000-4000-a000-0000000000f6", status: "removed" } as never);
  // The primary key says so as the in-memory store does.
  await rejects(store.insert("eu_sessions", full.eu_sessions as never), `eu_sessions: duplicate key ${session}`);
});

test("the unique rules both stores enforce are exactly the migration's unique indexes", async () => {
  const db = await freshDb();
  const found = await rows<{ name: string; table: string; columns: string[]; predicate: string | null }>(
    db,
    `select c.relname as name, t.relname as "table",
       array(select a.attname::text from unnest(i.indkey::int2[]) with ordinality k(attnum, n)
             join pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.attnum order by k.n) as columns,
       pg_get_expr(i.indpred, i.indrelid) as predicate
     from pg_index i
     join pg_class c on c.oid = i.indexrelid
     join pg_class t on t.oid = i.indrelid
     join pg_namespace n on n.oid = t.relnamespace
     where n.nspname = 'public' and t.relname like 'eu\\_%' and i.indisunique and not i.indisprimary
     order by c.relname`,
  );
  const declared = [...EU_UNIQUE_RULES].sort((a, b) => (a.name < b.name ? -1 : 1));
  assert.deepEqual(
    found.map((index) => index.name),
    declared.map((rule) => rule.name),
  );
  for (const rule of declared) {
    const index = found.find((candidate) => candidate.name === rule.name);
    assert.ok(index);
    assert.equal(index.table, rule.table, rule.name);
    assert.deepEqual(index.columns, [...rule.columns], rule.name);
    // A partial index on "not null" says nothing a null would not: nulls never collide.
    const allowed = rule.where ? [`(${rule.where.column} = '${rule.where.equals}'::text)`] : [null, ...rule.columns.map((column) => `(${column} IS NOT NULL)`)];
    assert.ok(allowed.includes(index.predicate), `${rule.name}: ${index.predicate}`);
  }
});

/** The unique rules as a use case meets them, on either store. */
async function uniqueRules(store: WorldStore | MemoryEuStore): Promise<Array<[string, unknown]>> {
  const said: Array<[string, unknown]> = [];
  const note = async (label: string, work: () => Promise<unknown>) => {
    try {
      const out = (await work()) as { id?: string } | null;
      said.push([label, out && typeof out === "object" ? "written" : out]);
    } catch (error) {
      said.push([label, `error: ${(error as Error).message}`]);
    }
  };
  const school = "5c000000-0000-4000-a000-0000000000aa";
  const teacher = "bbbbbbbb-0000-4000-a000-0000000000aa";
  const student = "aaaaaaaa-0000-4000-a000-0000000000aa";
  const at = "2026-12-07T08:00:00.000Z";
  const klass = (id: string, hash: string | null) => ({ id, institution_id: school, teacher_id: teacher, name: "A", unit_level: 5, grade: 11, join_code_hash: hash, status: "active", created_at: at, updated_at: at });
  const member = (id: string, classId: string, status: "active" | "removed") => ({ id, class_id: classId, student_id: student, status, joined_at: at, removed_at: status === "removed" ? at : null });
  const [c1, c2, c3, c4] = ["eeeeeeee-0000-4000-a000-0000000000c1", "eeeeeeee-0000-4000-a000-0000000000c2", "eeeeeeee-0000-4000-a000-0000000000c3", "eeeeeeee-0000-4000-a000-0000000000c4"];
  await note("first code", () => store.insert("eu_classes", klass(c1, "hash-1") as never));
  await note("same code", () => store.insert("eu_classes", klass(c2, "hash-1") as never));
  await note("no code", () => store.insert("eu_classes", klass(c2, null) as never));
  await note("no code again", () => store.insert("eu_classes", klass(c3, null) as never));
  await note("update to a taken code", () => store.update("eu_classes", c3, { join_code_hash: "hash-1" }));
  await note("update to a free code", () => store.update("eu_classes", c3, { join_code_hash: "hash-2" }));
  await note("keep its own code", () => store.update("eu_classes", c3, { name: "B" }));
  await note("one class more", () => store.insert("eu_classes", klass(c4, "hash-4") as never));
  await note("member", () => store.insert("eu_class_members", member("eeeeeeee-0000-4000-a000-0000000000d1", c1, "active") as never));
  await note("member twice", () => store.insert("eu_class_members", member("eeeeeeee-0000-4000-a000-0000000000d2", c1, "active") as never));
  await note("a removed membership beside it", () => store.insert("eu_class_members", member("eeeeeeee-0000-4000-a000-0000000000d3", c1, "removed") as never));
  await note("back to active beside the active one", () => store.update("eu_class_members", "eeeeeeee-0000-4000-a000-0000000000d3", { status: "active", removed_at: null }));
  await note("member of another class", () => store.insert("eu_class_members", member("eeeeeeee-0000-4000-a000-0000000000d4", c4, "active") as never));
  return said;
}

test("both stores refuse the same rows under the unique rules, and name the rule the same way", async () => {
  const memory = await uniqueRules(new MemoryEuStore());
  const sql = await uniqueRules(new TestSqlStore(await freshDb()));
  assert.deepEqual(sql, memory);
  assert.deepEqual(memory, [
    ["first code", "written"],
    ["same code", "error: eu_classes: duplicate eu_classes_join_code"],
    ["no code", "written"],
    ["no code again", "written"],
    ["update to a taken code", "error: eu_classes: duplicate eu_classes_join_code"],
    ["update to a free code", "written"],
    ["keep its own code", "written"],
    ["one class more", "written"],
    ["member", "written"],
    ["member twice", "error: eu_class_members: duplicate eu_class_members_active"],
    ["a removed membership beside it", "written"],
    ["back to active beside the active one", "error: eu_class_members: duplicate eu_class_members_active"],
    ["member of another class", "written"],
  ]);
  assert.equal(brokenUniqueRule(new Error("eu_classes: duplicate eu_classes_join_code")), "eu_classes_join_code");
  assert.equal(brokenUniqueRule(new Error("eu_sessions: duplicate key 00000000-0000-4000-8000-000000000001")), null);
  assert.equal(brokenUniqueRule("eu_classes: duplicate eu_classes_join_code"), null);
});

/* ------------------------------ the same contract on both stores ------------------------------ */

const NOA = "aaaaaaaa-0000-4000-a000-000000000001";
const LIOR = "aaaaaaaa-0000-4000-a000-000000000002";
const T1 = "2026-12-07T09:00:00.000Z";
const T2 = "2026-12-07T09:05:00.000Z";
const T3 = "2026-12-07T09:10:00.000Z";

/** Everything the engine asks of a store, with what came back (or the error), in order. */
async function contract(store: WorldStore): Promise<Array<[string, unknown]>> {
  const log: Array<[string, unknown]> = [];
  const note = async (label: string, work: () => Promise<unknown>) => {
    try {
      log.push([label, await work()]);
    } catch (error) {
      log.push([label, `error: ${(error as Error).message}`]);
    }
  };
  const session = (over: Partial<EuSessionRow>): EuSessionRow => ({
    id: store.newId(),
    student_id: NOA,
    mode: "practice",
    kind: "part",
    unit_level: 5,
    rubric_id: activeRubric(5).id,
    form: [],
    goal: null,
    status: "active",
    voice_engine: "none",
    time_limit_seconds: null,
    started_at: T1,
    ended_at: null,
    created_at: T1,
    ...over,
  } as EuSessionRow);
  const ids = (found: Array<{ id: string }>) => found.map((r) => r.id);

  const s1 = await store.insert("eu_sessions", session({ created_at: T2 }));
  const s2 = await store.insert("eu_sessions", session({ created_at: T1, goal: { skill: "answer_both_questions", note: "עברית" } as never, status: "completed", ended_at: T3 }));
  const s3 = await store.insert("eu_sessions", session({ created_at: T2, student_id: LIOR, time_limit_seconds: 1800.5 }));
  const s4 = await store.insert("eu_sessions", session({ created_at: T3, status: "completed", ended_at: T3 }));
  log.push(["ids", [s1.id, s2.id, s3.id, s4.id]]);

  await note("written order", async () => ids(await store.find("eu_sessions")));
  await note("ascending, ties as written", async () => ids(await store.find("eu_sessions", { orderBy: "created_at" })));
  await note("descending, ties as written", async () => ids(await store.find("eu_sessions", { orderBy: "created_at", descending: true })));
  await note("null matches null", async () => ids(await store.find("eu_sessions", { where: { ended_at: null } })));
  await note("two columns", async () => ids(await store.find("eu_sessions", { where: { student_id: NOA, status: "completed" } })));
  await note("jsonb equality", async () => ids(await store.find("eu_sessions", { where: { goal: { note: "עברית", skill: "answer_both_questions" } as never } })));
  await note("one of", async () => ids(await store.find("eu_sessions", { anyOf: { column: "status", values: ["completed", "created"] } })));
  await note("one of nothing", async () => ids(await store.find("eu_sessions", { anyOf: { column: "status", values: [] } })));
  await note("filter and one of", async () => ids(await store.find("eu_sessions", { where: { student_id: NOA }, anyOf: { column: "status", values: ["active"] } })));
  await note("limit", async () => ids(await store.find("eu_sessions", { orderBy: "created_at", descending: true, limit: 2 })));
  await note("limit 0", async () => ids(await store.find("eu_sessions", { limit: 0 })));
  await note("get", async () => await store.get("eu_sessions", s3.id));
  await note("get nothing", async () => await store.get("eu_sessions", "00000000-0000-4000-8000-0000000fffff"));

  await note("claim", async () => await store.update("eu_sessions", s1.id, { status: "completed", ended_at: T3 }, { status: "active", ended_at: null }));
  await note("claim taken", async () => await store.update("eu_sessions", s1.id, { status: "abandoned" }, { status: "active" }));
  await note("to null", async () => await store.update("eu_sessions", s2.id, { goal: null, ended_at: null }));
  await note("empty patch", async () => await store.update("eu_sessions", s3.id, {}));
  await note("empty patch, expectation fails", async () => await store.update("eu_sessions", s3.id, {}, { status: "completed" }));
  await note("update nothing", async () => await store.update("eu_sessions", "00000000-0000-4000-8000-0000000fffff", { status: "completed" }));
  await note("duplicate", async () => await store.insert("eu_sessions", { ...s4 }));
  await note("undefined filter", async () => await store.find("eu_sessions", { where: { ended_at: undefined } }));
  await note("undefined patch", async () => await store.update("eu_sessions", s3.id, { ended_at: undefined }));
  await note("undefined expectation", async () => await store.update("eu_sessions", s3.id, { status: "completed" }, { ended_at: undefined }));

  for (const key of ["b", "B", "a.10", "a.9", "ä", "a-1", "A"]) await store.insert("eu_question_sets", fixtureSet(store, "A", { key }));
  await note("text by code point", async () => (await store.find("eu_question_sets", { orderBy: "key" })).map((r) => r.key));

  const consent = await store.insert("eu_consents", {
    id: store.newId(),
    student_id: NOA,
    scope: "notice",
    decision: "granted",
    basis: "student",
    notice_version: CONSENT_NOTICE_VERSION,
    recorded_by: NOA,
    evidence: {},
    created_at: T1,
  });
  await note("append-only update", async () => await store.update("eu_consents", consent.id, { decision: "withdrawn" }));
  await note("append-only remove", async () => await store.remove("eu_consents", consent.id));
  await note("remove", async () => await store.remove("eu_sessions", s4.id));
  await note("remove again", async () => await store.remove("eu_sessions", s4.id));
  await note("erase a table without student data", async () => await store.purgeStudent(NOA, ["eu_videos"]));
  await note("erase nothing", async () => await store.purgeStudent(NOA, []));
  await note("erase", async () => await store.purgeStudent(NOA, Object.keys(EU_STUDENT_COLUMNS) as EuTable[]));
  await note("after erasure", async () => ids(await store.find("eu_sessions")));
  await note("consents after erasure", async () => (await store.find("eu_consents")).length);
  await note("content after erasure", async () => await store.count("eu_question_sets"));
  return log;
}

test("the SQL store and the in-memory store keep the same contract", async () => {
  const memory = await contract(new MemoryEuStore());
  const sql = await contract(new TestSqlStore(await freshDb()));
  assert.deepEqual(sql, memory);

  // And the contract is what the engine relies on (both stores could otherwise be wrong alike).
  const said = Object.fromEntries(memory);
  const [s1, s2, s3, s4] = said.ids as string[];
  assert.deepEqual(said["written order"], [s1, s2, s3, s4]);
  assert.deepEqual(said["ascending, ties as written"], [s2, s1, s3, s4]);
  assert.deepEqual(said["descending, ties as written"], [s4, s1, s3, s2]);
  assert.deepEqual(said["null matches null"], [s1, s3]);
  assert.deepEqual(said["jsonb equality"], [s2]);
  assert.deepEqual(said["one of nothing"], []);
  assert.deepEqual(said["filter and one of"], [s1]);
  assert.deepEqual(said["limit"], [s4, s1]);
  assert.deepEqual(said["limit 0"], []);
  assert.equal(said["get nothing"], null);
  assert.equal((said.claim as EuSessionRow).status, "completed");
  assert.equal(said["claim taken"], null);
  assert.deepEqual([(said["to null"] as EuSessionRow).goal, (said["to null"] as EuSessionRow).ended_at], [null, null]);
  assert.equal((said["empty patch"] as EuSessionRow).id, s3);
  assert.equal(said["empty patch, expectation fails"], null);
  assert.equal(said["update nothing"], null);
  assert.equal(said.duplicate, `error: eu_sessions: duplicate key ${s4}`);
  assert.equal(said["undefined filter"], "error: eu_sessions: ended_at is undefined (null is SQL NULL)");
  assert.equal(said["undefined patch"], "error: eu_sessions: ended_at is undefined (null is SQL NULL)");
  assert.equal(said["undefined expectation"], "error: eu_sessions: ended_at is undefined (null is SQL NULL)");
  assert.deepEqual(said["text by code point"], ["A", "B", "a-1", "a.10", "a.9", "b", "ä"]);
  assert.equal(said["append-only update"], "error: eu_consents is append-only");
  assert.equal(said["append-only remove"], "error: eu_consents is append-only");
  assert.deepEqual([said.remove, said["remove again"]], [true, false]);
  assert.equal(said["erase a table without student data"], "error: eu_videos holds no student data");
  assert.equal(said["erase nothing"], 0);
  assert.equal(said.erase, 3, "Noa's two sessions and her consent, append-only or not");
  assert.deepEqual(said["after erasure"], [s3], "Lior's session stays");
  assert.deepEqual([said["consents after erasure"], said["content after erasure"]], [0, 7]);
});

/* ------------------------------ nothing reachable from the browser ------------------------------ */

test("the unit's tables, sequences and functions are closed to anon and authenticated; append-only is enforced for the service role", async () => {
  const db = await freshDb();
  const tables = await rows<{ name: string; rls: boolean; policies: number; anon: boolean; authed: boolean; svc_read: boolean; svc_change: boolean }>(
    db,
    `select c.relname as name, c.relrowsecurity as rls,
            (select count(*)::integer from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname) as policies,
            has_table_privilege('anon', c.oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN') as anon,
            has_table_privilege('authenticated', c.oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN') as authed,
            has_table_privilege('service_role', c.oid, 'SELECT') and has_table_privilege('service_role', c.oid, 'INSERT') as svc_read,
            has_table_privilege('service_role', c.oid, 'UPDATE, DELETE, TRUNCATE') as svc_change
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r' and c.relname like 'eu\\_%' order by 1`,
  );
  assert.deepEqual(tables.map((t) => t.name), TABLES);
  for (const t of tables) {
    assert.deepEqual([t.rls, t.policies, t.anon, t.authed, t.svc_read], [true, 0, false, false, true], t.name);
    assert.equal(t.svc_change, !EU_APPEND_ONLY.includes(t.name as EuTable), `${t.name}: the service role may change it only if it is not append-only`);
  }

  const sequences = await rows<{ name: string; open: boolean }>(
    db,
    `select c.relname as name, has_sequence_privilege('anon', c.oid, 'USAGE, SELECT, UPDATE') or has_sequence_privilege('authenticated', c.oid, 'USAGE, SELECT, UPDATE') as open
       from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'S' and c.relname like 'eu\\_%'`,
  );
  assert.equal(sequences.length, TABLES.length);
  assert.deepEqual(sequences.filter((s) => s.open), []);

  const functions = await rows<{ name: string; anon: boolean; authed: boolean; svc: boolean; definer: boolean; path: string[] | null }>(
    db,
    `select p.oid::regprocedure::text as name, has_function_privilege('anon', p.oid, 'EXECUTE') as anon,
            has_function_privilege('authenticated', p.oid, 'EXECUTE') as authed, has_function_privilege('service_role', p.oid, 'EXECUTE') as svc,
            p.prosecdef as definer, p.proconfig as path
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'eu\\_%'`,
  );
  assert.deepEqual(functions, [{ name: "eu_purge_student(uuid,text[])", anon: false, authed: false, svc: true, definer: true, path: ['search_path=""'] }]);

  // In practice: a signed-in student reads nothing and writes nothing, and cannot erase anyone.
  const student = await signUp(db, { name: "Noa Levi" });
  await as(db, student, async () => {
    await rejects(db.query("select * from public.eu_students"), "permission denied");
    await rejects(db.query("insert into public.eu_staff (user_id, role, granted_by, granted_at) values ($1, 'eu_admin', null, now())", [student.id]), "permission denied");
    await rejects(db.query("select public.eu_purge_student($1, array['eu_sessions'])", [student.id]), "permission denied");
  });
  await as(db, null, () => rejects(db.query("select * from public.eu_sessions"), "permission denied"));

  // Recordings and documents: private buckets with limits; no client policy reaches them.
  const buckets = await rows(db, `select id, public, file_size_limit::integer as size, allowed_mime_types as mime from storage.buckets where id like 'eu-%' order by id`);
  assert.deepEqual(buckets, [
    { id: "eu-documents", public: false, size: 12582912, mime: ["application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "text/plain"] },
    { id: "eu-recordings", public: false, size: 16777216, mime: ["audio/wav", "audio/x-wav", "audio/wave"] },
  ]);
  const storagePolicies = await rows(db, `select policyname from pg_policies where schemaname = 'storage' and (qual ilike '%eu-%' or with_check ilike '%eu-%')`);
  assert.deepEqual(storagePolicies, []);
});

/* ------------------------------ deletion and erasure ------------------------------ */

async function studentRows(db: PGlite, student: string): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const [table, column] of Object.entries(EU_STUDENT_COLUMNS)) {
    const [found] = await rows<{ n: number }>(db, `select count(*)::integer as n from public."${table}" where "${column}" = $1`, [student]);
    counts[table] = found.n;
  }
  return counts;
}

const none = () => Object.fromEntries(Object.keys(EU_STUDENT_COLUMNS).map((t) => [t, 0]));
const one = () => Object.fromEntries(Object.keys(EU_STUDENT_COLUMNS).map((t) => [t, 1]));

test("deleting an account deletes the student's unit data, append-only rows included; content and the audit log stay", async () => {
  const { db, who } = await populated();
  assert.deepEqual(await studentRows(db, who.student), one());
  await db.query("delete from auth.users where id = $1", [who.student]);
  assert.deepEqual(await studentRows(db, who.student), none());
  const [left] = await rows<{ classes: number; staff: number; sets: number; videos: number; audit: number }>(
    db,
    `select (select count(*)::integer from public.eu_classes) as classes, (select count(*)::integer from public.eu_staff) as staff,
            (select count(*)::integer from public.eu_question_sets) as sets, (select count(*)::integer from public.eu_videos) as videos,
            (select count(*)::integer from public.eu_audit_log) as audit`,
  );
  assert.deepEqual(left, { classes: 1, staff: 1, sets: 1, videos: 1, audit: 1 });

  // A teacher's account takes the teacher's classes with it; a staff account its role.
  await db.query("delete from auth.users where id = any($1::uuid[])", [[who.teacher, who.staff]]);
  const [after] = await rows<{ classes: number; staff: number; audit: number }>(
    db,
    `select (select count(*)::integer from public.eu_classes) as classes, (select count(*)::integer from public.eu_staff) as staff,
            (select count(*)::integer from public.eu_audit_log) as audit`,
  );
  assert.deepEqual(after, { classes: 0, staff: 0, audit: 1 });
});

test("erasure on request deletes every student row, append-only included, and only what it is asked to", async () => {
  const { db, store, who } = await populated();
  const ownBefore = await studentRows(db, who.student);
  assert.equal(await store.purgeStudent(who.student, EU_DELETE_ORDER), Object.keys(EU_STUDENT_COLUMNS).length);
  assert.deepEqual(await studentRows(db, who.student), none());
  assert.notDeepEqual(ownBefore, none());
  // The account itself, the content and the audit log are not the store's to erase.
  const [left] = await rows<{ account: number; sets: number; audit: number }>(
    db,
    `select (select count(*)::integer from auth.users where id = $1) as account, (select count(*)::integer from public.eu_question_sets) as sets,
            (select count(*)::integer from public.eu_audit_log) as audit`,
    [who.student],
  );
  assert.deepEqual(left, { account: 1, sets: 1, audit: 1 });

  // The function itself refuses a table it does not know, whatever calls it.
  await rejects(db.query("select public.eu_purge_student($1, array['eu_audit_log'])", [who.student]), "eu_audit_log holds no student data");
  await rejects(db.query("select public.eu_purge_student($1, array['pg_authid'])", [who.student]), "pg_authid holds no student data");
  await rejects(db.query("select public.eu_purge_student(null, array['eu_sessions'])"), "no student");
  await rejects(store.purgeStudent(who.student, ["eu_audit_log"]), "eu_audit_log holds no student data");
});

/* ------------------------------ who a user is ------------------------------ */

test("who a user is comes from the platform's access model, and content roles from eu_staff only", async () => {
  const db = await freshDb();
  const store = new SqlEuStore(pgliteExecutor(db));
  const AAL2 = { aal: "aal2" as const };
  const admin = await signUp(db, { name: "Platform Admin" });
  await rpc(db, "admin_bootstrap_super_admin", { p_email: admin.email });
  const student = await signUp(db, { name: "Noa Levi" });
  const pending = await signUp(db, { name: "Dr. Pending", requestedRole: "lecturer" });
  const lecturer = await signUp(db, { name: "Dr. Approved", requestedRole: "lecturer" });
  await as(db, admin, () => rpc(db, "admin_set_lecturer_approval", { p_user_id: lecturer.id, p_decision: "approved" }), AAL2);
  const guest = await signUp(db, { email: `guest-${Math.random().toString(36).slice(2)}@guest.podtask.app`, name: "Guest visitor" });
  const suspended = await signUp(db, { name: "Suspended Student" });
  await db.query("update public.user_access set status = 'suspended' where user_id = $1", [suspended.id]);
  const anonymous = "ffffffff-0000-4000-a000-000000000001";
  await db.query(`insert into auth.users (id, aud, role, is_anonymous) values ($1, 'authenticated', 'authenticated', true)`, [anonymous]);
  const editor = await signUp(db, { name: "Content Editor" });
  const unitAdmin = await signUp(db, { name: "Unit Admin", requestedRole: "lecturer" });
  await as(db, admin, () => rpc(db, "admin_set_lecturer_approval", { p_user_id: unitAdmin.id, p_decision: "approved" }), AAL2);
  for (const [who, role] of [[editor, "content_admin"], [unitAdmin, "eu_admin"]] as Array<[TestUser, "content_admin" | "eu_admin"]>) {
    await store.insert("eu_staff", { user_id: who.id, role, granted_by: admin.id, granted_at: AT });
  }

  const roles = async (id: string) => (await store.actor(id)).roles;
  assert.deepEqual(await roles(student.id), ["student"]);
  assert.deepEqual(await roles(pending.id), ["student"], "a lecturer awaiting approval is a student, as everywhere on the platform");
  assert.deepEqual(await roles(lecturer.id), ["teacher", "student"]);
  assert.deepEqual(await roles(admin.id), ["student"], "running the platform gives nothing in the unit by itself");
  assert.deepEqual(await roles(guest.id), []);
  assert.deepEqual(await roles(suspended.id), []);
  assert.deepEqual(await roles(anonymous), []);
  assert.deepEqual(await roles("ffffffff-0000-4000-a000-0000000000ff"), [], "an id with no account");
  assert.deepEqual(await roles(editor.id), ["student", "content_admin"]);
  assert.deepEqual(await roles(unitAdmin.id), ["teacher", "student", "content_admin", "eu_admin"]);

  const noa = await store.actor(student.id);
  assert.equal(noa.displayName, "Noa Levi");
  const [profile] = await rows<{ institution_id: string | null }>(db, "select institution_id from public.profiles where id = $1", [student.id]);
  assert.equal(noa.institutionId, profile.institution_id);
  assert.deepEqual(await store.actor(guest.id), { userId: guest.id, roles: [], institutionId: null, displayName: null }, "nothing about a guest is handed out");

  // Display names: full name first, the username when there is none, unknown ids left out.
  await db.query("update public.profiles set full_name = '  ', username = 'noa.levi' where id = $1", [student.id]);
  assert.deepEqual(await store.displayNames([student.id, lecturer.id, "ffffffff-0000-4000-a000-0000000000ff", student.id]), {
    [student.id]: "noa.levi",
    [lecturer.id]: "Dr. Approved",
  });
  assert.deepEqual(await store.displayNames([]), {});
});

test("on the platform as production has it today (profiles only, no access model), roles come from the profile", async () => {
  const db = await freshDb();
  const store = new SqlEuStore(pgliteExecutor(db));
  const student = await signUp(db, { name: "Noa Levi" });
  const lecturer = await signUp(db, { name: "Dr. Lecturer" });
  const admin = await signUp(db, { name: "Site Admin" });
  const guest = await signUp(db, { email: `guest-${Math.random().toString(36).slice(2)}@guest.podtask.app`, name: "Guest visitor" });
  const anonymous = "ffffffff-0000-4000-a000-000000000002";
  await db.query(`insert into auth.users (id, aud, role, is_anonymous) values ($1, 'authenticated', 'authenticated', true)`, [anonymous]);
  const editor = await signUp(db, { name: "Content Editor" });
  // Production has no user_access and no platform_admins; lecturers and admins are profile roles set by an administrator.
  await db.query("update public.profiles set role = 'lecturer' where id = $1", [lecturer.id]);
  await db.query("update public.profiles set role = 'admin' where id = $1", [admin.id]);
  await db.exec("drop table public.user_access cascade; drop table public.platform_admins cascade;");
  await store.insert("eu_staff", { user_id: editor.id, role: "content_admin", granted_by: admin.id, granted_at: AT });

  const roles = async (id: string) => (await store.actor(id)).roles;
  assert.deepEqual(await roles(student.id), ["student"]);
  assert.deepEqual(await roles(lecturer.id), ["teacher", "student"]);
  assert.deepEqual(await roles(admin.id), ["teacher", "student"]);
  assert.deepEqual(await roles(guest.id), [], "a guest session");
  assert.deepEqual(await roles(anonymous), [], "an anonymous sign-in");
  assert.deepEqual(await roles("ffffffff-0000-4000-a000-0000000000ff"), [], "an id with no account");
  assert.deepEqual(await roles(editor.id), ["student", "content_admin"]);
  assert.equal((await store.actor(lecturer.id)).displayName, "Dr. Lecturer");
});

test("as the service role, which is how the eu function runs, the store does everything and append-only tables refuse changes in the database", async () => {
  const db = await freshDb();
  const shaped = await shape(db);
  const who = await people(db);
  const full = fullRows(shaped, who);
  await db.exec("set role service_role");
  try {
    const store = new SqlEuStore(pgliteExecutor(db));
    for (const table of insertOrder(shaped)) await store.insert(table, full[table] as never);
    for (const table of TABLES) assert.deepEqual(await store.get(table, full[table][EU_PRIMARY_KEYS[table]] as string), full[table], table);
    const session = full.eu_sessions.id as string;
    assert.equal((await store.update("eu_sessions", session, { status: "completed" }, { status: full.eu_sessions.status as never }))?.status, "completed");

    // The database refuses on its own, whatever the code asks.
    await rejects(db.query("update public.eu_consents set decision = 'withdrawn'"), "permission denied");
    await rejects(db.query("delete from public.eu_evaluations"), "permission denied");
    await rejects(db.query("truncate public.eu_audit_log"), "permission denied");
    await rejects(db.query("select * from auth.users"), "permission denied");

    assert.deepEqual((await store.actor(who.student)).roles, ["student"]);
    assert.deepEqual(await store.displayNames([who.teacher]), { [who.teacher]: "Tamar Golan" });
    assert.equal(await store.purgeStudent(who.student, EU_DELETE_ORDER), Object.keys(EU_STUDENT_COLUMNS).length);
    assert.deepEqual(await studentRows(db, who.student), none());
  } finally {
    await db.exec("reset role");
  }
});

/* ------------------------------ the harness itself ------------------------------ */

test("the test store makes an account for every user a row names, so the engine suites can run on Postgres", async () => {
  const db = await freshDb();
  const store = new TestSqlStore(db);
  await ensureAccount(db, NOA, "Noa Levi");
  await store.insert("eu_consents", {
    id: store.newId(),
    student_id: LIOR,
    scope: "notice",
    decision: "granted",
    basis: "student",
    notice_version: CONSENT_NOTICE_VERSION,
    recorded_by: LIOR,
    evidence: {},
    created_at: store.now(),
  });
  const accounts = await rows<{ id: string }>(db, "select id from auth.users where id = any($1::uuid[]) order by id", [[NOA, LIOR]]);
  assert.deepEqual(accounts.map((a) => a.id), [NOA, LIOR]);
  assert.equal(await store.count("eu_consents"), 1);
  await rejects(store.count("pg_authid" as EuTable), "unknown table");
});
