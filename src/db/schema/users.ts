/**
 * Sonar — users table.
 *
 * Holds every person who can log in: super_admin (Serraggio, transversal,
 * company_id IS NULL), admin (manages their company's cycles, scoped by
 * company_id), member (regular employee, scoped by company_id).
 *
 * RLS-isolated. Policies are defined in the migration SQL (Drizzle does
 * not track policies — see TODO.md). See docs/ANONYMITY.md §3.8 and
 * §3.8.1 for the wiring of session variables and fail-closed policies.
 *
 * Invariants enforced by CHECK constraints:
 *   - users_role_company_id_coherence: role = 'super_admin' iff
 *     company_id IS NULL. Prevents a "super_admin scoped to a company"
 *     or a "regular user with no tenant" — both nonsensical.
 *   - users_email_is_lowercase: email = lower(email). Application MUST
 *     normalize before insert; this constraint catches the bug if it
 *     ever slips. Combined with the UNIQUE constraint on email, gives
 *     case-insensitive uniqueness without needing citext.
 *
 * Invariants enforced by triggers (defined in the migration SQL):
 *   - users_set_updated_at — refreshes updated_at on UPDATE (BEFORE
 *     UPDATE). See migration 0000 for the shared function.
 *   - users_enforce_max_users — enforces companies.max_users on INSERT
 *     and on UPDATE OF is_active when reactivating (false -> true).
 *     super_admin bypasses. See PRODUCT.md §3.9.
 *
 * Note on UserRole duplication: the same three values exist as a TS
 * literal union in src/lib/auth/context.ts. Keeping the two in sync is
 * a small ongoing discipline; consolidation into one source-of-truth
 * is in TODO.md.
 */

import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  boolean,
  check,
  index,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

import { companies } from "./companies";

export const userRoleEnum = pgEnum("user_role", [
  "super_admin",
  "admin",
  "member",
]);

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id").references(() => companies.id, {
      onDelete: "restrict",
    }),
    email: text("email").notNull().unique(),
    passwordHash: text("password_hash").notNull(),
    name: text("name").notNull(),
    role: userRoleEnum("role").notNull(),
    isActive: boolean("is_active").notNull().default(true),
    // false during "pending onboarding": admin created the user with
    // a server-side provisional password (password_hash stays NOT
    // NULL by design — see migration 0011); flips to true when the
    // user sets a real password via consume_onboarding_token (M0010).
    // Independent of is_active — a pending user is active (holds a
    // max_users slot, PRODUCT.md §3.9) but not yet onboarded.
    onboardingCompleted: boolean("onboarding_completed")
      .notNull()
      .default(false),
    // Auth.js adapter compat (added in M0008). Both nullable, both
    // unused in V1 — Sonar has no email verification flow and no
    // avatar feature. They exist to satisfy the @auth/drizzle-adapter
    // contract (the adapter writes to / reads from these columns
    // during OAuth flows we don't use). If V1.1 ever adds email
    // verification or avatars, the columns are already there.
    emailVerified: timestamp("email_verified", { withTimezone: true, mode: "date" }),
    image: text("image"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    // Provenance: which admin registered this user (Sprint 1 employee
    // CRUD). NULL for the two bootstrap rows (created 12/05, M0001) and
    // for any self-registration path. Self-referential FK; ON DELETE
    // SET NULL keeps users append-only (soft-delete via is_active) when
    // a registering admin is later removed. See migration 0010 +
    // docs/ANONYMITY.md §3.8.1.
    createdBy: uuid("created_by").references((): AnyPgColumn => users.id, {
      onDelete: "set null",
    }),
    // Job title (M0040, board item 3). Optional, 1-100 chars, never
    // whitespace-only. Frozen per cycle at activation in
    // cycle_evaluatees.job_title, so a later change never rewrites an
    // old evaluation's header or report.
    jobTitle: text("job_title"),
    // Direct leader (M0040, board item 7): the org chart the wizard uses
    // to suggest evaluators and the feedback owner. Optional. CHECK
    // users_direct_leader_not_self + trigger
    // trg_users_direct_leader_same_company (leader in the same company;
    // under RLS an admin cannot even see another company's users). ON
    // DELETE SET NULL: users are soft-deleted, a hard delete only clears
    // the link.
    directLeaderId: uuid("direct_leader_id").references(
      (): AnyPgColumn => users.id,
      { onDelete: "set null" },
    ),
  },
  (table) => [
    check(
      "users_email_is_lowercase",
      sql`${table.email} = lower(${table.email})`,
    ),
    check(
      "users_role_company_id_coherence",
      sql`(${table.role} = 'super_admin' AND ${table.companyId} IS NULL) OR (${table.role} <> 'super_admin' AND ${table.companyId} IS NOT NULL)`,
    ),
    check(
      "users_job_title_length",
      sql`${table.jobTitle} IS NULL OR (length(trim(${table.jobTitle})) > 0 AND length(${table.jobTitle}) <= 100)`,
    ),
    check(
      "users_direct_leader_not_self",
      sql`${table.directLeaderId} IS NULL OR ${table.directLeaderId} <> ${table.id}`,
    ),
    // "Who reports to X" (wizard suggestions, PR 14).
    index("users_direct_leader_id_idx").on(table.directLeaderId),
  ],
);
