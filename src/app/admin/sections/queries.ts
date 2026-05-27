import "server-only";

import { asc, desc, eq, sql } from "drizzle-orm";

import { withTenant } from "@/db";
import { companies, sections } from "@/db/schema";
import type { CompanyContext } from "@/lib/auth/context";

/**
 * Reads + shared types for the Seções CRUD. `server-only`: touches the
 * DB. Exported TYPES are erased at compile time, so the client
 * list/forms can `import type` them without pulling this in. Scoping
 * mirrors colaboradores/categorias: admin auto-scoped by RLS,
 * super_admin picks one company via the EmpresaFilter (persisted in
 * the sonar_admin_company cookie — see src/lib/auth/admin-company.ts).
 */

export type SectionStatus = "active" | "inactive";

export interface SectionRow {
  id: string;
  name: string;
  description: string | null;
  displayOrder: number;
  isActive: boolean;
  status: SectionStatus;
}

/** Discriminated result for the modal mutations (create/update). */
export type ActionResult =
  | { ok: true }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

/** SQL-side whitelist for ?sort=. The page validates against it. */
export const SECTION_SORT_KEYS = [
  "name",
  "description",
  "displayOrder",
  "status",
] as const;
export type SectionSortKey = (typeof SECTION_SORT_KEYS)[number];
export type SortDir = "asc" | "desc";

/**
 * List a company's sections. Default order is display_order ASC (the
 * admin-defined order; reorder arrows manipulate it). "status" sorts
 * active-first via a rank; a display_order tiebreaker keeps every
 * ordering stable.
 */
export async function listSections(
  ctx: CompanyContext,
  companyId: string,
  sort: SectionSortKey = "displayOrder",
  dir: SortDir = "asc",
): Promise<SectionRow[]> {
  const direction = dir === "desc" ? desc : asc;
  const statusRank = sql`CASE WHEN ${sections.isActive} THEN 0 ELSE 1 END`;

  const orderBy =
    sort === "name"
      ? [direction(sections.name)]
      : sort === "description"
        ? [direction(sections.description), asc(sections.displayOrder)]
        : sort === "status"
          ? [direction(statusRank), asc(sections.displayOrder)]
          : [direction(sections.displayOrder), asc(sections.name)];

  const rows = await withTenant(ctx, (tx) =>
    tx
      .select({
        id: sections.id,
        name: sections.name,
        description: sections.description,
        displayOrder: sections.displayOrder,
        isActive: sections.isActive,
      })
      .from(sections)
      .where(eq(sections.companyId, companyId))
      .orderBy(...orderBy),
  );

  return rows.map((r) => ({
    ...r,
    status: r.isActive ? "active" : "inactive",
  }));
}

/** Next display_order for a new section: max + 10 (generous spacing so
 *  a later insert can land between two without renumbering — the
 *  display_order column has no unique constraint). */
export async function nextDisplayOrder(
  ctx: CompanyContext,
  companyId: string,
): Promise<number> {
  const rows = await withTenant(ctx, (tx) =>
    tx
      .select({
        next: sql<number>`coalesce(max(${sections.displayOrder}), 0) + 10`,
      })
      .from(sections)
      .where(eq(sections.companyId, companyId)),
  );
  return rows[0]?.next ?? 10;
}

/** Companies for the super_admin EmpresaFilter. Empty for admin. */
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
