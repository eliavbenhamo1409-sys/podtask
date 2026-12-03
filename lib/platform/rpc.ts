/**
 * Calls to the platform RPCs (supabase/migrations/20261203000001_pedagogical_platform.sql).
 *
 * The generated `database.types.ts` predates the platform migration, so these
 * calls go through an untyped `rpc` and each caller states the result type.
 * The RPCs raise short machine codes (`weights_must_sum_to_100`,
 * `lecturer_not_approved`, `mfa_required`...) as the error message; `code`
 * carries that code so the UI can map it to copy.
 *
 * `missing` is true when the database does not have the function at all
 * (a deployment where the migration has not been applied): screens show an
 * honest "not enabled here" state instead of failing or faking data.
 */
export interface RpcError {
  code: string;
  message: string;
  missing: boolean;
}

export interface RpcResult<T> {
  data: T | null;
  error: RpcError | null;
}

interface RpcCapable {
  rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }>;
}

const CODE_RE = /^[a-z][a-z0-9_]{2,63}$/;

export function rpcErrorCode(message: string): string {
  const first = (message ?? "").trim().split(/[\s:]/)[0] ?? "";
  return CODE_RE.test(first) ? first : "unexpected_error";
}

export async function callRpc<T>(client: unknown, fn: string, args: Record<string, unknown> = {}): Promise<RpcResult<T>> {
  try {
    const { data, error } = await (client as RpcCapable).rpc(fn, args);
    if (error) {
      const missing = error.code === "PGRST202" || error.code === "42883" || /could not find the function/i.test(error.message);
      return { data: null, error: { code: missing ? "platform_not_enabled" : rpcErrorCode(error.message), message: error.message, missing } };
    }
    return { data: data as T, error: null };
  } catch (e) {
    return { data: null, error: { code: "network_error", message: (e as Error)?.message ?? "network_error", missing: false } };
  }
}
