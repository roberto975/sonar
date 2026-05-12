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

import {
  boolean,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

import { companies } from "./companies";

export const sections = pgTable("sections", {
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
