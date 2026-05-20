/**
 * Sonar — cycle_snapshot_sections (immutable cycle snapshot, leaves).
 *
 * One row per (cycle, section) pair captured at the moment the cycle
 * transitions from draft → active. Created by
 * `create_cycle_snapshot(uuid)` (M0015), invoked by the trigger
 * `trg_cycles_create_snapshot_on_activate`. Once written, the row is
 * STRUCTURALLY immutable: the BEFORE UPDATE/DELETE trigger
 * `trg_cycle_snapshot_sections_reject_mutation` raises an exception
 * for any non-super_admin caller (M0015 SQL header documents the
 * super_admin bypass, which exists solely so ON DELETE CASCADE works
 * when super_admin hard-deletes a cycle for cleanup).
 *
 * Why snapshots exist (ANONYMITY.md §3.12): the report rendered from
 * a closed cycle must reflect the EXACT questions/sections/templates
 * that respondents answered, not the live pool that may have drifted
 * since. Admin renaming "Comunicação" to "Comunicação efetiva" after
 * a cycle closes must NOT silently rewrite the question text on the
 * historical report. The snapshot freezes the pool at activation.
 *
 * `original_section_id` is a NULLABLE FK with ON DELETE SET NULL.
 * Rationale: admin may hard-delete a pool section months after a
 * cycle closed (e.g., cleanup of an obsolete category). The snapshot
 * row survives — it still has `name`/`description`/`display_order`
 * copied at activation. The original_section_id becomes NULL,
 * documenting that the lineage is broken but not invalidating the
 * historical record.
 *
 * `cycle_id` is the tenant-scope anchor (RLS resolves via
 * cycles.company_id). It is also redundant with
 * `cycle_snapshot_questions.snapshot_section_id → cycle_id` but the
 * denormalization is intentional: queries that filter "all snapshot
 * sections for cycle X" hit a direct index on cycle_id without a
 * join through cycle_snapshot_sections.id. Drift between the two is
 * impossible because the only INSERT path is create_cycle_snapshot.
 *
 * RLS triplet (super_admin/admin/member) with FORCE. Member SELECT
 * additionally requires the parent cycle's status IN ('active',
 * 'closed') — pre-activation snapshots don't exist anyway (snapshot
 * is created at the moment of activation), but the policy keeps
 * symmetry with cycles_member_read_company_scope.
 *
 * On display_order: copied verbatim from `sections.display_order`
 * (added in M0014). Same generous-spacing semantics — no UNIQUE
 * constraint per (cycle_id, display_order).
 */

import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

import { cycles } from "./cycles";
import { sections } from "./sections";

export const cycleSnapshotSections = pgTable(
  "cycle_snapshot_sections",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    cycleId: uuid("cycle_id")
      .notNull()
      .references(() => cycles.id, { onDelete: "cascade" }),
    // NULLABLE — admin may hard-delete the pool row after the
    // snapshot; the FK gets nulled (ON DELETE SET NULL) but the
    // snapshot survives with name/description/display_order copied.
    originalSectionId: uuid("original_section_id").references(
      () => sections.id,
      { onDelete: "set null" },
    ),
    name: text("name").notNull(),
    description: text("description"),
    displayOrder: integer("display_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      "cycle_snapshot_sections_name_not_empty",
      sql`length(trim(${table.name})) > 0`,
    ),
    index("cycle_snapshot_sections_cycle_id_idx").on(table.cycleId),
    index("cycle_snapshot_sections_original_section_id_idx").on(
      table.originalSectionId,
    ),
  ],
);

export type CycleSnapshotSection = typeof cycleSnapshotSections.$inferSelect;
export type NewCycleSnapshotSection =
  typeof cycleSnapshotSections.$inferInsert;
