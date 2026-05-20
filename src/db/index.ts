/**
 * Sonar — database client.
 *
 * Implements the two-tier database access described in
 * docs/ANONYMITY.md §3.8 and §3.8.1:
 *
 *   1. `withTenant(ctx, fn)` — MUST be used by every authenticated
 *      route. Opens a Postgres transaction, sanitizes and SETs LOCAL
 *      the session variables (`app.current_user_role`, optionally
 *      `app.current_company_id`) that the RLS policies read, and
 *      invokes `fn` with a transactional Drizzle client. RLS scopes
 *      every query inside the callback.
 *
 *   2. `dbPublic` — Drizzle client with NO tenant context. Allowed
 *      callers: pre-auth routes (`/login`, `/onboarding`), tenant-less
 *      audit endpoints (`/audit/schema-hash`), connection health checks.
 *      Queries to tables with RLS enabled return ZERO rows (the
 *      policies fail closed when the session variables are unset).
 *
 * Driver: WebSocket Pool via @neondatabase/serverless. The `ws`
 * package is required when running on Node.js without a global
 * WebSocket — the conditional polyfill below covers Vercel's Node 20
 * runtime while staying out of the way on Node 22+ and Edge.
 *
 * SET LOCAL discipline (never plain SET): the Pool reuses connections,
 * so SET would leak between requests of different tenants. SET LOCAL
 * scopes to the current transaction. See ANONYMITY.md §3.8.1.
 */

import { neonConfig, Pool } from "@neondatabase/serverless";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/neon-serverless";
import type { NeonDatabase } from "drizzle-orm/neon-serverless";
import ws from "ws";

import type { CompanyContext, UserRole } from "@/lib/auth/context";
import * as schema from "./schema";

// Polyfill WebSocket on Node.js runtimes without a global one (Vercel
// Node 20 is the relevant one). Node 22+, Edge, and modern browsers
// have native WebSocket and skip this branch.
if (typeof WebSocket === "undefined") {
  neonConfig.webSocketConstructor = ws;
}

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL is not set in the environment.");
}

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

/**
 * Drizzle client without tenant context. Use ONLY for pre-auth routes,
 * tenant-less audit endpoints, and health checks. Authenticated routes
 * MUST go through `withTenant` instead.
 *
 * Routes allowed to import `dbPublic`:
 *   - app/login/**
 *   - app/onboarding/**
 *   - app/audit/schema-hash/**
 *
 * This list is short on purpose and reviewed in every PR that adds an
 * import of `dbPublic`.
 */
export const dbPublic: NeonDatabase<typeof schema> = drizzle({
  client: pool,
  schema,
});

/**
 * Drizzle transaction client type — equivalent to `dbPublic` but scoped
 * to a single Postgres transaction. Passed to the callback of
 * `withTenant`.
 */
export type Tx = NeonDatabase<typeof schema>;

const UUID_V4_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const VALID_ROLES = new Set<UserRole>(["super_admin", "admin", "member"]);

/**
 * Runs `fn` inside a Postgres transaction with RLS session variables
 * primed for the current tenant. Use this for EVERY authenticated route
 * that touches a tenant-scoped table.
 *
 * Behavior:
 *   - `super_admin`: sets ONLY `app.current_user_role = 'super_admin'`.
 *     The absence of `app.current_company_id` is the bypass signal in
 *     every RLS policy (see ANONYMITY.md §3.8.1).
 *   - `admin` / `member`: sets BOTH `app.current_user_role` and
 *     `app.current_company_id` to the caller's company UUID.
 *
 * Session variables are written via `set_config(name, value, true)` —
 * functionally equivalent to `SET LOCAL` but accepts parameter binding,
 * so `role` and `companyId` flow through the prepared-statement
 * protocol and SQL injection at this point is structurally impossible.
 * The role enum and UUID v4 checks remain as sanity guards against
 * application bugs (corrupted ctx out of session decode), not as the
 * injection barrier. See docs/ANONYMITY.md §3.8.1.
 *
 * Example — typical authenticated route handler:
 *
 *     // app/api/employees/route.ts (Sprint 1)
 *     import { NextResponse } from "next/server";
 *     import { getCompanyContext } from "@/lib/auth/context";
 *     import { withTenant } from "@/db";
 *     import { users } from "@/db/schema";
 *
 *     export async function GET() {
 *       const ctx = await getCompanyContext();
 *       const rows = await withTenant(ctx, async (tx) => {
 *         // tx: Tx — full Drizzle client; RLS scopes the result
 *         // to ctx.companyId (or all rows when ctx.role === 'super_admin').
 *         return tx.select().from(users);
 *       });
 *       return NextResponse.json(rows);
 *     }
 */
export async function withTenant<T>(
  ctx: CompanyContext,
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  // Sanity checks — ctx flows from session decode, outside the type
  // system's reach. These are fail-fast guards against application
  // bugs, NOT the SQL injection barrier (that's done by set_config's
  // parameter binding below).
  if (!VALID_ROLES.has(ctx.role)) {
    throw new Error(`withTenant: invalid role '${ctx.role}'`);
  }
  if (ctx.role !== "super_admin" && !UUID_V4_RE.test(ctx.companyId)) {
    throw new Error("withTenant: companyId is not a valid UUID v4");
  }

  // ctx.userId comes from the session — already validated as a UUID
  // string upstream by getCompanyContext. Re-check here so the SQL
  // injection barrier stays tight even if a future caller bypasses
  // getCompanyContext.
  if (!UUID_V4_RE.test(ctx.userId)) {
    throw new Error("withTenant: userId is not a valid UUID v4");
  }

  return dbPublic.transaction(async (tx) => {
    // set_config(name, value, is_local=true) is functionally identical
    // to SET LOCAL but accepts parameter binding — the values flow
    // through the prepared-statement protocol, never the SQL text.
    await tx.execute(
      sql`SELECT set_config('app.current_user_role', ${ctx.role}, true)`,
    );
    if (ctx.role !== "super_admin") {
      await tx.execute(
        sql`SELECT set_config('app.current_company_id', ${ctx.companyId}, true)`,
      );
    }
    // app.current_user_id is set for ALL roles (super_admin too).
    // Required by cycle_assignments_member_own policy (M0016) for
    // per-evaluator scoping, and useful for future audit/log paths.
    // Super_admin doesn't gate any current policy on user_id, but
    // setting it costs nothing and avoids "is it set here?" surprises
    // when policies evolve.
    await tx.execute(
      sql`SELECT set_config('app.current_user_id', ${ctx.userId}, true)`,
    );
    return fn(tx);
  });
}
