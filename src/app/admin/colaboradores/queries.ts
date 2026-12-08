import { and, asc, desc, eq, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import { withTenant } from "@/db";
import { companies, users } from "@/db/schema";
import type { CompanyContext } from "@/lib/auth/context";

/**
 * Colaboradores — read helpers + shared types.
 *
 * Deliberately SEPARATE from actions.ts. actions.ts is a pure
 * "use server" module (every export is a server action) so client
 * forms can import the mutations without dragging server-only deps
 * into the client bundle. This module is server-only too (it imports
 * drizzle/@db) but is consumed two ways:
 *   - Server Components import the helpers as values (page, novo,
 *     [id]).
 *   - Client Components import ONLY the types from here, via
 *     `import type` — type-only imports are erased by the compiler,
 *     so this module is never bundled client-side.
 * Mixing the plain read helpers and the server actions in one file
 * is what broke the Gate 3B build; this split is the fix.
 *
 * RLS recap (src/db/index.ts): withTenant(ctx, …) auto-scopes for
 * admin (own company); for super_admin it admits ALL rows, so the
 * explicit company_id predicate is what actually scopes them.
 */

export type MemberStatus = "active" | "pending" | "inactive";

export interface MemberRow {
  id: string;
  name: string;
  email: string;
  // 'admin' | 'member' only — super_admin has company_id IS NULL and
  // never matches the company scope, so it can't appear here.
  role: "admin" | "member";
  status: MemberStatus;
  // Raw flags too: `status` collapses (inactive+pending) and
  // (inactive+onboarded) into "inactive", but the row actions need
  // to tell them apart — a never-onboarded inactive member gets
  // "Reenviar onboarding", an onboarded one gets "Reativar".
  isActive: boolean;
  onboardingCompleted: boolean;
  createdAt: Date;
  createdByEmail: string | null;
  /** M0040: optional job title and direct leader. */
  jobTitle: string | null;
  directLeaderId: string | null;
}

/** Shared action result shape. Lives here (not actions.ts) so client
 *  forms can `import type` it without importing the "use server"
 *  module for a type. */
export interface ActionState {
  error?: string;
  fieldErrors?: Record<string, string>;
}

/** Discriminated result for the modal mutations (create/edit). The
 *  client reads `ok` to close the modal + flash on success, or paints
 *  inline errors on failure. Same shape as the categorias CRUD — the
 *  create/edit forms now live in the shared Modal, so they can't rely
 *  on a server redirect to close themselves. */
export type MemberActionResult =
  | { ok: true }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

function deriveStatus(isActive: boolean, onboarded: boolean): MemberStatus {
  if (!isActive) return "inactive";
  return onboarded ? "active" : "pending";
}

/** Columns the members table can be ordered by. This is the SQL-side
 *  whitelist: the page validates the `?sort=` param against it before
 *  it ever reaches the query, so an attacker can't steer ORDER BY. */
export const MEMBER_SORT_KEYS = [
  "name",
  "email",
  "role",
  "status",
  "createdAt",
  "createdByEmail",
] as const;
export type MemberSortKey = (typeof MEMBER_SORT_KEYS)[number];
export type SortDir = "asc" | "desc";

/**
 * List a company's users — admins AND members (active + inactive).
 * super_admin has company_id IS NULL, so the company scope excludes it.
 * Admins render with a "Tipo" badge and are read-only unless the actor
 * is super_admin (the mutation actions enforce that). The Server
 * Component page hands the full array to the client List, which filters
 * in memory — instant at 10–100 users per company.
 */
export async function listMembers(
  ctx: CompanyContext,
  companyId: string,
  sort: MemberSortKey = "name",
  dir: SortDir = "asc",
): Promise<MemberRow[]> {
  const creator = alias(users, "creator");
  const direction = dir === "desc" ? desc : asc;

  // "status" is derived (is_active + onboarding_completed), so it has
  // no column to sort on — order by a semantic rank instead:
  // active (0) → pending (1) → inactive (2). This is also what
  // deriveStatus() encodes, kept in sync here.
  const statusRank = sql`CASE
    WHEN NOT ${users.isActive} THEN 2
    WHEN ${users.onboardingCompleted} THEN 0
    ELSE 1 END`;

  // "role" sorts admin-first (0) then member (1); a name tiebreaker
  // keeps every ordering stable when the primary key has duplicates.
  const roleRank = sql`CASE WHEN ${users.role} = 'admin' THEN 0 ELSE 1 END`;

  const orderBy =
    sort === "email"
      ? [direction(users.email), asc(users.name)]
      : sort === "role"
        ? [direction(roleRank), asc(users.name)]
        : sort === "status"
          ? [direction(statusRank), asc(users.name)]
          : sort === "createdAt"
            ? [direction(users.createdAt), asc(users.name)]
            : sort === "createdByEmail"
              ? [direction(creator.email), asc(users.name)]
              : [direction(users.name)];

  const rows = await withTenant(ctx, (tx) =>
    tx
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        role: users.role,
        isActive: users.isActive,
        onboardingCompleted: users.onboardingCompleted,
        createdAt: users.createdAt,
        createdByEmail: creator.email,
        jobTitle: users.jobTitle,
        directLeaderId: users.directLeaderId,
      })
      .from(users)
      .leftJoin(creator, eq(users.createdBy, creator.id))
      // No role filter: admins + members both belong to the company.
      // super_admin (company_id NULL) is excluded by the company scope.
      .where(eq(users.companyId, companyId))
      .orderBy(...orderBy),
  );

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    email: r.email,
    role: r.role === "admin" ? ("admin" as const) : ("member" as const),
    status: deriveStatus(r.isActive, r.onboardingCompleted),
    isActive: r.isActive,
    onboardingCompleted: r.onboardingCompleted,
    createdAt: r.createdAt,
    createdByEmail: r.createdByEmail,
    jobTitle: r.jobTitle,
    directLeaderId: r.directLeaderId,
  }));
}

/**
 * Companies for the super_admin empresa filter. [] for non-super
 * (filter not rendered for them). RLS admits all companies under the
 * super_admin role policy — no SECURITY DEFINER needed (the §7 "4th
 * door" discussion concluded: not required).
 */
export async function listCompanies(
  ctx: CompanyContext,
): Promise<{ id: string; name: string }[]> {
  if (ctx.role !== "super_admin") return [];
  return withTenant(ctx, (tx) =>
    tx
      .select({ id: companies.id, name: companies.name })
      .from(companies)
      .orderBy(companies.name),
  );
}

/**
 * The company's display name, for the onboarding email subject/body.
 * RLS-scoped: admin only resolves their own company; super_admin any
 * (the admin path passes ctx.companyId, which RLS already bounds).
 * Returns null if not found / out of scope — the caller treats a
 * null as "email pipeline can't proceed" and logs it (non-fatal;
 * the member stays pending and can be re-invited).
 */
export async function getCompanyName(
  ctx: CompanyContext,
  companyId: string,
): Promise<string | null> {
  const rows = await withTenant(ctx, (tx) =>
    tx
      .select({ name: companies.name })
      .from(companies)
      .where(eq(companies.id, companyId))
      .limit(1),
  );
  return rows[0]?.name ?? null;
}

/** A single problematic row in a bulk import (1-based sheet row). */
export interface ImportRowError {
  row: number;
  message: string;
}

/**
 * Result of importMembersFromExcel. On success: how many rows were
 * inserted and the onboarding-email tally. On failure: a top-level
 * message plus optional per-row errors. The import is all-or-nothing,
 * so on failure nothing was written. Lives here (not actions.ts) so
 * the client modal can `import type` it without pulling the
 * "use server" module.
 */
export type ImportMembersResult =
  | {
      ok: true;
      /** New people registered. */
      imported: number;
      /** People already in the company whose data the sheet updated. */
      updated: number;
      emailsSent: number;
      emailsFailed: number;
    }
  | { ok: false; error: string; rowErrors?: ImportRowError[] };

/**
 * Capacity snapshot for the bulk-import pre-check: the company's
 * contracted max_users and its current active-user count. The DB
 * trigger enforce_max_users (M0001) is the real gate (per-INSERT);
 * this is the friendly upfront check so the import can tell the admin
 * "30 excede o limite: restam 12 vagas" before touching the table.
 * super_admin reads any company (RLS admits all, the predicate
 * scopes); admin is RLS-bound to its own company anyway.
 */
export async function getCompanyCapacity(
  ctx: CompanyContext,
  companyId: string,
): Promise<{ maxUsers: number; activeCount: number }> {
  const companyRow = await withTenant(ctx, (tx) =>
    tx
      .select({ maxUsers: companies.maxUsers })
      .from(companies)
      .where(eq(companies.id, companyId))
      .limit(1),
  );
  const counted = await withTenant(ctx, (tx) =>
    tx
      .select({ n: sql<number>`count(*)::int` })
      .from(users)
      .where(and(eq(users.companyId, companyId), eq(users.isActive, true))),
  );
  return {
    maxUsers: companyRow[0]?.maxUsers ?? 0,
    activeCount: counted[0]?.n ?? 0,
  };
}

