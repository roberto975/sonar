/**
 * Sonar — questions table.
 *
 * Individual Likert 1-5 questions. Each question belongs to one
 * section; the section in turn belongs to a company. The Likert scale
 * (1-5) is implicit — it lives in the UI and in the score CHECK
 * constraint on `responses` (Etapa C), not in this row.
 *
 * Tenant scope: **derived via section_id → sections.company_id**, not
 * stored directly on this row. RLS policies cross-table via a
 * subquery on `sections` — same shape as `onboarding_tokens`'s admin
 * policy (CLAUDE.md §7, ANONYMITY.md §3.8.1). Trade-off accepted:
 * subquery cost is negligible (PK index on sections.id), and we avoid
 * having to enforce `question.company_id = question.section.company_id`
 * as a separate invariant.
 *
 * Columns added in migration 0013 (M0014 pool):
 *   - `supports_comment` (boolean NOT NULL DEFAULT true): per-question
 *     toggle for whether the response screen renders a free-text
 *     comment field beside the Likert score. Some questions are
 *     intentionally score-only (CLAUDE.md §2.1 anonymity envelope —
 *     comments can leak identity, see docs/COMMENTS_RISK.md), so this
 *     gives admins the lever to author each question's UX.
 *     Independent of the per-CYCLE flag for "comment obrigatório"
 *     (PRODUCT.md §3.5, C1 decision, Etapa C); a cycle with mandatory
 *     comments still respects this column — questions with
 *     supports_comment=false never render the field regardless. Default
 *     true preserves the V0 behavior.
 *
 * Constraints added in migration 0013:
 *   - `questions_text_not_empty`: rejects whitespace-only question
 *     text. No company-level UNIQUE because questions has no
 *     company_id column — uniqueness would need to be (section_id,
 *     text) but the same text under different sections is sometimes
 *     intentional ("comunicação" under both Comportamental and
 *     Liderança, with different framing), so it stays unconstrained.
 *
 * Columns/constraints added in migration 0017 (M0018):
 *   - `display_order` (integer NOT NULL DEFAULT 100): admin-defined
 *     order WITHIN a section. Plain integer, no unique constraint —
 *     generous spacing (100, 200, …) so the reorder arrows can swap
 *     adjacent values and an insert can land between without
 *     renumbering. Same precedent as sections.display_order /
 *     template_questions.position. The companion index speeds the
 *     per-section ordered read + the reorder neighbor lookup.
 *   - `questions_text_max_length`: caps text at 400 chars (D4). Pairs
 *     with the existing not_empty check — together they enforce
 *     1-400, non-whitespace.
 *   - `description` (M0039, board item 2): optional "como interpretar
 *     esta pergunta" text, up to 1000 chars. NULL = none; the CHECK
 *     `questions_description_length` rejects empty/whitespace-only and
 *     over-long text. Copied into cycle_snapshot_questions at activation,
 *     so editing it never changes a cycle already running.
 *
 * Soft-delete via `is_active` (CLAUDE.md §7 precedent). Once a
 * question has been used in any response, hard-delete would either
 * cascade-destroy historical responses or fail the FK — both wrong.
 * Soft-delete preserves the response history; the UI hides
 * is_active=false questions from new templates.
 *
 * ON DELETE RESTRICT on section_id — never silently propagate section
 * removal into question removal.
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

import { sections } from "./sections";

export const questions = pgTable(
  "questions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sectionId: uuid("section_id")
      .notNull()
      .references(() => sections.id, { onDelete: "restrict" }),
    text: text("text").notNull(),
    // How to interpret the question (M0039). See header.
    description: text("description"),
    supportsComment: boolean("supports_comment").notNull().default(true),
    displayOrder: integer("display_order").notNull().default(100),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      "questions_text_not_empty",
      sql`length(trim(${table.text})) > 0`,
    ),
    check(
      "questions_text_max_length",
      sql`length(${table.text}) BETWEEN 1 AND 400`,
    ),
    check(
      "questions_description_length",
      sql`${table.description} IS NULL OR (length(trim(${table.description})) > 0 AND length(${table.description}) <= 1000)`,
    ),
    index("questions_section_id_display_order_idx").on(
      table.sectionId,
      table.displayOrder,
    ),
  ],
);
