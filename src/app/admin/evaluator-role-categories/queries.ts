import "server-only";

import { asc, desc, eq, sql } from "drizzle-orm";

import { withTenant } from "@/db";
import { companies, evaluatorRoleCategories } from "@/db/schema";
import type { CompanyContext } from "@/lib/auth/context";

/**
 * Reads + shared types for the Categorias de Avaliadores CRUD.
 * `server-only`: touches the DB. The exported TYPES are erased at
 * compile time, so the client list/form importing them type-only
 * does not pull this module in (same split as colaboradores/queries).
 *
 * Scoping mirrors colaboradores: admin is auto-scoped to its company
 * by RLS; super_admin picks one company via the EmpresaFilter
 * (persisted in the sonar_admin_company cookie) and sees that
 * company's catalog. So a row never needs a company badge — one
 * company is in view at a time.
 */

export type CategoryStatus = "active" | "inactive";

export interface CategoryRow {
  id: string;
  slug: string;
  displayName: string;
  hierarchyLevel: number;
  isSystem: boolean;
  isActive: boolean;
  status: CategoryStatus;
}

/** Discriminated result for the modal mutations (create/update). The
 *  client reads `ok` to close the modal + flash, `fieldErrors` to
 *  paint inline messages. Toggles use redirect+flash instead. */
export type ActionResult =
  | { ok: true }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

/** Columns the table can be ordered by — the SQL-side whitelist. The
 *  page validates ?sort= against it before it reaches the query. */
export const CATEGORY_SORT_KEYS = [
  "displayName",
  "slug",
  "hierarchyLevel",
  "status",
] as const;
export type CategorySortKey = (typeof CATEGORY_SORT_KEYS)[number];
export type SortDir = "asc" | "desc";

/**
 * List a company's categories. Default order is hierarchy_level ASC
 * (self → peer → leader → manager → customs), the natural cascade
 * order. "status" sorts active-first via a rank (active 0 / inactive
 * 1); a hierarchy_level tiebreaker keeps every ordering stable.
 */
export async function listCategories(
  ctx: CompanyContext,
  companyId: string,
  sort: CategorySortKey = "hierarchyLevel",
  dir: SortDir = "asc",
): Promise<CategoryRow[]> {
  const direction = dir === "desc" ? desc : asc;
  const statusRank = sql`CASE WHEN ${evaluatorRoleCategories.isActive} THEN 0 ELSE 1 END`;

  const orderBy =
    sort === "displayName"
      ? [direction(evaluatorRoleCategories.displayName)]
      : sort === "slug"
        ? [direction(evaluatorRoleCategories.slug)]
        : sort === "status"
          ? [direction(statusRank), asc(evaluatorRoleCategories.hierarchyLevel)]
          : [direction(evaluatorRoleCategories.hierarchyLevel)];

  const rows = await withTenant(ctx, (tx) =>
    tx
      .select({
        id: evaluatorRoleCategories.id,
        slug: evaluatorRoleCategories.slug,
        displayName: evaluatorRoleCategories.displayName,
        hierarchyLevel: evaluatorRoleCategories.hierarchyLevel,
        isSystem: evaluatorRoleCategories.isSystem,
        isActive: evaluatorRoleCategories.isActive,
      })
      .from(evaluatorRoleCategories)
      .where(eq(evaluatorRoleCategories.companyId, companyId))
      .orderBy(...orderBy),
  );

  return rows.map((r) => ({
    ...r,
    status: r.isActive ? "active" : "inactive",
  }));
}

/** Companies for the super_admin EmpresaFilter + create-modal picker.
 *  Empty for admin (their company is implicit from the session). */
export async function listCompanies(
  ctx: CompanyContext,
): Promise<{ id: string; name: string }[]> {
  if (ctx.role !== "super_admin") return [];
  return withTenant(ctx, (tx) =>
    tx
      .select({ id: companies.id, name: companies.name })
      .from(companies)
      .orderBy(asc(companies.name)),
  );
}
