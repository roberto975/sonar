/**
 * Sonar — scales table.
 *
 * Per-company catalog of Likert answer scales used by 360 cycles. A cycle
 * references exactly one scale (cycles.scale_id, added in the NEXT migration
 * M0026); the response screen renders that scale's 5 labels on every
 * question's Likert control (src/components/ui/Likert.tsx). Three system
 * scales are seeded into every new company by trigger (companies_seed_scales):
 * "Concordância", "Frequência", "Satisfação". Admins may add custom scales
 * via the /admin/escalas screen (deliverable E5).
 *
 * Why per-company AND frozen-at-activation (the cycle keeps its own copy):
 * editing or archiving a scale must NOT retro-change a running or closed
 * cycle's labels — that would silently alter what a historical report means.
 * The freeze lives on the cycle (cycles.scale_name + scale_labels), written
 * by create_cycle_snapshot at activation (M0026) — the same immutability
 * story as questions/sections (docs/ANONYMITY.md snapshot discipline). The
 * LIVE scales table is read only by admin (the wizard selector + this CRUD);
 * members never read it (they see the already-frozen cycles.scale_labels), so
 * there is deliberately NO member RLS policy here — tighter least-privilege
 * than evaluator_role_categories (whose display_name reports DO read live).
 *
 * Exactly 5 labels, ordered 1→5 (index 0 = score 1 … index 4 = score 5;
 * decision 2026-06-08): the Likert control and the response score are 1–5
 * everywhere in the system. The arity + non-empty invariant is enforced at
 * the DB by the function-based CHECK `scales_labels_valid` (added in the
 * M0025 migration — array-element validation needs a helper function, which a
 * plain inline column CHECK cannot express) AND at the app layer by zod (E5).
 *
 * Tenant-scoped via company_id (FK ON DELETE RESTRICT — a company with scales
 * cannot be hard-deleted; suspension goes via companies.is_active, matching
 * evaluator_role_categories / sections / templates).
 *
 * Lifecycle (system vs custom), mirroring evaluator_role_categories:
 *   - is_system = true: the 3 seeded scales. VIEW-ONLY in the UI (decision
 *     2026-06-08 — system scales are not renamable/relabelable; admins create
 *     customs to vary). Locked against soft-delete (CHECK
 *     scales_system_always_active) AND hard-delete (BEFORE DELETE trigger
 *     scales_prevent_system_delete).
 *   - is_system = false: admin customs. Archivable via is_active = false. A
 *     scale referenced by a past cycle stays meaningful even if archived
 *     because the cycle froze its own copy of the labels — archiving never
 *     breaks a report.
 *
 * Soft-delete via is_active (CLAUDE.md §7 precedent for tenant-scoped tables).
 */

import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

import { companies } from "./companies";

export const scales = pgTable(
  "scales",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "restrict" }),
    // Human-readable scale name: shown in the wizard selector, the admin
    // table, and (frozen) on the cycle. System: Concordância / Frequência /
    // Satisfação. UNIQUE per company.
    name: text("name").notNull(),
    // The 5 ordered Likert labels — index 0 → score 1 … index 4 → score 5.
    // Exactly 5, each non-empty: enforced by the function-based CHECK
    // scales_labels_valid (M0025 migration) — see file header for why it is
    // not declared here.
    labels: text("labels").array().notNull(),
    // true for the 3 seeded scales. Locked against soft-delete (CHECK
    // scales_system_always_active) and hard-delete (BEFORE DELETE trigger
    // scales_prevent_system_delete).
    isSystem: boolean("is_system").notNull().default(false),
    // Soft-delete flag (custom scales only — system stays true).
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    // One scale name per company. Across companies, names may collide freely.
    unique("scales_company_id_name_unique").on(table.companyId, table.name),
    check("scales_name_not_empty", sql`length(trim(${table.name})) > 0`),
    // System rows must stay is_active=true. Pairs with the BEFORE DELETE
    // trigger (M0025): this CHECK blocks soft-delete, the trigger blocks
    // hard-delete.
    check(
      "scales_system_always_active",
      sql`NOT (${table.isSystem} = true AND ${table.isActive} = false)`,
    ),
    // NOTE: the "exactly 5 non-empty labels" CHECK (scales_labels_valid) is a
    // function-based constraint added manually in the M0025 migration, NOT
    // here — array-element validation needs a helper function, and the
    // function must exist before the constraint references it (an ordering
    // Drizzle cannot express). Kept out of the schema so drizzle-kit never
    // emits the CHECK before the function is created. Same separation the
    // repo already uses for RLS / triggers / functions (Drizzle-invisible).
    index("scales_company_id_idx").on(table.companyId),
  ],
);

export type Scale = typeof scales.$inferSelect;
export type NewScale = typeof scales.$inferInsert;
