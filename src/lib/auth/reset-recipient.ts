import type { FindUserForLoginRow } from "@/lib/auth/find-user-for-login";

/**
 * Who the "Esqueci minha senha" form may send a link to (PR 17). Pure and
 * apart from password-reset.ts so it is testable without a database.
 * The super_admin is excluded: their password is reset only via SQL.
 */

export interface ResetRecipient {
  userId: string;
  name: string;
}

export function resetRecipient(row: FindUserForLoginRow): ResetRecipient | null {
  if (row.id === null || row.role === null) return null;
  if (row.role === "super_admin") return null;
  if (!row.user_is_active || !row.company_is_active) return null;
  return { userId: row.id, name: row.name ?? "" };
}
