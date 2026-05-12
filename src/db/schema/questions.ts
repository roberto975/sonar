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
 * Soft-delete via `is_active` (CLAUDE.md §7 precedent). Once a
 * question has been used in any response, hard-delete would either
 * cascade-destroy historical responses or fail the FK — both wrong.
 * Soft-delete preserves the response history; the UI hides
 * is_active=false questions from new templates.
 *
 * ON DELETE RESTRICT on section_id — never silently propagate section
 * removal into question removal.
 */

import {
  boolean,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

import { sections } from "./sections";

export const questions = pgTable("questions", {
  id: uuid("id").primaryKey().defaultRandom(),
  sectionId: uuid("section_id")
    .notNull()
    .references(() => sections.id, { onDelete: "restrict" }),
  text: text("text").notNull(),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});
