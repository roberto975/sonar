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
 * `getCompanyContext()` reads the Auth.js v5 session via `auth()`
 * (exported from `src/auth.ts`). The session is hydrated by the
 * adapter override that calls `find_session_user` (M0009), so
 * `session.user` carries `role`, `companyId`, and `isActive` —
 * fields not on the default Auth.js User shape. The module
 * augmentation at the bottom of this file tells the type system
 * about both `Session.user` and the underlying `AdapterUser`,
 * project-wide; without it, callers (and the adapter itself) would
 * need ad-hoc casts.
 *
 * The `CompanyContext` is a discriminated union: `super_admin` has
 * `companyId = null` (transversal access, via the absence-based
 * bypass documented in ANONYMITY.md §3.8.1); `admin` / `member`
 * have `companyId` set to their company's UUID. TypeScript
 * narrowing on `role` makes accessing `companyId` safe.
 *
 * Per docs/PRODUCT.md §3.8, `assertCompanyActive()` blocks admin
 * actions while a company is suspended (`is_active = false`).
 * Members keep access to in-flight cycles; `super_admin` bypasses.
 *
 * Per docs/PRODUCT.md §3.9, `assertCanAddUser()` enforces the
 * contracted `max_users` limit at the application layer. A Postgres
 * `BEFORE INSERT` trigger on `users` provides the second layer
 * (`super_admin` bypasses both).
 *
 * `getCompanyContext()` is wired below. The two `assert*` helpers
 * remain stubs until the CRUD/admin layer lands (Sprint 1 / 2);
 * throwing keeps accidental early use loud rather than silent.
 *
 * Activity (is_active) policy: `getCompanyContext()` deliberately
 * does NOT reject inactive users. That decision lives in middleware
 * (Sprint 0 passo 5) so the policy is in one place, testable
 * without standing up the DB, and able to redirect to /login
 * cleanly. This module resolves identity; it does not enforce
 * access rules beyond shape sanity.
 */

import { auth } from "@/auth";

export type UserRole = "super_admin" | "admin" | "member";

export type CompanyContext =
  | { role: "super_admin"; userId: string; companyId: null }
  | { role: "admin" | "member"; userId: string; companyId: string };

/**
 * Resolve the authenticated session into a `CompanyContext`.
 *
 * Throws when there is no session, or when `session.user` does not
 * match the shape the adapter is contracted to produce. Both
 * indicate bugs — caller forgot to gate the route, or the adapter
 * contract drifted from this helper. RLS in `withTenant` fails
 * closed (queries return zero rows without session vars set), but
 * throwing here surfaces the issue at the call site instead of
 * masquerading as an empty result.
 */
export async function getCompanyContext(): Promise<CompanyContext> {
  const session = await auth();
  if (!session?.user) {
    throw new Error(
      "getCompanyContext: called without an authenticated session",
    );
  }
  const user = session.user;
  if (typeof user.id !== "string") {
    throw new Error("getCompanyContext: session.user.id is not a string");
  }
  if (
    user.role !== "super_admin" &&
    user.role !== "admin" &&
    user.role !== "member"
  ) {
    throw new Error(
      `getCompanyContext: unexpected session.user.role '${String(user.role)}'`,
    );
  }
  if (user.role === "super_admin") {
    if (user.companyId !== null) {
      throw new Error(
        "getCompanyContext: super_admin must have companyId === null",
      );
    }
    return { role: "super_admin", userId: user.id, companyId: null };
  }
  if (typeof user.companyId !== "string") {
    throw new Error(
      `getCompanyContext: ${user.role} requires string companyId, got ${String(user.companyId)}`,
    );
  }
  return { role: user.role, userId: user.id, companyId: user.companyId };
}

export async function assertCompanyActive(
  _companyId: string,
): Promise<void> {
  throw new Error(
    "assertCompanyActive() not implemented — depends on companies table (Etapa B).",
  );
}

export async function assertCanAddUser(_companyId: string): Promise<void> {
  throw new Error(
    "assertCanAddUser() not implemented — depends on users + companies tables (Etapa B).",
  );
}

/**
 * Module augmentation for Auth.js v5.
 *
 * `find_session_user` (M0009) returns `role`, `companyId`, and
 * `isActive` alongside the standard user fields. The adapter
 * override in `src/auth.ts` puts those onto the `AdapterUser` it
 * returns, and Auth.js carries them into `Session.user`. The two
 * augmentations below teach TypeScript about both places so that
 * callers (`getCompanyContext()` above, middleware in passo 5,
 * any server component reading the session) get full typing
 * without inline casts. The required `role: UserRole` etc. fields
 * are populated by the adapter on every authenticated request —
 * if any of them are ever missing at runtime, that is a contract
 * violation and `getCompanyContext()` surfaces it as a thrown error.
 *
 * Side note on `User` (the type returned from `authorize()`): we
 * intentionally do NOT augment that interface. `authorize()`
 * returns the minimum `{ id, email }` needed to identify the row;
 * the adapter hydrates the rest. Forcing role/companyId/isActive
 * onto `User` would require returning them from `authorize()` for
 * no benefit (the adapter just overwrites them on the next read).
 */
declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      email: string;
      name: string;
      emailVerified: Date | null;
      role: UserRole;
      companyId: string | null;
      isActive: boolean;
    };
  }
}

declare module "next-auth/adapters" {
  interface AdapterUser {
    role: UserRole;
    companyId: string | null;
    isActive: boolean;
  }
}
