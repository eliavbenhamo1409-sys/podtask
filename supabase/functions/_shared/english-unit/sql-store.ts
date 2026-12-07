/**
 * The Postgres `EuStore`: rows in the `eu_*` tables (migration
 * `20261207000001_english_unit.sql`).
 *
 * It runs on a minimal executor, `(text, params) => rows`, so that the same
 * code runs on PGlite in the tests and on the database in production (the
 * `eu` edge function hands it its driver). It behaves as the in-memory store
 * does, which the tests check side by side:
 *  - a row reads back exactly as it was written (times as ISO strings,
 *    jsonb as the objects it holds, SQL NULL as null);
 *  - `find` without an order returns rows in the order they were written,
 *    and ties of an order keep that order (the hidden `seq` column);
 *  - an update with `expect` changes the row only if every listed column
 *    still holds that value (`is not distinct from`, so null works);
 *  - append-only tables refuse updates and deletes here as well as in the
 *    database; erasure on request goes through `eu_purge_student`;
 *  - `undefined` is refused in a filter, a patch or a row (null is SQL
 *    NULL), as the in-memory store refuses it.
 *
 * Every table and column name comes from `EU_SCHEMA`, never from input; a
 * name it does not know is refused before any SQL is written. jsonb values
 * are sent as text and cast in SQL, so a driver that would serialise a
 * jsonb parameter itself cannot encode the JSON twice.
 */
import type { EuStore, FindOptions } from "./store.ts";
import { EU_SCHEMA, SQL_TYPE, type ColumnSpec } from "./sql-schema.ts";
import { EU_APPEND_ONLY, EU_PRIMARY_KEYS, EU_STUDENT_COLUMNS, type EuActor, type EuRole, type EuTable, type EuTables } from "./tables.ts";

/** Runs one statement with positional parameters ($1, $2, ...) and returns its rows. */
export type SqlExecutor = (text: string, params: readonly unknown[]) => Promise<Array<Record<string, unknown>>>;

export interface SqlStoreOptions {
  /** Defaults: the real clock and random v4 ids. */
  now?: () => string;
  newId?: () => string;
}

/** Postgres's code for a unique violation. */
const UNIQUE_VIOLATION = "23505";

/**
 * The platform's guest rule, as `private.is_guest_email` has it (migration
 * 20260520000001): guest sessions (`…@guest.podtask.app`) and anonymous
 * sign-ins (`anon-…@guest.podtask.local`). A profile without an address is
 * treated as a guest.
 */
function isGuestEmail(email: unknown): boolean {
  if (typeof email !== "string" || email.trim() === "") return true;
  const address = email.trim();
  return /@guest\.podtask\.(app|local)$/i.test(address) || /^anon-/i.test(address);
}

function quote(name: string): string {
  if (!/^[a-z_][a-z0-9_]*$/.test(name)) throw new Error(`not a column name: ${name}`);
  return `"${name}"`;
}

function columnsOf<T extends EuTable>(table: T): Record<string, ColumnSpec> {
  const columns = EU_SCHEMA[table] as unknown as Record<string, ColumnSpec> | undefined;
  if (!columns) throw new Error(`unknown table: ${table}`);
  return columns;
}

function spec(table: EuTable, column: string): ColumnSpec {
  const found = columnsOf(table)[column];
  if (!found) throw new Error(`${table}: unknown column ${column}`);
  return found;
}

/** The parameter `$index` cast to the column's type; jsonb goes through text (see above). */
function slot(column: ColumnSpec, index: number): string {
  return column.kind === "json" ? `$${index}::text::jsonb` : `$${index}::${SQL_TYPE[column.kind]}`;
}

/** A filter, a patch or a row may not hold `undefined`: say null. */
function defined(table: EuTable, column: string, value: unknown): unknown {
  if (value === undefined) throw new Error(`${table}: ${column} is undefined (null is SQL NULL)`);
  return value;
}

/** A JS value as the parameter of its column (the SQL casts it). */
function encode(column: ColumnSpec, value: unknown): unknown {
  if (value === null || value === undefined) return null;
  switch (column.kind) {
    case "json":
      return JSON.stringify(value);
    case "time":
      return typeof value === "string" ? value : new Date(value as number).toISOString();
    default:
      return value;
  }
}

/** A value the driver returned, as the row type has it. */
function decode(column: ColumnSpec, value: unknown): unknown {
  if (value === null || value === undefined) return null;
  switch (column.kind) {
    case "time":
      return (value instanceof Date ? value : new Date(String(value))).toISOString();
    case "int":
    case "float":
      return typeof value === "number" ? value : Number(value);
    case "bool":
      return typeof value === "boolean" ? value : value === "t" || value === "true";
    case "json":
      // The executor returns jsonb parsed; a driver that hands back text is parsed here (no jsonb column holds a bare string).
      return typeof value === "string" ? JSON.parse(value) : value;
    default:
      return value;
  }
}

/**
 * A unique violation as the store's error: a primary key says "duplicate key"
 * as the in-memory store does; another unique index is named (its name says
 * which rule the row broke). Anything else is not a unique violation: null.
 */
function uniqueViolation(error: unknown, table: EuTable, key: string): Error | null {
  if (typeof error !== "object" || error === null || (error as { code?: unknown }).code !== UNIQUE_VIOLATION) return null;
  const found = error as { constraint?: unknown; constraint_name?: unknown };
  const constraint = typeof found.constraint === "string" ? found.constraint : typeof found.constraint_name === "string" ? found.constraint_name : null;
  return constraint && !constraint.endsWith("_pkey") ? new Error(`${table}: duplicate ${constraint}`) : new Error(`${table}: duplicate key ${key}`);
}

export class SqlEuStore implements EuStore {
  private readonly run: SqlExecutor;
  private readonly clock: () => string;
  private readonly ids: () => string;

  constructor(run: SqlExecutor, options: SqlStoreOptions = {}) {
    this.run = run;
    this.clock = options.now ?? (() => new Date().toISOString());
    this.ids = options.newId ?? (() => crypto.randomUUID());
  }

  /** The columns of a table as a select list. */
  private selectList(table: EuTable): string {
    return Object.keys(columnsOf(table)).map(quote).join(", ");
  }

  private toRow<T extends EuTable>(table: T, raw: Record<string, unknown>): EuTables[T] {
    const row: Record<string, unknown> = {};
    for (const [name, column] of Object.entries(columnsOf(table))) row[name] = decode(column, raw[name]);
    return row as unknown as EuTables[T];
  }

  /** `column is not distinct from $n::type`, for where and expect. */
  private condition(table: EuTable, column: string, value: unknown, params: unknown[]): string {
    const found = spec(table, column);
    params.push(encode(found, defined(table, column, value)));
    return `${quote(column)} is not distinct from ${slot(found, params.length)}`;
  }

  async get<T extends EuTable>(table: T, id: string): Promise<EuTables[T] | null> {
    const key = EU_PRIMARY_KEYS[table];
    const rows = await this.run(`select ${this.selectList(table)} from public.${quote(table)} where ${quote(key)} = $1::uuid`, [id]);
    return rows[0] ? this.toRow(table, rows[0]) : null;
  }

  async find<T extends EuTable>(table: T, options: FindOptions<EuTables[T]> = {}): Promise<Array<EuTables[T]>> {
    const params: unknown[] = [];
    const where: string[] = [];
    for (const [column, value] of Object.entries((options.where ?? {}) as Record<string, unknown>)) {
      where.push(this.condition(table, column, value, params));
    }
    if (options.anyOf) {
      const column = spec(table, options.anyOf.column);
      if (options.anyOf.values.length === 0) return [];
      const slots = options.anyOf.values.map((value) => {
        params.push(encode(column, defined(table, options.anyOf!.column, value)));
        return slot(column, params.length);
      });
      where.push(`${quote(options.anyOf.column)} in (${slots.join(", ")})`);
    }
    let text = `select ${this.selectList(table)} from public.${quote(table)}`;
    if (where.length > 0) text += ` where ${where.join(" and ")}`;
    // Ties keep the order the rows were written in, as a stable sort of the in-memory store does;
    // text compares by code point (collation "C"), as JavaScript compares strings, whatever the database's locale.
    if (options.orderBy) {
      const collate = spec(table, options.orderBy).kind === "text" ? ` collate "C"` : "";
      text += ` order by ${quote(options.orderBy)}${collate} ${options.descending ? "desc" : "asc"}, "seq" asc`;
    } else {
      text += ` order by "seq" asc`;
    }
    if (options.limit !== undefined) {
      params.push(Math.max(0, Math.floor(options.limit)));
      text += ` limit $${params.length}::integer`;
    }
    const rows = await this.run(text, params);
    return rows.map((raw) => this.toRow(table, raw));
  }

  async insert<T extends EuTable>(table: T, row: EuTables[T]): Promise<EuTables[T]> {
    const columns = columnsOf(table);
    const names = Object.keys(columns);
    const values = row as unknown as Record<string, unknown>;
    const key = values[EU_PRIMARY_KEYS[table]];
    if (typeof key !== "string" || key.length === 0) throw new Error(`${table}: missing primary key ${EU_PRIMARY_KEYS[table]}`);
    for (const name of Object.keys(values)) if (!(name in columns)) throw new Error(`${table}: unknown column ${name}`);
    for (const name of names) if (values[name] === undefined) throw new Error(`${table}: missing column ${name}`);
    const params = names.map((name) => encode(columns[name], values[name]));
    const slots = names.map((name, index) => slot(columns[name], index + 1));
    try {
      const rows = await this.run(
        `insert into public.${quote(table)} (${names.map(quote).join(", ")}) values (${slots.join(", ")}) returning ${this.selectList(table)}`,
        params,
      );
      return this.toRow(table, rows[0]);
    } catch (error) {
      throw uniqueViolation(error, table, key) ?? error;
    }
  }

  async update<T extends EuTable>(
    table: T,
    id: string,
    patch: Partial<EuTables[T]>,
    expect?: Partial<EuTables[T]>,
  ): Promise<EuTables[T] | null> {
    if (EU_APPEND_ONLY.includes(table)) throw new Error(`${table} is append-only`);
    const key = EU_PRIMARY_KEYS[table];
    const params: unknown[] = [id];
    const sets: string[] = [];
    for (const [column, value] of Object.entries(patch as Record<string, unknown>)) {
      const found = spec(table, column);
      params.push(encode(found, defined(table, column, value)));
      sets.push(`${quote(column)} = ${slot(found, params.length)}`);
    }
    const where = [`${quote(key)} = $1::uuid`];
    for (const [column, value] of Object.entries((expect ?? {}) as Record<string, unknown>)) {
      where.push(this.condition(table, column, value, params));
    }
    const text =
      sets.length > 0
        ? `update public.${quote(table)} set ${sets.join(", ")} where ${where.join(" and ")} returning ${this.selectList(table)}`
        : `select ${this.selectList(table)} from public.${quote(table)} where ${where.join(" and ")}`;
    try {
      const rows = await this.run(text, params);
      return rows[0] ? this.toRow(table, rows[0]) : null;
    } catch (error) {
      throw uniqueViolation(error, table, id) ?? error;
    }
  }

  async remove<T extends EuTable>(table: T, id: string): Promise<boolean> {
    if (EU_APPEND_ONLY.includes(table)) throw new Error(`${table} is append-only`);
    const key = EU_PRIMARY_KEYS[table];
    const rows = await this.run(`delete from public.${quote(table)} where ${quote(key)} = $1::uuid returning ${quote(key)}`, [id]);
    return rows.length > 0;
  }

  async purgeStudent(studentId: string, tables: readonly EuTable[]): Promise<number> {
    for (const name of tables) if (!EU_STUDENT_COLUMNS[name]) throw new Error(`${name} holds no student data`);
    if (tables.length === 0) return 0;
    const rows = await this.run(`select public.eu_purge_student($1::uuid, string_to_array($2::text, ',')) as removed`, [studentId, tables.join(",")]);
    return Number(rows[0]?.removed ?? 0);
  }

  /**
   * Who a user is in the unit, from the account's profile, which every
   * version of the platform has (`profiles.role`: student, lecturer, admin):
   *  - no profile, or a guest (the platform's own rule, `is_guest_email`:
   *    guest sessions and anonymous sign-ins): no role at all;
   *  - a lecturer or an administrator: a teacher (who may also try the unit
   *    with their own voice);
   *  - anyone else: a student.
   * Where the platform's access model exists (`user_access`), an account
   * that is a guest there, suspended or awaiting deletion has no role
   * either; a lecturer awaiting approval is a student there, as
   * `profiles.role` already says. Content roles come from `eu_staff` only.
   * Nothing here reads `auth.users`, which the service role cannot read.
   */
  async actor(userId: string): Promise<EuActor> {
    const none: EuActor = { userId, roles: [], institutionId: null, displayName: null };
    const rows = await this.run(
      `select p.role::text as role, p.email, p.institution_id,
              coalesce(nullif(btrim(p.full_name), ''), nullif(btrim(p.username), '')) as display_name,
              s.role as staff_role, to_regclass('public.user_access') is not null as access_model
         from public.profiles p
         left join public.eu_staff s on s.user_id = p.id
        where p.id = $1::uuid`,
      [userId],
    );
    const found = rows[0];
    if (!found || isGuestEmail(found.email)) return none;
    if (found.access_model === true) {
      const [access] = await this.run(`select role::text as role, status::text as status from public.user_access where user_id = $1::uuid`, [userId]);
      if (!access || access.role === "guest" || access.status !== "active") return none;
    }
    const roles: EuRole[] = found.role === "lecturer" || found.role === "admin" ? ["teacher", "student"] : ["student"];
    if (found.staff_role === "content_admin") roles.push("content_admin");
    if (found.staff_role === "eu_admin") roles.push("content_admin", "eu_admin");
    return {
      userId,
      roles,
      institutionId: typeof found.institution_id === "string" ? found.institution_id : null,
      displayName: typeof found.display_name === "string" ? found.display_name : null,
    };
  }

  async displayNames(userIds: readonly string[]): Promise<Record<string, string>> {
    const ids = [...new Set(userIds)];
    if (ids.length === 0) return {};
    const slots = ids.map((_, index) => `$${index + 1}::uuid`);
    const rows = await this.run(
      `select id, coalesce(nullif(btrim(full_name), ''), nullif(btrim(username), '')) as name from public.profiles where id in (${slots.join(", ")})`,
      ids,
    );
    const names: Record<string, string> = {};
    for (const row of rows) if (typeof row.name === "string") names[String(row.id)] = row.name;
    return names;
  }

  now(): string {
    return this.clock();
  }

  newId(): string {
    return this.ids();
  }
}
