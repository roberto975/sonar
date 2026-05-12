/**
 * Sonar — templates table.
 *
 * Named subset of questions used at cycle creation to define which
 * questions a particular evaluator answers about a particular
 * evaluatee. Templates are reusable across cycles — admin defines
 * "Liderança completa" once and applies it to many evaluatees /
 * cycles. Per docs/PRODUCT.md §2.3 (Tela 3 do wizard).
 *
 * Tenant-scoped via `company_id`. Standard super_admin / admin /
 * member RLS triplet — admin manages, member reads (members need to
 * see which template their assignment uses, for the response screen
 * header context).
 *
 * Soft-delete via `is_active` (CLAUDE.md §7 precedent). A template
 * referenced by past `assignments` (Etapa C) must not be hard-deleted
 * — the historical relationship "this evaluator used this template"
 * is part of the audit trail. UI archives instead.
 *
 * The composition of a template lives in `template_questions`; this
 * row is the named container.
 */

import {
  boolean,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

import { companies } from "./companies";

export const templates = pgTable("templates", {
  id: uuid("id").primaryKey().defaultRandom(),
  companyId: uuid("company_id")
    .notNull()
    .references(() => companies.id, { onDelete: "restrict" }),
  name: text("name").notNull(),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});
