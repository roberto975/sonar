/**
 * Sonar — responses table.
 *
 * Immutable destination for shuffled responses. The closing shuffle
 * worker (`runClosingShuffle`, src/lib/anonymity/shuffle.ts — the Node
 * worker that replaced the M0017 SQL shuffle, retired in M0023) takes
 * rows from `pending_submissions` once the cycle has CLOSED, applies the
 * grouping rule once over the final respondent set (`simulateGrouping`),
 * and INSERTs the result here with the post-grouping `evaluator_role`
 * slug. Pending is cleared in the same transaction.
 *
 * Immutability:
 *   - BEFORE UPDATE / BEFORE DELETE trigger `reject_responses_mutation`
 *     rejects any mutation for non-super_admin callers. Super_admin
 *     bypass allows ON DELETE CASCADE when a cycle is removed for
 *     cleanup (same shape as M0015 snapshot tables).
 *   - sonar_app holds SELECT/INSERT only: UPDATE and DELETE were
 *     REVOKEd in M0034 (no code path uses them), so even a session
 *     claiming super_admin through the application connection cannot
 *     rewrite or delete a stored response. The cycle-cleanup CASCADE
 *     runs as the table owner.
 *   - Admin/member RLS policies are SELECT-only. Any UPDATE/DELETE
 *     attempt fails silently at RLS (no policy admits), the
 *     trigger never gets a row to reject. This is the same RLS
 *     pattern as evaluator_role_categories (M0014) for member
 *     access — silent fail-closed.
 *
 * Anonymity (ANONYMITY.md §3.9 + §3.5):
 *   - NO `evaluator_id` column. The slug in `evaluator_role` is
 *     the only role context. After the shuffle, the link from
 *     "row → who submitted" is structurally absent.
 *   - `evaluator_role` is TEXT, not FK. The post-cascade slug may
 *     be the synthetic 'general' (cascade fallback) which does
 *     not exist in evaluator_role_categories. Also survives slug
 *     renames in the categories table (M0014 lifecycle).
 *   - `inserted_at_day` is DATE, not timestamptz. Same rationale
 *     as pending_submissions.created_at (defeats timing
 *     correlation).
 *
 * RLS (SELECT-only policies):
 *   - super_admin: FOR ALL (read, plus shuffle worker's INSERT,
 *     plus cascade DELETE).
 *   - admin: FOR SELECT, scoped to own company via cycle_id →
 *     cycles.company_id, minus the rows about any evaluatee the admin
 *     rated in that cycle (M0037: the admin could subtract their own
 *     answers; docs/ANONYMITY.md §3.13).
 *   - member: FOR SELECT, scoped to OWN responses (where the
 *     member is the evaluatee — they may read what was said
 *     ABOUT them, not what other members said about others).
 *
 * On the deliberate absence of admin UPDATE/DELETE policies:
 *   This is fail-closed by design. An admin who attempts UPDATE
 *   sees 0 rows affected (silent). They cannot edit historical
 *   responses to fabricate reports — even loud rejection would
 *   require admitting the row to RLS, which we refuse. The trigger
 *   is the second line of defense (defense in depth): if a future
 *   migration accidentally adds an admin UPDATE policy, the trigger
 *   still rejects.
 */

import { sql } from "drizzle-orm";
import {
  check,
  date,
  index,
  integer,
  pgTable,
  text,
  uuid,
} from "drizzle-orm/pg-core";

import { cycleSnapshotQuestions } from "./cycle_snapshot_questions";
import { cycles } from "./cycles";
import { users } from "./users";

export const responses = pgTable(
  "responses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    cycleId: uuid("cycle_id")
      .notNull()
      .references(() => cycles.id, { onDelete: "cascade" }),
    // ON DELETE RESTRICT — preserves historical evidence if a user
    // is being hard-deleted. In practice users are soft-deleted
    // via is_active, so RESTRICT never fires.
    evaluateeId: uuid("evaluatee_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    // Points at the snapshot, not the live pool question. The
    // snapshot is immutable (M0015); even if admin edits the live
    // question text later, the response shows the question as it
    // was at activation.
    snapshotQuestionId: uuid("snapshot_question_id")
      .notNull()
      .references(() => cycleSnapshotQuestions.id, {
        onDelete: "cascade",
      }),
    // Post-cascade slug. Possibly a real category slug, possibly
    // the synthetic 'general', possibly 'self'.
    evaluatorRole: text("evaluator_role").notNull(),
    score: integer("score").notNull(),
    comment: text("comment"),
    // DATE, not timestamptz. See header.
    insertedAtDay: date("inserted_at_day").notNull().defaultNow(),
  },
  (table) => [
    check(
      "responses_score_range",
      sql`${table.score} BETWEEN 1 AND 5`,
    ),
    check(
      "responses_evaluator_role_length",
      sql`length(${table.evaluatorRole}) BETWEEN 1 AND 50`,
    ),
    check(
      "responses_comment_max_length",
      sql`${table.comment} IS NULL OR length(${table.comment}) <= 1000`,
    ),
    // Hot path: member-as-evaluatee report (own results).
    index("responses_evaluatee_cycle_idx").on(
      table.evaluateeId,
      table.cycleId,
    ),
    // Hot path: cascade DELETE from snapshot questions.
    index("responses_snapshot_question_id_idx").on(
      table.snapshotQuestionId,
    ),
    // Hot path: admin report aggregation by role within a cycle.
    index("responses_cycle_role_idx").on(
      table.cycleId,
      table.evaluatorRole,
    ),
  ],
);

export type Response = typeof responses.$inferSelect;
export type NewResponse = typeof responses.$inferInsert;
