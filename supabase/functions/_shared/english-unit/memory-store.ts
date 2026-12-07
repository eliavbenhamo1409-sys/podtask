/**
 * The in-memory `EuStore`: the same contract as the database, in a Map.
 * Used by the Node tests and by the local development gate (never in a
 * production build). It mirrors the database behaviours the use cases rely
 * on: append-only tables refuse updates, a conditional update is atomic,
 * and the unique rules of the migration refuse the same rows
 * (`EU_UNIQUE_RULES`).
 */
import type { EuStore, FindOptions } from "./store.ts";
import { EU_APPEND_ONLY, EU_PRIMARY_KEYS, EU_STUDENT_COLUMNS, EU_UNIQUE_RULES, type EuActor, type EuTable, type EuTables } from "./tables.ts";

export interface MemoryStoreOptions {
  /** Start of the clock, ISO. Each `now()` call advances it by `tickMs`. */
  startAt?: string;
  tickMs?: number;
  /** Use the real time instead of the stepping clock (the development gate; tests keep the stepping clock). */
  realClock?: boolean;
}

/** A filter or a patch may not hold `undefined` (null is null), as in the SQL store. */
function noUndefined(table: EuTable, values: object | undefined): void {
  for (const [column, value] of Object.entries(values ?? {})) {
    if (value === undefined) throw new Error(`${table}: ${column} is undefined (null is SQL NULL)`);
  }
}

/** Equality as jsonb has it: arrays in order, objects whatever the order of their keys. */
function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((item, index) => sameValue(item, b[index]));
  }
  const x = a as Record<string, unknown>;
  const y = b as Record<string, unknown>;
  const keys = Object.keys(x);
  return keys.length === Object.keys(y).length && keys.every((key) => Object.hasOwn(y, key) && sameValue(x[key], y[key]));
}

type Row = Record<string, unknown>;

/** Refuses a row that would break a unique rule of its table against any other row. */
function checkUnique(table: EuTable, rows: ReadonlyMap<string, unknown>, key: string, row: Row): void {
  for (const rule of EU_UNIQUE_RULES) {
    if (rule.table !== table) continue;
    if (rule.where && row[rule.where.column] !== rule.where.equals) continue;
    if (rule.columns.some((column) => row[column] === null || row[column] === undefined)) continue;
    for (const [otherKey, value] of rows) {
      if (otherKey === key) continue;
      const other = value as Row;
      if (rule.where && other[rule.where.column] !== rule.where.equals) continue;
      if (rule.columns.every((column) => sameValue(other[column], row[column]))) throw new Error(`${table}: duplicate ${rule.name}`);
    }
  }
}

export class MemoryEuStore implements EuStore {
  private readonly tables = new Map<EuTable, Map<string, unknown>>();
  private readonly actors = new Map<string, EuActor>();
  private clock: number;
  private readonly tickMs: number;
  private readonly realClock: boolean;
  private counter = 0;

  constructor(options: MemoryStoreOptions = {}) {
    this.clock = Date.parse(options.startAt ?? "2026-12-07T08:00:00.000Z");
    this.tickMs = options.tickMs ?? 1000;
    this.realClock = options.realClock === true;
  }

  setActor(actor: EuActor): void {
    this.actors.set(actor.userId, structuredClone(actor));
  }

  /** Moves the clock forward (to test stale claims and time limits). */
  advance(ms: number): void {
    this.clock += ms;
  }

  private table<T extends EuTable>(name: T): Map<string, EuTables[T]> {
    let rows = this.tables.get(name);
    if (!rows) {
      rows = new Map();
      this.tables.set(name, rows);
    }
    return rows as Map<string, EuTables[T]>;
  }

  private keyOf<T extends EuTable>(table: T, row: EuTables[T]): string {
    const column = EU_PRIMARY_KEYS[table] as keyof EuTables[T];
    const key = row[column];
    if (typeof key !== "string" || key.length === 0) throw new Error(`${table}: missing primary key ${String(column)}`);
    return key;
  }

  async get<T extends EuTable>(table: T, id: string): Promise<EuTables[T] | null> {
    const row = this.table(table).get(id);
    return row ? structuredClone(row) : null;
  }

  async find<T extends EuTable>(table: T, options: FindOptions<EuTables[T]> = {}): Promise<Array<EuTables[T]>> {
    let rows = [...this.table(table).values()];
    const where = options.where as Record<string, unknown> | undefined;
    noUndefined(table, where);
    if (options.anyOf?.values.some((value) => value === undefined)) throw new Error(`${table}: ${options.anyOf.column} is undefined (null is SQL NULL)`);
    if (where) {
      rows = rows.filter((row) => Object.entries(where).every(([k, v]) => sameValue((row as unknown as Record<string, unknown>)[k], v)));
    }
    if (options.anyOf) {
      const { column, values } = options.anyOf;
      rows = rows.filter((row) => values.includes((row as unknown as Record<string, unknown>)[column] as string | number));
    }
    if (options.orderBy) {
      const column = options.orderBy;
      const direction = options.descending ? -1 : 1;
      rows.sort((a, b) => {
        const x = (a as unknown as Record<string, unknown>)[column] as string | number;
        const y = (b as unknown as Record<string, unknown>)[column] as string | number;
        return x < y ? -direction : x > y ? direction : 0;
      });
    }
    if (options.limit !== undefined) rows = rows.slice(0, options.limit);
    return rows.map((row) => structuredClone(row));
  }

  async insert<T extends EuTable>(table: T, row: EuTables[T]): Promise<EuTables[T]> {
    const key = this.keyOf(table, row);
    const rows = this.table(table);
    if (rows.has(key)) throw new Error(`${table}: duplicate key ${key}`);
    checkUnique(table, rows, key, row as unknown as Row);
    rows.set(key, structuredClone(row));
    return structuredClone(row);
  }

  async update<T extends EuTable>(
    table: T,
    id: string,
    patch: Partial<EuTables[T]>,
    expect?: Partial<EuTables[T]>,
  ): Promise<EuTables[T] | null> {
    if (EU_APPEND_ONLY.includes(table)) throw new Error(`${table} is append-only`);
    noUndefined(table, patch);
    noUndefined(table, expect);
    const rows = this.table(table);
    const current = rows.get(id);
    if (!current) return null;
    if (expect) {
      const matches = Object.entries(expect as Record<string, unknown>).every(([k, v]) =>
        sameValue((current as unknown as Record<string, unknown>)[k], v),
      );
      if (!matches) return null;
    }
    const next = { ...current, ...structuredClone(patch) } as EuTables[T];
    checkUnique(table, rows, id, next as unknown as Row);
    rows.set(id, next);
    return structuredClone(next);
  }

  async remove<T extends EuTable>(table: T, id: string): Promise<boolean> {
    if (EU_APPEND_ONLY.includes(table)) throw new Error(`${table} is append-only`);
    return this.table(table).delete(id);
  }

  async purgeStudent(studentId: string, tables: readonly EuTable[]): Promise<number> {
    let removed = 0;
    for (const name of tables) {
      const column = EU_STUDENT_COLUMNS[name];
      if (!column) throw new Error(`${name} holds no student data`);
      const rows = this.table(name);
      for (const [key, row] of [...rows.entries()]) {
        if ((row as unknown as Record<string, unknown>)[column] === studentId) {
          rows.delete(key);
          removed += 1;
        }
      }
    }
    return removed;
  }

  async actor(userId: string): Promise<EuActor> {
    const found = this.actors.get(userId);
    return found ? structuredClone(found) : { userId, roles: ["student"], institutionId: null, displayName: null };
  }

  async displayNames(userIds: readonly string[]): Promise<Record<string, string>> {
    const names: Record<string, string> = {};
    for (const id of userIds) {
      const name = this.actors.get(id)?.displayName;
      if (name) names[id] = name;
    }
    return names;
  }

  now(): string {
    if (this.realClock) return new Date().toISOString();
    const at = new Date(this.clock).toISOString();
    this.clock += this.tickMs;
    return at;
  }

  /** The current time without advancing the clock (for fakes that share it). */
  peek(): string {
    if (this.realClock) return new Date().toISOString();
    return new Date(this.clock).toISOString();
  }

  newId(): string {
    this.counter += 1;
    const tail = this.counter.toString(16).padStart(12, "0");
    return `00000000-0000-4000-8000-${tail}`;
  }

  /** Number of rows in a table (tests). */
  count(table: EuTable): number {
    return this.table(table).size;
  }
}
