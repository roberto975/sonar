import { sql } from "drizzle-orm";

import { dbPublic } from "@/db";
import type { UserRole } from "@/lib/auth/context";

// Pre-auth user lookup through find_user_for_login (M0007, SECURITY
// DEFINER). Shared by the login (src/auth.ts, which owns the timing
// contract) and the "Esqueci minha senha" request
// (src/lib/auth/password-reset.ts, which runs after the response, so the
// lookup's timing never reaches the browser).

/**
 * Shape returned by the `find_user_for_login(text)` SQL function
 * (M0007). On LEFT JOIN miss (email not in users), the function
 * leaves id / role / company_id NULL but COALESCEs password_hash to
 * the constant fake hash and user_is_active to false, so the
 * non-null columns stay non-null.
 */
export type FindUserForLoginRow = {
  id: string | null;
  name: string | null;
  password_hash: string;
  role: UserRole | null;
  company_id: string | null;
  user_is_active: boolean;
  company_is_active: boolean;
};

export async function findUserForLogin(
  email: string,
): Promise<FindUserForLoginRow> {
  const result = await dbPublic.execute(
    sql`SELECT id, name, password_hash, role, company_id, user_is_active, company_is_active FROM find_user_for_login(${email})`,
  );
  // M0007 contract: the function always returns exactly one row. The
  // cast is at the system boundary (raw Postgres function result);
  // the column types match the function signature in the SQL.
  return result.rows[0] as unknown as FindUserForLoginRow;
}
