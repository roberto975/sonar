/**
 * Sonar — report_releases (M0047, board request 21/12/2026, item 1;
 * docs/ANONYMITY.md §3.15, CLAUDE.md §6 decision 9).
 *
 * One row = the feedback owner released one evaluatee's report (or, when
 * there was no quorum, the notice that there is no report) BEFORE the
 * cycle's release date. The date still applies to everyone without a row:
 * cycles.report_release_at is not touched, and neither is cycle_evaluatees.
 *
 * What a row changes is WHEN the evaluatee reads, never WHAT: the four read
 * policies that gate the evaluatee's own rows on the date (M0041) admit them
 * earlier when a row exists here. It adds no reader and holds nothing about
 * answers: `released_by` is the feedback owner, whom everyone in the cycle
 * already knows, and `released_at` is the instant of a management act, not
 * of a response.
 *
 * APPEND-ONLY: sonar_app has SELECT and INSERT only (UPDATE and DELETE
 * revoked), so a release cannot be undone or re-dated. A cycle DELETE
 * cascades.
 *
 * RLS (ENABLE + FORCE):
 *   - INSERT: only the evaluatee's feedback owner, as themself, with the
 *     cycle closed and its release date still ahead. One policy for admin
 *     and member owners. Not even the super_admin context inserts: it has no
 *     INSERT policy, because the super_admin is never a feedback owner.
 *   - SELECT: super_admin all (the reminder cron and the results e-mail);
 *     admin the company's cycles (the per-owner count on the cycle page);
 *     member the rows about themself and the ones they released.
 * No company_id column: the company comes through cycle_id, the same as
 * cycle_evaluatees and cycle_report_meta.
 *
 * Honest limit: the count of rows per owner counts clicks. Nothing here
 * proves the feedback conversation happened.
 *
 * RLS/policies/GRANT live in the M0047 migration SQL (Drizzle-invisible).
 */

import { sql } from "drizzle-orm";
import { check, pgTable, timestamp, unique, uuid } from "drizzle-orm/pg-core";

import { cycles } from "./cycles";
import { users } from "./users";

export const reportReleases = pgTable(
  "report_releases",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    cycleId: uuid("cycle_id")
      .notNull()
      .references(() => cycles.id, { onDelete: "cascade" }),
    // RESTRICT mirrors cycle_evaluatees: people with cycle history are
    // deactivated, never hard-deleted; cleanup goes via the cycle.
    evaluateeId: uuid("evaluatee_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    // The feedback owner who released. The INSERT policy requires it to be
    // both the acting user and cycle_evaluatees.feedback_owner_id.
    releasedBy: uuid("released_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    releasedAt: timestamp("released_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    // One release per evaluatee per cycle: a second click changes nothing.
    unique("report_releases_cycle_evaluatee_unique").on(
      table.cycleId,
      table.evaluateeId,
    ),
    // Nobody releases their own report (the owner is never the evaluatee,
    // cycle_evaluatees_owner_not_evaluatee; stated here too).
    check(
      "report_releases_not_by_evaluatee",
      sql`${table.releasedBy} <> ${table.evaluateeId}`,
    ),
  ],
);

export type ReportRelease = typeof reportReleases.$inferSelect;
