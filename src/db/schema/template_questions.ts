/**
 * Sonar — template_questions JUNCTION table.
 *
 * Links a `template` to the `questions` it contains, with a
 * `position` integer for UI ordering. This is a junction table, not
 * a domain entity — adding a question to a template inserts a row,
 * removing it deletes the row. There is no `is_active` because the
 * row itself IS the link; historical data (responses) references the
 * `question_id` directly, not the junction.
 *
 * Primary key is the composite `(template_id, question_id)`. No
 * surrogate `id` — a junction doesn't need its own identity, and the
 * natural composite both serves as PK and structurally rejects the
 * "same question added twice to the same template" bug class without
 * needing a separate UNIQUE.
 *
 * Tenant scope: **derived via template_id → templates.company_id**.
 * Same subquery pattern as `questions` (via sections) and
 * `onboarding_tokens` (via users). RLS policies cross-table. See
 * docs/ANONYMITY.md §3.8.1 "RLS recursiva via subqueries".
 *
 * Position is a plain `integer` with NO unique constraint per
 * (template_id, position). Decided in M5 design: the UI inserts new
 * rows with generous spacing (100, 200, 300, ...) so a new row can
 * land between two existing ones as 150 without renumbering anything.
 * If reordering UX ever needs continuous numeric positions, migrate
 * to `numeric` and use float midpoints — recorded in TODO.md.
 *
 * Cascade behavior:
 *   - template_id ON DELETE CASCADE — the junction is subordinate to
 *     the template; removing a template implies removing its links.
 *   - question_id ON DELETE RESTRICT — questions outlive any single
 *     template; deleting a question requires unlinking from every
 *     template first (and questions are usually soft-deleted via
 *     questions.is_active anyway).
 *
 * No `updated_at` and no trigger — junction rows change only by
 * `position` updates, which are noise; auditing the link's lifecycle
 * is better done via the parent template's audit log if needed.
 */

import {
  integer,
  pgTable,
  primaryKey,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

import { questions } from "./questions";
import { templates } from "./templates";

export const templateQuestions = pgTable(
  "template_questions",
  {
    templateId: uuid("template_id")
      .notNull()
      .references(() => templates.id, { onDelete: "cascade" }),
    questionId: uuid("question_id")
      .notNull()
      .references(() => questions.id, { onDelete: "restrict" }),
    position: integer("position").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.templateId, table.questionId] }),
  ],
);
