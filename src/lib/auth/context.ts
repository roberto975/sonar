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
 * max_users (PRODUCT.md §3.9) is enforced in two layers, neither of
 * which lives here: the DB trigger on `users` (M0001, the hard stop —
 * createMember maps its error to a friendly message) and the
 * pre-flight capacity check inside the Excel import action. An
 * `assertCanAddUser()` stub used to sit in this file as a planned
 * third home for that logic; the 2026-06-11 audit removed it as dead
 * code (never called — the real checks landed elsewhere).
 *
 * Activity (is_active) policy: `getCompanyContext()` deliberately
 * does NOT reject inactive users. That decision lives in middleware
 * (Sprint 0 passo 5) so the policy is in one place, testable
 * without standing up the DB, and able to redirect to /login
 * cleanly. This module resolves identity; it does not enforce
 * access rules beyond shape sanity.
 */

import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { withTenant } from "@/db";
import { companies } from "@/db/schema";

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

/**
 * Block admin access while their company is suspended
 * (`companies.is_active = false`).
 *
 * Per PRODUCT.md §3.8 the policy is asymmetric:
 *   - admin: blocked when the company is suspended.
 *   - member: keeps access to in-flight cycles even on a suspended
 *     company. This function returns early for them.
 *   - super_admin: transversal access; companyId is null on the
 *     context and this function returns early on that signal.
 *
 * Signature note: the function takes the full `CompanyContext`, not
 * a bare `companyId`. Reason: the only meaningful question this
 * function answers is "is the company that THIS REQUEST belongs to
 * currently active?" Passing companyId separately would let a
 * caller hand in a value inconsistent with the caller's own role,
 * which is at best a confusing API and at worst a footgun
 * (an admin caller passing some other company's id would query
 * under their own RLS context, return 0 rows, and trigger the
 * "suspended" redirect — wrong reason). Taking `ctx` makes the
 * inconsistent-input case unrepresentable in the type system.
 *
 * On suspension we `redirect()` to `/login?error=company_suspended`
 * instead of throwing. The reason flag is consumed by the /login
 * page (passo 7) and shown to the user as "Acesso administrativo
 * suspenso. Entre em contato com o suporte do sistema." This
 * mirrors the proxy's redirect-with-reason pattern for
 * `user_inactive` so the UX is consistent across both checks.
 * (`invalid_credentials` stays generic per the M0007 contract —
 * that path has its own indistinguishability requirement.)
 */
export async function assertCompanyActive(
  ctx: CompanyContext,
): Promise<void> {
  if (ctx.role === "super_admin") return;
  if (ctx.role === "member") return;
  // ctx.role === "admin": ctx.companyId is a string here (narrowed
  // by the discriminated union; super_admin would have null).

  const rows = await withTenant(ctx, async (tx) =>
    tx
      .select({ isActive: companies.isActive })
      .from(companies)
      .where(eq(companies.id, ctx.companyId))
      .limit(1),
  );

  if (!rows[0]?.isActive) {
    // `rows[0]` undefined means the JOIN under the admin's own RLS
    // returned nothing — only possible if the company row was hard
    // deleted (not a flow in V1). When the row exists, isActive ===
    // false means the company has been suspended. Both go through
    // the same reason flag; the admin only needs to know "talk to
    // support".
    redirect("/login?error=company_suspended");
  }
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
 * Note on `User`: under JWT session strategy (the Plan B path active
 * in V1), `authorize()` MUST return role/companyId/isActive because
 * the JWT callback consumes them directly — no adapter hydration
 * happens between authorize() and the token. Augmenting `User` here
 * makes that return type-safe without an inline cast. Under the
 * future `database` session strategy the fields are duplicative
 * (the adapter override re-reads them via find_session_user), but
 * harmless — the augmentation costs nothing at runtime.
 */
declare module "next-auth" {
  interface User {
    role: UserRole;
    companyId: string | null;
    isActive: boolean;
    /** Fingerprint of the password hash at login (session-policy.ts). Set
     *  by authorize(); absent on the standby database-session path. */
    credentialStamp?: string;
  }
  interface Session {
    user: {
      id: string;
      email: string;
      // Nullable: a user may have no name (the topbar falls back to
      // email). Threaded from the JWT since M0019.
      name: string | null;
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

/**
 * JWT augmentation — required under `session: { strategy: "jwt" }`
 * (Plan B in V1). The `jwt()` callback in src/auth.ts copies
 * authorize()'s return onto the token; the `session()` callback
 * projects the token back onto `session.user`. Without this
 * augmentation those reads/writes would either need inline casts
 * or accept `any`.
 *
 * The augmentation targets `@auth/core/jwt` (the source module)
 * rather than `next-auth/jwt` (which is a thin re-export); doing
 * it at the source makes both import paths see the augmented
 * shape. `sub` is the standard JWT subject claim (the user id) and
 * lives on the base `JWT` interface there — not re-declared here.
 */
declare module "@auth/core/jwt" {
  interface JWT {
    role: UserRole;
    companyId: string | null;
    isActive: boolean;
    /** Session ceiling and account check (src/lib/auth/session-policy.ts).
     *  Optional: a token issued before 09/12/2026 has none and ends at
     *  its next use. Times are in seconds since the epoch. */
    credentialStamp?: string;
    loginAt?: number;
    checkedAt?: number;
  }
}
