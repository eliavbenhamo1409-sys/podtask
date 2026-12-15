/**
 * The storage boundary of the English Unit.
 *
 * Every use case reads and writes through `EuStore`, a small repository
 * typed by `tables.ts`. Two implementations exist: the Supabase one (rows
 * in the `eu_*` tables) and the in-memory one (`memory-store.ts`), which
 * the tests and the local development gate run the same use cases against.
 *
 * The store carries no rules. Who may do what is decided in the use cases
 * (and, again, by row level security in the database).
 */
import type { EuActor, EuTable, EuTables } from "./tables.ts";

export interface FindOptions<R> {
  /** Columns that must equal the given values (null matches null; undefined is refused). */
  where?: Partial<R>;
  /** One column that must be one of the given values. */
  anyOf?: { column: keyof R & string; values: ReadonlyArray<string | number> };
  /** A column that is never null; ties keep the order rows were written in, text compares by code point. */
  orderBy?: keyof R & string;
  descending?: boolean;
  limit?: number;
}

export interface EuStore {
  get<T extends EuTable>(table: T, id: string): Promise<EuTables[T] | null>;
  find<T extends EuTable>(table: T, options?: FindOptions<EuTables[T]>): Promise<Array<EuTables[T]>>;
  insert<T extends EuTable>(table: T, row: EuTables[T]): Promise<EuTables[T]>;
  /**
   * Changes a row only if it still matches `expect` (every listed column
   * equal). Returns the new row, or null when the row is gone or no longer
   * matches: the way to claim work without two workers taking it.
   */
  update<T extends EuTable>(
    table: T,
    id: string,
    patch: Partial<EuTables[T]>,
    expect?: Partial<EuTables[T]>,
  ): Promise<EuTables[T] | null>;
  /** Deletes one row. Refused on append-only tables. Returns whether a row was deleted. */
  remove<T extends EuTable>(table: T, id: string): Promise<boolean>;
  /**
   * Erasure on request: deletes every row of the named tables that belongs
   * to the student (`EU_STUDENT_COLUMNS`), append-only tables included.
   * Returns the number of rows deleted. The caller removes the files.
   */
  purgeStudent(studentId: string, tables: readonly EuTable[]): Promise<number>;
  /** Who a signed-in user is in the English Unit. */
  actor(userId: string): Promise<EuActor>;
  /** Display names from the accounts' profiles, for screens. Unknown ids are left out. */
  displayNames(userIds: readonly string[]): Promise<Record<string, string>>;
  /** Server time and new ids, so that tests are deterministic. */
  now(): string;
  newId(): string;
}

export class EuError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(code: string, status = 400, message?: string) {
    super(message ?? code);
    this.name = "EuError";
    this.code = code;
    this.status = status;
  }
}

export function forbidden(code = "forbidden"): EuError {
  return new EuError(code, 403);
}
export function notFound(code = "not_found"): EuError {
  return new EuError(code, 404);
}
export function conflict(code: string): EuError {
  return new EuError(code, 409);
}
export function invalid(code: string): EuError {
  return new EuError(code, 422);
}

/**
 * The unique rule a failed write broke, by name (`EU_UNIQUE_RULES`), or
 * null for any other error. Both stores word it the same way:
 * "<table>: duplicate <rule>".
 */
/** Whether a write failed because a row with the same primary key exists (both stores say "duplicate key"). */
export function duplicatePrimaryKey(error: unknown): boolean {
  return error instanceof Error && /: duplicate key /.test(error.message);
}

export function brokenUniqueRule(error: unknown): string | null {
  if (!(error instanceof Error)) return null;
  const found = /: duplicate ([a-z_]+)$/.exec(error.message);
  return found && found[1] !== "key" ? found[1] : null;
}
