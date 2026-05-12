/**
 * Sonar — companies table.
 *
 * Tenant root. Every other tenant-scoped table carries a `company_id`
 * FK pointing here, and has Row-Level Security policies that match
 * `company_id` against the session's `app.current_company_id` (set
 * per request by getCompanyContext()). See docs/ANONYMITY.md §3.8.
 *
 * Fields backed by product rules:
 *
 *   - max_users (PRODUCT.md §3.9): enforced in two layers — at the
 *     application via assertCanAddUser(), and at the DB via a
 *     BEFORE INSERT trigger on users (super_admin bypasses both).
 *     The trigger lands with the users migration (Migration 2),
 *     not here, because it references both tables.
 *
 *   - is_active (PRODUCT.md §3.8): false blocks admin login but
 *     keeps members able to respond and view reports. super_admin
 *     always passes regardless of this flag.
 *
 *   - price_per_user_brl: default R$ 9,99/user/month per the modelo
 *     de cobrança in PRODUCT.md §1. super_admin may override per
 *     company. Stored as numeric(10,2) — money, not floating point.
 */

import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  integer,
  numeric,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

export const companies = pgTable(
  "companies",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    maxUsers: integer("max_users").notNull(),
    pricePerUserBrl: numeric("price_per_user_brl", {
      precision: 10,
      scale: 2,
    })
      .notNull()
      .default("9.99"),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check("companies_max_users_positive", sql`${table.maxUsers} > 0`),
    check(
      "companies_price_per_user_non_negative",
      sql`${table.pricePerUserBrl} >= 0`,
    ),
  ],
);
