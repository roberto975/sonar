/**
 * Multi-tenant authorization context.
 *
 * Per docs/ANONYMITY.md §3.8 and §3.8.1, every authenticated route MUST:
 *
 *   1. Call `getCompanyContext()` to read the authenticated session
 *      and obtain a `CompanyContext`.
 *   2. Pass that context to `withTenant(ctx, fn)` (from `@/db`), which
 *      opens a Postgres transaction and `SET LOCAL`s the session
 *      variables that the RLS policies match against. Queries outside
 *      `withTenant` cannot reach tenant-scoped tables — policies fail
 *      closed.
 *
 * The `CompanyContext` is a discriminated union: `super_admin` has
 * `companyId = null` (transversal access, via the absence-based bypass
 * documented in ANONYMITY.md §3.8.1), `admin` / `member` have
 * `companyId` set to their company's UUID. TypeScript narrowing on
 * `role` makes accessing `companyId` safe.
 *
 * Per docs/PRODUCT.md §3.8, `assertCompanyActive()` blocks admin
 * actions while a company is suspended (`is_active = false`). Members
 * keep access to in-flight cycles; `super_admin` bypasses.
 *
 * Per docs/PRODUCT.md §3.9, `assertCanAddUser()` enforces the
 * contracted `max_users` limit at the application layer. A Postgres
 * `BEFORE INSERT` trigger on `users` provides the second layer
 * (`super_admin` bypasses both).
 *
 * All three are stubs until Auth.js (NextAuth v5) is wired and
 * Etapa B introduces the companies and users tables. Throwing keeps
 * accidental early use loud rather than silent.
 */

export type UserRole = "super_admin" | "admin" | "member";

export type CompanyContext =
  | { role: "super_admin"; userId: string; companyId: null }
  | { role: "admin" | "member"; userId: string; companyId: string };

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
