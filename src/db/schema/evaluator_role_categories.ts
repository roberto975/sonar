/**
 * Sonar — evaluator_role_categories table.
 *
 * Per-company catalog of "kinds of respondent" used in 360 cycles:
 * `self`, `subordinate`, `peer`, `leader`, `manager` are system defaults
 * seeded into every new company by trigger
 * (`companies_seed_evaluator_role_categories`, M0013; `subordinate` added
 * in M0024). Admins may add custom categories — e.g. a "skip-level peer"
 * between leader and manager — via /admin/evaluator-role-categories
 * (PRODUCT.md §2.3 "Categorias de avaliadores").
 *
 * `hierarchy_level` orders the categories along the grouping axis used
 * by the closing shuffle worker (docs/ANONYMITY.md §3.5, contiguous
 * partition). System defaults are spaced by gaps of 10 (self=0,
 * subordinate=10, peer=20, leader=30, manager=40 — re-leveled in M0024)
 * so admins can insert customs in between (e.g. 25 between peer and
 * leader) without renumbering. The level is per-company —
 * different companies may end up with overlapping numeric ranges; the
 * worker never compares across tenants.
 *
 * Tenant-scoped via `company_id` (FK ON DELETE RESTRICT — companies
 * with categories cannot be hard-deleted; suspension via
 * companies.is_active is the right path, matching sections/templates).
 *
 * Lifecycle (system vs custom):
 *   - is_system = true: seeded by trigger on company creation. UI
 *     allows renaming `display_name` but `slug` and `hierarchy_level`
 *     are locked. The row cannot be archived nor deleted — defense in
 *     depth, enforced by BOTH the CHECK constraint
 *     `evaluator_role_categories_system_always_active`
 *     (blocks UPDATE is_active=false) AND the BEFORE DELETE trigger
 *     `evaluator_role_categories_prevent_system_delete` (blocks any
 *     DELETE). Removing the protection on system categories would let
 *     a single admin click silently break the cascade algorithm for
 *     historical and active cycles.
 *   - is_system = false: customs created by admin. May be archived
 *     via is_active = false; historical cycles continue to reference
 *     the row via responses.evaluator_role (the slug — Etapa C,
 *     migration M0017).
 *
 * Soft-delete via `is_active` (CLAUDE.md §7 precedent — `is_active`
 * is the established pattern for tenant-scoped tables referenced by
 * historical data). A category referenced by past responses MUST NOT
 * be hard-deleted: the slug lives in responses.evaluator_role and the
 * report UI looks up display_name from this row at render time. The
 * BEFORE DELETE trigger above is the structural enforcement.
 *
 * Policies follow the standard triplet (super_admin all / admin
 * company-scoped / member SELECT company-scoped). Members need
 * SELECT to render the report UI — looking up `display_name` for
 * categories that appear in their own cycle's report.
 */

import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

import { companies } from "./companies";

export const evaluatorRoleCategories = pgTable(
  "evaluator_role_categories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "restrict" }),
    // Stable machine-readable identifier — what gets persisted in
    // responses.evaluator_role (Etapa C). System defaults: 'self',
    // 'subordinate', 'peer', 'leader', 'manager'. Customs: free-form
    // lowercase slug.
    slug: text("slug").notNull(),
    // Human-readable label rendered in reports and admin UI. May be
    // edited freely even for system rows (a company that prefers
    // "Colegas" over "Pares" can rename without touching the slug).
    displayName: text("display_name").notNull(),
    // Integer ordering for the grouping axis (lower = closer to the
    // work, higher = farther). See ANONYMITY.md §3.5 for the algorithm.
    hierarchyLevel: integer("hierarchy_level").notNull(),
    // true for the 5 defaults seeded by trigger. Locked against
    // hard-delete (BEFORE DELETE trigger) and soft-delete (CHECK).
    isSystem: boolean("is_system").notNull().default(false),
    // Soft-delete flag (custom categories only — system stays true).
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    // One slug per company. Across companies, slugs may collide
    // freely — each tenant manages its own catalog.
    unique("evaluator_role_categories_company_id_slug_unique").on(
      table.companyId,
      table.slug,
    ),
    check(
      "evaluator_role_categories_hierarchy_level_non_negative",
      sql`${table.hierarchyLevel} >= 0`,
    ),
    // System rows must stay is_active=true. Pairs with the BEFORE
    // DELETE trigger (migration 0013) for full protection: this
    // CHECK blocks soft-delete, the trigger blocks hard-delete.
    check(
      "evaluator_role_categories_system_always_active",
      sql`NOT (${table.isSystem} = true AND ${table.isActive} = false)`,
    ),
    // Hot path: lookups by company.
    index("evaluator_role_categories_company_id_idx").on(table.companyId),
    // Hot path: cascade algorithm iterates per-company ordered by
    // hierarchy_level (find weak categories, find neighbors).
    index("evaluator_role_categories_company_hierarchy_idx").on(
      table.companyId,
      table.hierarchyLevel,
    ),
  ],
);

export type EvaluatorRoleCategory =
  typeof evaluatorRoleCategories.$inferSelect;
export type NewEvaluatorRoleCategory =
  typeof evaluatorRoleCategories.$inferInsert;
