/**
 * Sonar — a log-safe summary of an unknown error. PRIVACY-CRITICAL
 * (docs/ANONYMITY.md §3.7; CLAUDE.md §7 Logging).
 *
 * Error messages are not safe to log on data paths. Drizzle builds
 * DrizzleQueryError's message from the failed query AND its parameters, so a
 * failed insert into `responses` during the closing shuffle would print
 * comments and scores. The summary keeps only:
 *   - the error's name (TypeError, Error, ...);
 *   - the first machine code found along the `cause` chain: a Postgres
 *     SQLSTATE (42501 permission denied, 23505 unique violation, 57014
 *     statement timeout) or a Node network code (ECONNRESET). Codes are
 *     enum-like, so they say what failed without carrying row data.
 */

export interface ErrorSummary {
  errorName: string;
  errorCode: string | null;
}

/** Upper-case letters, digits and underscores only: matches SQLSTATE and
 *  Node error codes, and rejects anything that could be free text. */
const ERROR_CODE = /^[0-9A-Z_]{2,40}$/;

/** Drizzle wraps the driver error once; a few levels cover any wrapper
 *  and stop a cyclic `cause` from looping. */
const MAX_CAUSE_DEPTH = 5;

export function summarizeError(error: unknown): ErrorSummary {
  return {
    errorName: error instanceof Error ? error.name : typeof error,
    errorCode: findErrorCode(error),
  };
}

function findErrorCode(error: unknown): string | null {
  let current: unknown = error;
  for (let depth = 0; depth < MAX_CAUSE_DEPTH; depth++) {
    if (!(current instanceof Error)) return null;
    const code: unknown = (current as { code?: unknown }).code;
    if (typeof code === "string" && ERROR_CODE.test(code)) return code;
    current = current.cause;
  }
  return null;
}
