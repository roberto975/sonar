/**
 * Sonar — cycle_snapshot_questions (immutable cycle snapshot, leaves).
 *
 * One row per (cycle, question) pair captured at activation. Sibling
 * to cycle_snapshot_sections; same immutability story (BEFORE
 * UPDATE/DELETE trigger rejects mutation for non-super_admin
 * callers), same NULLABLE FK to the pool row with ON DELETE SET
 * NULL.
 *
 * Why captured separately from the section snapshot: every question
 * the responder answers is rendered from this table at submit time
 * (the response form joins responses.question_snapshot_id back to
 * this row for the text). Pool-side drift after activation is
 * invisible to the form.
 *
 * `snapshot_section_id` (NOT NULL): the snapshot section this
 * question belongs to AT THE TIME OF THE CYCLE. ON DELETE CASCADE
 * because deleting the parent snapshot section invalidates the
 * question snapshot too (this only happens during super_admin's
 * cycle cleanup — see reject_snapshot_mutation's bypass).
 *
 * `cycle_id` is denormalized — the same cycle_id is reachable via
 * snapshot_section_id → cycle_snapshot_sections.cycle_id. The
 * redundancy is intentional for query speed: report rendering and
 * RLS subqueries hit a direct index on cycle_id without going
 * through the section snapshot. Drift between the two is impossible
 * because the only INSERT path is create_cycle_snapshot, which sets
 * both consistently.
 *
 * `text`, `supports_comment` and `display_order` copied from
 * `questions` at activation (`display_order` added in M0022 — the
 * response screen needs a stable intra-section question order, and
 * questions.display_order only landed in M0018, after this snapshot
 * was first written). The cycle-level `comments_required` flag (cycles.* )
 * combines with per-question `supports_comment` at render time —
 * the snapshot stores the question's intent at activation.
 * `description` (M0039) is the "how to interpret" text, copied the same
 * way: the respondents of a cycle read the text that was in the pool when
 * it started.
 *
 * RLS triplet matches cycle_snapshot_sections (super_admin all /
 * admin company-scoped via cycle_id → cycles.company_id / member
 * SELECT restricted to active or closed cycles).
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
  uuid,
} from "drizzle-orm/pg-core";

import { cycleSnapshotSections } from "./cycle_snapshot_sections";
import { cycles } from "./cycles";
import { questions } from "./questions";

export const cycleSnapshotQuestions = pgTable(
  "cycle_snapshot_questions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    cycleId: uuid("cycle_id")
      .notNull()
      .references(() => cycles.id, { onDelete: "cascade" }),
    // NULLABLE FK to pool — same ON DELETE SET NULL rationale as
    // cycle_snapshot_sections.original_section_id.
    originalQuestionId: uuid("original_question_id").references(
      () => questions.id,
      { onDelete: "set null" },
    ),
    // Points at the SNAPSHOT section (not the pool section). NOT
    // NULL — every snapshot question must live under a snapshot
    // section that was captured in the same create_cycle_snapshot
    // invocation. CASCADE on the parent snapshot section removal
    // (admin cleanup only, via super_admin bypass).
    snapshotSectionId: uuid("snapshot_section_id")
      .notNull()
      .references(() => cycleSnapshotSections.id, {
        onDelete: "cascade",
      }),
    text: text("text").notNull(),
    // How to interpret the question, frozen at activation (M0039).
    description: text("description"),
    supportsComment: boolean("supports_comment").notNull().default(true),
    // Intra-section question order, copied from questions.display_order at
    // activation (M0022). The sibling cycle_snapshot_sections already
    // snapshots display_order; questions did not, so the response screen
    // had no stable order within a section. Default 0 mirrors
    // cycle_snapshot_sections; create_cycle_snapshot always sets it
    // explicitly from the pool.
    displayOrder: integer("display_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      "cycle_snapshot_questions_text_not_empty",
      sql`length(trim(${table.text})) > 0`,
    ),
    index("cycle_snapshot_questions_cycle_id_idx").on(table.cycleId),
    index("cycle_snapshot_questions_snapshot_section_id_idx").on(
      table.snapshotSectionId,
    ),
    index("cycle_snapshot_questions_original_question_id_idx").on(
      table.originalQuestionId,
    ),
  ],
);

export type CycleSnapshotQuestion =
  typeof cycleSnapshotQuestions.$inferSelect;
export type NewCycleSnapshotQuestion =
  typeof cycleSnapshotQuestions.$inferInsert;
