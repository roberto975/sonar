/**
 * Sonar — cycle_assignments table.
 *
 * One row per (cycle, evaluator, evaluatee) triple — the unit of
 * "who evaluates whom in which role". UNIQUE on
 * (cycle_id, evaluator_id, evaluatee_id) enforces "single role per
 * pair per cycle": Roberto is Carla's peer OR leader, not both.
 *
 * Why a single table instead of separate self/peer/leader/manager
 * tables: the cascade algorithm (ANONYMITY.md §3.5) needs uniform
 * iteration over all assignments per evaluatee. Splitting would
 * fragment the join and require UNION across N evaluator tables;
 * one table with `evaluator_role_category_id` keeps the shape flat.
 *
 * `evaluator_role_category_id` → evaluator_role_categories (M0014):
 *   The respondent's role on THIS assignment. `slug='self'` requires
 *   evaluator_id = evaluatee_id (enforced by validate trigger). Any
 *   other slug rejects self-pairs.
 *
 * `template_id` → templates (pool, NOT NULL):
 *   The pool template that admin chose for this evaluatee. Captured
 *   at INSERT time, never changes after. Used to derive
 *   `snapshot_template_id` once the snapshot is created.
 *
 * `snapshot_template_id` → cycle_snapshot_templates (NULLABLE):
 *   Pointer into the immutable snapshot. NULL while cycle is draft
 *   (no snapshot exists yet). At draft → active transition,
 *   trigger_create_cycle_snapshot (a) creates the snapshot,
 *   (b) UPDATEs all existing assignments to set this field,
 *   (c) calls populate_cycle_self_assignments which inserts self
 *   rows already pointing at the snapshot. ON DELETE SET NULL —
 *   admin cleanup of a snapshot template (super_admin only)
 *   nullifies the reference rather than deleting the assignment.
 *
 * Lifecycle:
 *   - draft cycle: admin INSERTs/UPDATEs/DELETEs freely.
 *     snapshot_template_id is NULL.
 *   - active cycle: admin write-locked (validate trigger INVARIANT
 *     4); only super_admin can mutate. Member can UPDATE own row
 *     to set is_completed = true (protect_member_columns trigger
 *     enforces "only is_completed/completed_at can change, only
 *     own rows, only false → true").
 *   - closed cycle: nothing changes. Historical record.
 *
 * Validation invariants (validate_cycle_assignment trigger):
 *   1. company consistency: cycle.company_id matches
 *      evaluator/evaluatee/template/role-category companies.
 *   2. snapshot_template consistency: if set, its cycle_id matches
 *      ours, and (when original_template_id non-NULL) its
 *      original equals our template_id.
 *   3. self-pair semantics: evaluator_id = evaluatee_id ⇔
 *      role_category.slug = 'self' AND cycle.has_self_assessment.
 *   4. cycle status gate: admin can only INSERT/UPDATE in draft.
 *      Bypass via pg_trigger_depth() > 1 when the operation is
 *      system-driven (snapshot trigger). Member can update its
 *      own is_completed regardless of status (active cycles).
 *
 * RLS:
 *   - super_admin: FOR ALL (transversal).
 *   - admin: FOR ALL within own company (resolved via cycle_id →
 *     cycles.company_id).
 *   - member: FOR ALL on rows where evaluator_id =
 *     current_setting('app.current_user_id'). Members see ONLY
 *     their own pending/completed assignments. UPDATE/DELETE
 *     further restricted by triggers.
 */

import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  pgTable,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

import { cycleSnapshotTemplates } from "./cycle_snapshot_templates";
import { cycles } from "./cycles";
import { evaluatorRoleCategories } from "./evaluator_role_categories";
import { templates } from "./templates";
import { users } from "./users";

export const cycleAssignments = pgTable(
  "cycle_assignments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    cycleId: uuid("cycle_id")
      .notNull()
      .references(() => cycles.id, { onDelete: "cascade" }),
    evaluatorId: uuid("evaluator_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    evaluateeId: uuid("evaluatee_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // The role category at INSERT time. RESTRICT — admin cannot
    // delete a category that any assignment references.
    evaluatorRoleCategoryId: uuid("evaluator_role_category_id")
      .notNull()
      .references(() => evaluatorRoleCategories.id, {
        onDelete: "restrict",
      }),
    // Pool template chosen by admin. RESTRICT for the same reason
    // — deleting a template that has assignments would orphan them.
    templateId: uuid("template_id")
      .notNull()
      .references(() => templates.id, { onDelete: "restrict" }),
    // Snapshot of the template, captured at draft → active. NULL
    // until activation. ON DELETE SET NULL so super_admin cycle
    // cleanup of snapshot rows doesn't break the assignment.
    snapshotTemplateId: uuid("snapshot_template_id").references(
      () => cycleSnapshotTemplates.id,
      { onDelete: "set null" },
    ),
    isCompleted: boolean("is_completed").notNull().default(false),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    // Single role per pair per cycle.
    unique("cycle_assignments_cycle_evaluator_evaluatee_unique").on(
      table.cycleId,
      table.evaluatorId,
      table.evaluateeId,
    ),
    // completed_at filled iff is_completed=true.
    check(
      "cycle_assignments_completed_at_consistent",
      sql`(${table.isCompleted} = false) OR (${table.completedAt} IS NOT NULL)`,
    ),
    // Hot path: per-cycle listing (admin progress view).
    index("cycle_assignments_cycle_id_idx").on(table.cycleId),
    // Hot path: "my pending evaluations" lookup (member dashboard).
    // Composite covers both common filters (evaluator + is_completed).
    index("cycle_assignments_evaluator_completed_idx").on(
      table.evaluatorId,
      table.isCompleted,
    ),
    // Hot path: "evaluations about me" (member's own report).
    index("cycle_assignments_evaluatee_id_idx").on(table.evaluateeId),
    // Lookups by role/template are colder but cheap to index.
    index("cycle_assignments_evaluator_role_category_id_idx").on(
      table.evaluatorRoleCategoryId,
    ),
    index("cycle_assignments_template_id_idx").on(table.templateId),
    index("cycle_assignments_snapshot_template_id_idx").on(
      table.snapshotTemplateId,
    ),
  ],
);

export type CycleAssignment = typeof cycleAssignments.$inferSelect;
export type NewCycleAssignment = typeof cycleAssignments.$inferInsert;
