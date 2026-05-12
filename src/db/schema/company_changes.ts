/**
 * Sonar — company_changes table.
 *
 * Append-only audit log of contractual changes to a company:
 * `max_users`, `is_active` (suspension toggle), `price_per_user_brl`.
 * Per docs/PRODUCT.md §3.9, the application records each change here
 * with the actor (`changed_by`) and an optional reason; corrections
 * to a past entry are made by appending a new row that references the
 * mistake in its `reason`, never by editing or deleting.
 *
 * Append-only is enforced both at the privilege layer (only `SELECT`
 * and `INSERT` granted to `sonar_app` in migration 0004) and at the
 * policy layer (no UPDATE or DELETE policy exists; RLS default-deny
 * blocks both). super_admin is subject to the same restrictions — an
 * editable audit log is worthless in legal disputes.
 *
 * Visibility:
 *   - super_admin sees all changes across all companies (operational
 *     audit, contract management).
 *   - admin and member of a company see their own company's history
 *     (transparency — clients can see what changed in their contract).
 *
 * FKs use ON DELETE RESTRICT — the audit trail outlives both the
 * company (which we never delete; suspension is via `is_active`) and
 * the actor user.
 */

import {
  index,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

import { companies } from "./companies";
import { users } from "./users";

export const companyChangeFieldEnum = pgEnum("company_change_field", [
  "max_users",
  "is_active",
  "price_per_user_brl",
]);

export const companyChanges = pgTable(
  "company_changes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "restrict" }),
    changedBy: uuid("changed_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    fieldName: companyChangeFieldEnum("field_name").notNull(),
    oldValue: text("old_value"),
    newValue: text("new_value").notNull(),
    reason: text("reason"),
    changedAt: timestamp("changed_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("company_changes_company_changed_at_idx").on(
      table.companyId,
      table.changedAt,
    ),
  ],
);
