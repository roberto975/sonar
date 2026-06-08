import "server-only";

import { asc, desc, eq, sql } from "drizzle-orm";

import { withTenant } from "@/db";
import { companies, scales } from "@/db/schema";
import type { CompanyContext } from "@/lib/auth/context";

/**
 * Reads + shared types for the Escalas CRUD. `server-only`: touches the
 * DB. Exported TYPES are erased at compile time, so the client list/form
 * can `import type` from here without pulling the module into the bundle
 * (same split as categorias/colaboradores).
 *
 * Scoping mirrors categorias: admin is auto-scoped by RLS; super_admin
 * picks one company via the EmpresaFilter (sonar_admin_company cookie)
 * and sees that company's catalog — so a row never needs a company badge.
 */

export type ScaleStatus = "active" | "inactive";

export interface ScaleRow {
  id: string;
  name: string;
  labels: string[];
  isSystem: boolean;
  isActive: boolean;
  status: ScaleStatus;
}

/** Discriminated result for the modal mutations (create/update): `ok`
 *  closes the modal + flashes, `fieldErrors` paints inline messages.
 *  The toggle uses redirect+flash instead. */
export type ActionResult =
  | { ok: true }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

/** Columns the table can be ordered by — the SQL-side whitelist; the
 *  page validates ?sort= against it. (No hierarchy here, unlike
 *  categorias — scales have no ordering axis.) */
export const SCALE_SORT_KEYS = ["name", "status"] as const;
export type ScaleSortKey = (typeof SCALE_SORT_KEYS)[number];
export type SortDir = "asc" | "desc";

/**
 * List a company's scales. Default order is name ASC. "status" sorts
 * active-first via a rank (active 0 / inactive 1), with system-first then
 * name as tiebreakers so the ordering is always stable.
 */
export async function listScales(
  ctx: CompanyContext,
  companyId: string,
  sort: ScaleSortKey = "name",
  dir: SortDir = "asc",
): Promise<ScaleRow[]> {
  const direction = dir === "desc" ? desc : asc;
  const statusRank = sql`CASE WHEN ${scales.isActive} THEN 0 ELSE 1 END`;

  const orderBy =
    sort === "status"
      ? [direction(statusRank), desc(scales.isSystem), asc(scales.name)]
      : [direction(scales.name)];

  const rows = await withTenant(ctx, (tx) =>
    tx
      .select({
        id: scales.id,
        name: scales.name,
        labels: scales.labels,
        isSystem: scales.isSystem,
        isActive: scales.isActive,
      })
      .from(scales)
      .where(eq(scales.companyId, companyId))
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
