/**
 * Sonar — sections table.
 *
 * Thematic grouping of questions ("Comportamental", "Engajamento",
 * "Liderança", etc.). One section belongs to one company; questions
 * sit under a section.
 *
 * Tenant-scoped via `company_id`. RLS policies use the standard
 * super_admin / admin / member triplet — super_admin FOR ALL, admin
 * FOR ALL within own company, member FOR SELECT within own company.
 *
 * Columns added in migration 0013 (M0014 pool):
 *   - `description` (nullable text): optional admin-facing context
 *     ("foco em performance individual nos últimos 6 meses…"). Shown
 *     in the create-cycle wizard. Free text, no business logic.
 *   - `display_order` (integer NOT NULL DEFAULT 0): ordering hint
 *     used by the admin UI when listing sections. Plain integer with
 *     NO unique constraint per company — UI inserts with generous
 *     spacing (100, 200, 300, …) so a new section lands at 150
 *     between 100 and 200 without renumbering. Same precedent as
 *     `template_questions.position`.
 *
 * Constraints added in migration 0013:
 *   - `sections_company_id_name_unique`: section names are unique
 *     within a company (case-sensitive — "Liderança" ≠ "liderança"
 *     and the UI should normalize before insert to prevent that
 *     class of accident). Across companies, names may collide
 *     freely.
 *   - `sections_name_not_empty`: rejects whitespace-only names.
 *
 * Soft-delete via `is_active` (CLAUDE.md §7 precedent — tenant-scoped
 * tables referenced by historical data preserve rows). When admin
 * "removes" a section the row stays; UI treats is_active=false as
 * "archived", not deleted. This keeps historical reports intact even
 * after the section is taken out of active use.
 *
 * On-delete RESTRICT for the company FK — sections never vanish
 * automatically with the company (a deleted company would orphan the
 * audit history; suspension via companies.is_active is the right
 * mechanism instead).
 */

import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  integer,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

import { companies } from "./companies";

export const sections = pgTable(
  "sections",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "restrict" }),
    name: text("name").notNull(),
    description: text("description"),
    displayOrder: integer("display_order").notNull().default(0),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique("sections_company_id_name_unique").on(
      table.companyId,
      table.name,
    ),
    check(
      "sections_name_not_empty",
      sql`length(trim(${table.name})) > 0`,
    ),
  ],
);
