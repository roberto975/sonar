import { createHash } from "node:crypto";

import type { UserRole } from "@/lib/auth/context";
import type { FindUserForLoginRow } from "@/lib/auth/find-user-for-login";

/**
 * Sonar — how long a login lasts and when it is checked again
 * (docs/ANONYMITY.md §3.8.1; decision 09/12/2026).
 *
 * The session is a signed cookie (JWT): the server keeps no session row, so
 * nothing can be deleted to end one. Auth.js also re-signs the cookie with a
 * fresh expiry on every page request, so `maxAge` alone is an idle timeout,
 * not a ceiling: until 09/12/2026 a deactivated user, or one whose password
 * had been changed, stayed in for as long as they kept navigating.
 *
 * Two rules, applied by the `jwt` callback in src/auth.ts:
 *   1. A login lasts SESSION_MAX_AGE_SECONDS counted from the login itself,
 *      whatever the activity ("the whole work day": the office computers are
 *      turned off at night).
 *   2. Every SESSION_REVALIDATE_SECONDS the session is checked against the
 *      database: the account still exists, is active, has the same role and
 *      company, and has the same password as at login. Otherwise it ends.
 *      Deactivating someone, or resetting a password, therefore takes effect
 *      in minutes on every device.
 */

/** 12 hours from the login. */
export const SESSION_MAX_AGE_SECONDS = 12 * 60 * 60;

/** How stale the last database check may get before the next one. */
export const SESSION_REVALIDATE_SECONDS = 5 * 60;

export type SessionVerdict = "keep" | "revalidate" | "expired";

/**
 * PURE. What to do with a session at `nowSeconds`. A token without a login
 * stamp was issued before this rule existed and ends at once: its holder
 * logs in again and gets a stamped one.
 */
export function sessionVerdict(input: {
  loginAt: number | undefined;
  checkedAt: number | undefined;
  nowSeconds: number;
}): SessionVerdict {
  const { loginAt, checkedAt, nowSeconds } = input;
  if (typeof loginAt !== "number") return "expired";
  if (nowSeconds - loginAt >= SESSION_MAX_AGE_SECONDS) return "expired";
  if (
    typeof checkedAt !== "number" ||
    nowSeconds - checkedAt >= SESSION_REVALIDATE_SECONDS
  ) {
    return "revalidate";
  }
  return "keep";
}

/**
 * A short fingerprint of the stored password hash, kept in the session so a
 * later password change (reset by e-mail, /configuracoes, operator) can be
 * told apart from the password of the login. One-way and truncated: it
 * says nothing useful about the hash, let alone the password.
 */
export function credentialStamp(passwordHash: string): string {
  return createHash("sha256").update(passwordHash).digest("hex").slice(0, 16);
}

/**
 * PURE. Whether the account behind a session is still the one that logged
 * in. `row` comes from find_user_for_login (M0007), which answers with null
 * ids and an inactive flag when the e-mail no longer exists.
 */
export function accountStillValid(
  session: {
    userId: string | undefined;
    role: UserRole;
    companyId: string | null;
    credentialStamp: string | undefined;
  },
  row: FindUserForLoginRow,
): boolean {
  return (
    row.id !== null &&
    row.id === session.userId &&
    row.user_is_active &&
    row.role === session.role &&
    row.company_id === session.companyId &&
    credentialStamp(row.password_hash) === session.credentialStamp
  );
}
