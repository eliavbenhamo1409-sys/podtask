/**
 * The SQL store's executor over a Postgres driver (postgres.js in the `eu`
 * edge function), described here by the two calls it needs so that this file
 * imports no driver and runs in Node's tests as well.
 *
 * Every statement runs in a short transaction of its own that first takes
 * the role `service_role` and a statement timeout, both `local`:
 *  - the role makes the database's own privileges apply to the unit's code
 *    (append-only tables refuse updates and deletes even if the code asked);
 *    the connection's login role owns the tables and would bypass them;
 *  - `local` settings end with the transaction, so nothing leaks to the
 *    next user of a pooled connection (a session-level `set role` would);
 *  - the timeout keeps a slow statement from holding a connection of the
 *    database the main product shares.
 * No transaction spans a model call: the store's operations are single
 * statements, and claims are conditional updates.
 */
import type { SqlExecutor } from "../sql-store.ts";

/** A transaction of the driver: one call that runs SQL with positional parameters. */
export interface PgTransaction {
  unsafe(text: string, params?: unknown[]): PromiseLike<ReadonlyArray<Record<string, unknown>>>;
}

/** The driver: one call that runs a function inside a transaction (BEGIN … COMMIT, ROLLBACK on a throw). */
export interface PgClient {
  begin<T>(work: (transaction: PgTransaction) => Promise<T>): PromiseLike<T>;
}

export interface ExecutorOptions {
  /** Default 8 s. */
  statementTimeoutMs?: number;
}

export function serviceRoleExecutor(client: PgClient, options: ExecutorOptions = {}): SqlExecutor {
  const timeout = Math.max(100, Math.floor(options.statementTimeoutMs ?? 8000));
  return async (text, params) => {
    const rows = await client.begin(async (transaction) => {
      await transaction.unsafe("set local role service_role");
      await transaction.unsafe(`set local statement_timeout = ${timeout}`);
      return await transaction.unsafe(text, [...params]);
    });
    return [...rows];
  };
}
