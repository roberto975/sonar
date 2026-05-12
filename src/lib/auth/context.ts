/**
 * Multi-tenant authorization context.
 *
 * Per docs/ANONYMITY.md §3.8, every authenticated route MUST call
 * getCompanyContext() before any DB query. The returned context
 * scopes all subsequent reads and writes to the caller's company;
 * the Postgres session also runs `SET app.current_company_id = '...'`
 * so RLS rejects cross-tenant access as a second line of defense.
 *
 * Per docs/PRODUCT.md §3.8, assertCompanyActive() blocks admin
 * actions while a company is suspended (`is_active = false`).
 * Members keep access to in-flight cycles; super_admin bypasses.
 *
 * Per docs/PRODUCT.md §3.9, assertCanAddUser() enforces the
 * contracted `max_users` limit at the application layer; a Postgres
 * trigger provides the second layer (super_admin bypasses both).
 *
 * All three are stubs until Auth.js (NextAuth v5) is wired and
 * Etapa B introduces the companies and users tables. Throwing keeps
 * accidental early use loud rather than silent.
 */

export type UserRole = "super_admin" | "admin" | "member";

export type CompanyContext = {
  companyId: string;
  userId: string;
  role: UserRole;
};

export async function getCompanyContext(): Promise<CompanyContext> {
  throw new Error(
    "getCompanyContext() not implemented — wire to Auth.js session.",
  );
}

export async function assertCompanyActive(_companyId: string): Promise<void> {
  throw new Error(
    "assertCompanyActive() not implemented — depends on companies table (Etapa B).",
  );
}

export async function assertCanAddUser(_companyId: string): Promise<void> {
  throw new Error(
    "assertCanAddUser() not implemented — depends on users + companies tables (Etapa B).",
  );
}
