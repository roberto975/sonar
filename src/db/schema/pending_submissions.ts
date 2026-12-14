/**
 * Sonar — pending_submissions table.
 *
 * Temporary buffer for submitted responses. Rows live until the cycle
 * CLOSES — the closing shuffle drains them once, over the final
 * respondent set (decision 2026-06-09; docs/ANONYMITY.md §3.3, §3.10). This is the only table
 * where member writes go directly during a cycle's response window;
 * everything else (responses, audit) is downstream and immutable.
 *
 * Critical anonymity properties (ANONYMITY.md §3.9):
 *   1. No `evaluator_id` column. By design — the row carries the
 *      role's slug only, never who submitted it. Identity is
 *      tracked exclusively via `cycle_assignments.is_completed`
 *      (flipped atomically with the INSERT here in the same
 *      transaction). HONEST LIMIT (review of 09/12/2026,
 *      ANONYMITY.md §3.11): that same transaction stamps both tables
 *      with one transaction id (the system column xmin), so while a
 *      row sits here a privileged reader of the database can join it
 *      to the assignment, and to the evaluator. No column links them
 *      and the company admin cannot do it; the operator can. The
 *      link ends when the shuffle rewrites the rows into `responses`
 *      in a single transaction and deletes them here.
 *   2. No `assignment_id` column. Same reason — any structural
 *      link to cycle_assignments would re-expose identity through
 *      a join.
 *   3. `created_at` is `DATE`, not `timestamptz`. Hour/minute
 *      precision would let an attacker correlate submission events
 *      against external signals (door-badge logs, calendar
 *      blocks). DATE-only collapses 24h of submissions into one
 *      bucket.
 *
 * Two shapes of row (M0046, board request 14/12/2026), one CHECK:
 *   - a QUESTION answer: `snapshot_question_id` + `score` (+ an optional
 *     `comment` on that question). The only shape until M0046.
 *   - a SECTION comment: `snapshot_section_id` + `comment`, no score. The
 *     text the respondent writes at the end of a section, about the
 *     section as a whole.
 * `pending_submissions_question_or_section` admits exactly these two, so a
 * row is never half of each. Both shapes live in this one table on
 * purpose: the anonymity properties below, the INSERT-only policies, the
 * grants and the closing shuffle apply to a section comment without a
 * second copy of any of them to keep in step.
 *
 * RLS asymmetric (the strongest pattern in the codebase):
 *   - super_admin: FOR ALL (only role that can SELECT — for the
 *     shuffle worker invoked via cron route).
 *   - member: FOR INSERT ONLY. The WITH CHECK validates ownership
 *     through cycle_assignments (evaluator_id=current_user_id +
 *     is_completed=false + cycle.status='active'). NO SELECT/UPDATE/
 *     DELETE policy: members cannot even read their OWN pending
 *     rows after INSERT, because each row's existence is
 *     identity-revealing within a single-member view.
 *   - admin: FOR INSERT ONLY, like the member (M0030: admins answer
 *     evaluations too), for their own assignment. NO SELECT/UPDATE/
 *     DELETE policy: an admin cannot read pending data — not even
 *     from their own company. Anonymity defense vs the most likely
 *     insider attacker (the company's HR admin).
 *
 * `evaluator_role_slug` is snapshot text, not a FK to
 * evaluator_role_categories. Two reasons: (a) the shuffle may
 * relabel the slug to a cascaded category (e.g., 'general') that
 * doesn't exist in the categories table; (b) the slug must
 * survive if the category is later renamed or soft-deleted.
 *
 * `hierarchy_level` is also snapshot (defensive). The cascade
 * algorithm doesn't actually use this column (counts come from
 * cycle_assignments — see M0017 SQL header rationale); the
 * snapshot exists to keep pending rows self-contained for audit
 * and to defend against a category being modified between submit
 * and shuffle.
 *
 * Cascade ON DELETE through cycle_id and snapshot_question_id —
 * super_admin cycle cleanup propagates here.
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
import { cycleSnapshotSections } from "./cycle_snapshot_sections";
import { cycles } from "./cycles";
import { users } from "./users";

export const pendingSubmissions = pgTable(
  "pending_submissions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    cycleId: uuid("cycle_id")
      .notNull()
      .references(() => cycles.id, { onDelete: "cascade" }),
    // NOT NULL but ON DELETE RESTRICT: pending rows in flight when
    // a user is being hard-deleted would block the delete (in
    // practice users are soft-deleted via is_active, never hard).
    evaluateeId: uuid("evaluatee_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    // Set on a question answer; NULL on a section comment (M0046).
    snapshotQuestionId: uuid("snapshot_question_id").references(
      () => cycleSnapshotQuestions.id,
      { onDelete: "cascade" },
    ),
    // Set on a section comment; NULL on a question answer (M0046).
    snapshotSectionId: uuid("snapshot_section_id").references(
      () => cycleSnapshotSections.id,
      { onDelete: "cascade" },
    ),
    // Text snapshot of the category slug at submit time. NOT a FK.
    evaluatorRoleSlug: text("evaluator_role_slug").notNull(),
    // Defensive snapshot — the cascade algorithm uses
    // cycle_assignments + evaluator_role_categories for counts
    // (M0017 SQL), but this column survives category renames /
    // soft-deletes and keeps pending rows audit-self-contained.
    hierarchyLevel: integer("hierarchy_level").notNull(),
    // 1..5 on a question answer; NULL on a section comment (M0046).
    score: integer("score"),
    comment: text("comment"),
    // DATE (not timestamptz). See header — collapses 24h of
    // submissions into one bucket; defeats hour-level timing
    // correlation against external signals.
    createdAt: date("created_at").notNull().defaultNow(),
  },
  (table) => [
    check(
      "pending_submissions_score_range",
      sql`${table.score} BETWEEN 1 AND 5`,
    ),
    check(
      "pending_submissions_hierarchy_level_non_negative",
      sql`${table.hierarchyLevel} >= 0`,
    ),
    check(
      "pending_submissions_evaluator_role_slug_length",
      sql`length(${table.evaluatorRoleSlug}) BETWEEN 1 AND 50`,
    ),
    check(
      "pending_submissions_comment_max_length",
      sql`${table.comment} IS NULL OR length(${table.comment}) <= 1000`,
    ),
    // Exactly one of the two shapes (see header).
    check(
      "pending_submissions_question_or_section",
      sql`(${table.snapshotQuestionId} IS NOT NULL AND ${table.snapshotSectionId} IS NULL AND ${table.score} IS NOT NULL)
          OR (${table.snapshotQuestionId} IS NULL AND ${table.snapshotSectionId} IS NOT NULL AND ${table.score} IS NULL
              AND ${table.comment} IS NOT NULL AND length(trim(${table.comment})) > 0)`,
    ),
    // Hot path: shuffle worker iterates by (cycle, evaluatee).
    index("pending_submissions_cycle_evaluatee_idx").on(
      table.cycleId,
      table.evaluateeId,
    ),
    // Hot path: snapshot CASCADE deletes need to find rows by question.
    index("pending_submissions_snapshot_question_id_idx").on(
      table.snapshotQuestionId,
    ),
    // Same, for the snapshot CASCADE through sections (M0046).
    index("pending_submissions_snapshot_section_id_idx").on(
      table.snapshotSectionId,
    ),
  ],
);

export type PendingSubmission = typeof pendingSubmissions.$inferSelect;
export type NewPendingSubmission = typeof pendingSubmissions.$inferInsert;
