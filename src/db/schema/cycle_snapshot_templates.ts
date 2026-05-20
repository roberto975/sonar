/**
 * Sonar — cycle_snapshot_templates (immutable cycle snapshot, leaves).
 *
 * One row per (cycle, template) pair captured at activation. Same
 * immutability + NULLABLE-FK-to-pool pattern as
 * cycle_snapshot_sections and cycle_snapshot_questions.
 *
 * Why snapshot the template (separate from questions/sections):
 * future runtime needs to know "which template was assigned to
 * which evaluatee" (cycle_assignments, Etapa C). The assignment row
 * will reference cycle_snapshot_templates.id, so the template's
 * identity must be frozen alongside its content.
 *
 * `name` and `description` copied from `templates` at activation —
 * if admin renames the live template later ("Liderança v1" →
 * "Liderança seasoned"), the historical cycle still shows the old
 * name on its assignments.
 *
 * RLS pattern identical to cycle_snapshot_sections /
 * cycle_snapshot_questions: company scope derived via cycle_id →
 * cycles.company_id.
 */

import { sql } from "drizzle-orm";
import {
  check,
  index,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

import { cycles } from "./cycles";
import { templates } from "./templates";

export const cycleSnapshotTemplates = pgTable(
  "cycle_snapshot_templates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    cycleId: uuid("cycle_id")
      .notNull()
      .references(() => cycles.id, { onDelete: "cascade" }),
    originalTemplateId: uuid("original_template_id").references(
      () => templates.id,
      { onDelete: "set null" },
    ),
    name: text("name").notNull(),
    description: text("description"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      "cycle_snapshot_templates_name_not_empty",
      sql`length(trim(${table.name})) > 0`,
    ),
    index("cycle_snapshot_templates_cycle_id_idx").on(table.cycleId),
    index("cycle_snapshot_templates_original_template_id_idx").on(
      table.originalTemplateId,
    ),
  ],
);

export type CycleSnapshotTemplate =
  typeof cycleSnapshotTemplates.$inferSelect;
export type NewCycleSnapshotTemplate =
  typeof cycleSnapshotTemplates.$inferInsert;
