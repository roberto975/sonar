import { and, asc, desc, eq, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import { withTenant } from "@/db";
import { companies, users } from "@/db/schema";
import type { CompanyContext } from "@/lib/auth/context";

/**
 * Funcionários — read helpers + shared types.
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
  status: MemberStatus;
  // Raw flags too: `status` collapses (inactive+pending) and
  // (inactive+onboarded) into "inactive", but the row actions need
  // to tell them apart — a never-onboarded inactive member gets
  // "Reenviar onboarding", an onboarded one gets "Reativar".
  isActive: boolean;
  onboardingCompleted: boolean;
  createdAt: Date;
  createdByEmail: string | null;
}

export interface MemberDetail {
  id: string;
  name: string;
  email: string;
  status: MemberStatus;
  companyId: string;
  createdAt: Date;
  createdByEmail: string | null;
}

/** Shared action result shape. Lives here (not actions.ts) so client
 *  forms can `import type` it without importing the "use server"
 *  module for a type. */
export interface ActionState {
  error?: string;
  fieldErrors?: Record<string, string>;
}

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
  "status",
  "createdAt",
  "createdByEmail",
] as const;
export type MemberSortKey = (typeof MEMBER_SORT_KEYS)[number];
export type SortDir = "asc" | "desc";

/**
 * List ALL members of one company (active + inactive). The Server
 * Component page awaits this and hands the full array to the client
 * List, which filters in memory — instant at 10–100 employees per
 * company; a server round-trip per keystroke would be overkill.
 * Always role='member' (admins/super_admin are not "funcionários").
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

  // A name tiebreaker keeps ordering stable when the primary key has
  // duplicates (e.g. several pending members, same created date).
  const orderBy =
    sort === "email"
      ? [direction(users.email), asc(users.name)]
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
        isActive: users.isActive,
        onboardingCompleted: users.onboardingCompleted,
        createdAt: users.createdAt,
        createdByEmail: creator.email,
      })
      .from(users)
      .leftJoin(creator, eq(users.createdBy, creator.id))
      .where(and(eq(users.role, "member"), eq(users.companyId, companyId)))
      .orderBy(...orderBy),
  );

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    email: r.email,
    status: deriveStatus(r.isActive, r.onboardingCompleted),
    isActive: r.isActive,
    onboardingCompleted: r.onboardingCompleted,
    createdAt: r.createdAt,
    createdByEmail: r.createdByEmail,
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

/**
 * Load one member for the edit page. RLS-scoped: admin sees only
 * their company; super_admin any. Returns null when not found OR
 * outside scope — same generic outcome for "absent" and "other
 * tenant", so nothing leaks across companies. Always role='member'.
 */
export async function findMemberById(
  ctx: CompanyContext,
  id: string,
): Promise<MemberDetail | null> {
  const creator = alias(users, "creator");
  const rows = await withTenant(ctx, (tx) =>
    tx
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        isActive: users.isActive,
        onboardingCompleted: users.onboardingCompleted,
        companyId: users.companyId,
        createdAt: users.createdAt,
        createdByEmail: creator.email,
      })
      .from(users)
      .leftJoin(creator, eq(users.createdBy, creator.id))
      .where(and(eq(users.id, id), eq(users.role, "member")))
      .limit(1),
  );
  const r = rows[0];
  if (!r) return null;
  return {
    id: r.id,
    name: r.name,
    email: r.email,
    status: deriveStatus(r.isActive, r.onboardingCompleted),
    companyId: r.companyId ?? "",
    createdAt: r.createdAt,
    createdByEmail: r.createdByEmail,
  };
}
