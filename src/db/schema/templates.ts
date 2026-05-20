/**
 * Sonar — templates table.
 *
 * Named subset of questions used at cycle creation to define which
 * questions a particular evaluator answers about a particular
 * evaluatee. Templates are reusable across cycles — admin defines
 * "Liderança completa" once and applies it to many evaluatees /
 * cycles. Per docs/PRODUCT.md §2.3 (Tela 3 do wizard).
 *
 * 360 model (PRODUCT.md §1): the template is applied to the
 * EVALUATEE, not the evaluator. Each evaluatee has one template
 * (typically by cargo), and everyone evaluating that person —
 * including the evaluatee for self-evaluation — answers the SAME set
 * of questions about them. This is enforced at cycle creation, not
 * by a column here.
 *
 * Tenant-scoped via `company_id`. Standard super_admin / admin /
 * member RLS triplet — admin manages, member reads (members need to
 * see which template their assignment uses, for the response screen
 * header context).
 *
 * Columns added in migration 0013 (M0014 pool):
 *   - `description` (nullable text): optional admin-facing context.
 *     Shown in template lists. Free text, no business logic.
 *
 * Constraints added in migration 0013:
 *   - `templates_company_id_name_unique`: template names are unique
 *     within a company (case-sensitive). Across companies, free.
 *   - `templates_name_not_empty`: rejects whitespace-only names.
 *
 * Soft-delete via `is_active` (CLAUDE.md §7 precedent). A template
 * referenced by past `assignments` (Etapa C) must not be hard-deleted
 * — the historical relationship "this evaluator used this template"
 * is part of the audit trail. UI archives instead.
 *
 * The composition of a template lives in `template_sections`
 * (sections included, with display_order) and `template_questions`
 * (questions per section, with position). This row is the named
 * container.
 */

import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

import { companies } from "./companies";

export const templates = pgTable(
  "templates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "restrict" }),
    name: text("name").notNull(),
    description: text("description"),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique("templates_company_id_name_unique").on(
      table.companyId,
      table.name,
    ),
    check(
      "templates_name_not_empty",
      sql`length(trim(${table.name})) > 0`,
    ),
  ],
);
