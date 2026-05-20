/**
 * Sonar — cycle_snapshot_template_questions (immutable junction).
 *
 * Captures "which snapshot questions belong to which snapshot
 * template" at activation, ordered by `position`. Mirrors
 * `template_questions` (M0006) — including the column name
 * `position` rather than the newer `display_order` used elsewhere in
 * M0014/M0015. This is the documented inconsistency: `position` is
 * the original M0006 name on the pool junction; we keep it on the
 * snapshot junction for direct mapping (one less surprise when the
 * report code joins pool ↔ snapshot for debugging).
 *
 * Composite PK (snapshot_template_id, snapshot_question_id) —
 * structurally rejects "same question linked twice in the same
 * template snapshot".
 *
 * Tenant scope derived via snapshot_template_id →
 * cycle_snapshot_templates.cycle_id → cycles.company_id (recursive
 * RLS subquery, same as the sister junction).
 *
 * Both FKs ON DELETE CASCADE (subordinate to parents).
 * reject_snapshot_mutation trigger applies; super_admin bypass
 * allows cycle cleanup cascade.
 *
 * `position` default 100: matches the generous-spacing convention so
 * a manual INSERT during testing falls in the middle range.
 */

import {
  index,
  integer,
  pgTable,
  primaryKey,
  uuid,
} from "drizzle-orm/pg-core";

import { cycleSnapshotQuestions } from "./cycle_snapshot_questions";
import { cycleSnapshotTemplates } from "./cycle_snapshot_templates";

export const cycleSnapshotTemplateQuestions = pgTable(
  "cycle_snapshot_template_questions",
  {
    snapshotTemplateId: uuid("snapshot_template_id")
      .notNull()
      .references(() => cycleSnapshotTemplates.id, {
        onDelete: "cascade",
      }),
    snapshotQuestionId: uuid("snapshot_question_id")
      .notNull()
      .references(() => cycleSnapshotQuestions.id, {
        onDelete: "cascade",
      }),
    position: integer("position").notNull().default(100),
  },
  (table) => [
    primaryKey({
      columns: [table.snapshotTemplateId, table.snapshotQuestionId],
    }),
    index("cycle_snapshot_template_questions_template_id_idx").on(
      table.snapshotTemplateId,
    ),
    index("cycle_snapshot_template_questions_question_id_idx").on(
      table.snapshotQuestionId,
    ),
  ],
);

export type CycleSnapshotTemplateQuestion =
  typeof cycleSnapshotTemplateQuestions.$inferSelect;
export type NewCycleSnapshotTemplateQuestion =
  typeof cycleSnapshotTemplateQuestions.$inferInsert;
