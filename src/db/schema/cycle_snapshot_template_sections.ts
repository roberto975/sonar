/**
 * Sonar — cycle_snapshot_template_sections (immutable junction).
 *
 * Captures "which sections of the snapshot belong to which snapshot
 * template" at the moment of cycle activation. Mirrors
 * `template_sections` (M0014) but pointing at the SNAPSHOT rows, not
 * the pool.
 *
 * Composite PK (snapshot_template_id, snapshot_section_id) — natural
 * key, no surrogate id, same shape as template_sections.
 *
 * Tenant scope derived via snapshot_template_id →
 * cycle_snapshot_templates.cycle_id → cycles.company_id. NOTE: NO
 * direct cycle_id column on the junction — keeps the schema clean
 * (RLS uses the recursive subquery pattern from M0006/M0014). The
 * cost is one extra subquery hop in policy evaluation; the benefit
 * is no denormalization to keep consistent.
 *
 * Both FKs ON DELETE CASCADE — the junction is subordinate to its
 * parent rows; if super_admin's cycle cleanup removes a snapshot
 * template or section, its junctions go with it. The
 * reject_snapshot_mutation trigger applies here too, with the same
 * super_admin bypass.
 *
 * `display_order`: copied from the pool's template_sections at
 * activation. Same generous-spacing semantics — no UNIQUE constraint
 * per (snapshot_template_id, display_order).
 *
 * `weight`: frozen copy of template_sections.weight at activation.
 * Report formula consumes this snapshot value — tuning the pool
 * weight afterwards does NOT rewrite history. DB-level CHECK
 * `weight > 0` mirrors the pool constraint.
 */

import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  pgTable,
  primaryKey,
  uuid,
} from "drizzle-orm/pg-core";

import { cycleSnapshotSections } from "./cycle_snapshot_sections";
import { cycleSnapshotTemplates } from "./cycle_snapshot_templates";

export const cycleSnapshotTemplateSections = pgTable(
  "cycle_snapshot_template_sections",
  {
    snapshotTemplateId: uuid("snapshot_template_id")
      .notNull()
      .references(() => cycleSnapshotTemplates.id, {
        onDelete: "cascade",
      }),
    snapshotSectionId: uuid("snapshot_section_id")
      .notNull()
      .references(() => cycleSnapshotSections.id, {
        onDelete: "cascade",
      }),
    displayOrder: integer("display_order").notNull().default(0),
    weight: integer("weight").notNull().default(10),
  },
  (table) => [
    primaryKey({
      columns: [table.snapshotTemplateId, table.snapshotSectionId],
    }),
    check(
      "cycle_snapshot_template_sections_weight_positive",
      sql`${table.weight} > 0`,
    ),
    index("cycle_snapshot_template_sections_template_id_idx").on(
      table.snapshotTemplateId,
    ),
    index("cycle_snapshot_template_sections_section_id_idx").on(
      table.snapshotSectionId,
    ),
  ],
);

export type CycleSnapshotTemplateSection =
  typeof cycleSnapshotTemplateSections.$inferSelect;
export type NewCycleSnapshotTemplateSection =
  typeof cycleSnapshotTemplateSections.$inferInsert;
