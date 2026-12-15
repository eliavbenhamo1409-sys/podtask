/**
 * An error of the English Unit API as a screen sees it: a stable code and
 * the HTTP status. Screens decide by `code`, never by a message.
 *
 *   not_signed_in   nobody is signed in (401)
 *   not_connected   the unit's backend is not reachable from this deployment
 *   network         the request did not get through (status 0)
 *   forbidden / not_found / <field>_... / <rule>   answers of the server
 */
export class EuClientError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, status: number) {
    super(code);
    this.name = "EuClientError";
    this.code = code;
    this.status = status;
  }
}

export function euErrorCode(error: unknown): string | null {
  return error instanceof EuClientError ? error.code : null;
}

/** "Try again in a moment", as opposed to "this cannot be done". */
export function isTransient(error: unknown): boolean {
  if (!(error instanceof EuClientError)) return false;
  if (error.code === "not_connected") return false;
  return error.status === 0 || error.status === 408 || error.status === 429 || error.status >= 500;
}
