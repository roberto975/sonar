/**
 * Sonar — cycle_evaluatees table (M0040).
 *
 * One row per person evaluated in a cycle, created at activation. It holds
 * what the cycle freezes about that person:
 *   - `job_title`: users.job_title at activation (board item 3). The
 *     evaluation header ("Avaliando: Nome · Cargo"), the report and the PDF
 *     read it from here, so a later promotion never rewrites an old cycle.
 *     NULL when the person had no title.
 *   - `feedback_owner_id` (M0042, board item 1b): who gives this person the
 *     feedback conversation. Chosen per evaluatee in Tela 5 (default: the
 *     direct leader). The owner reads the report from the close, before the
 *     evaluatee's release date (M0041), and evaluates the person ONLY as
 *     feedback owner, identified (M0043), never among the anonymous
 *     evaluators (triggers on both tables, docs/ANONYMITY.md §3.16):
 *     reading a report that holds your own anonymous answers lets you
 *     subtract them (§3.13). NULL only for cycles activated before M0042.
 *
 * Written at activation: activateCycle inserts the rows (title + owner)
 * before flipping the status; the trigger freeze_cycle_evaluatees_on_activate
 * (draft → active) fills in any evaluatee the app did not, with the title
 * only. sonar_app has SELECT and INSERT only (UPDATE and DELETE revoked): the
 * frozen values never change; a cycle DELETE cascades.
 *
 * Not anonymity data: it says who was evaluated, which cycle_assignments
 * already says. RLS (ENABLE + FORCE):
 *   - super_admin: all;
 *   - admin: cycles of their company (via cycle_id → cycles.company_id);
 *   - member: their own row (they are the evaluatee), the rows of the
 *     people they evaluate in that cycle (the evaluation header) and the
 *     rows they are the feedback owner of (M0042). Nothing else, so a member
 *     cannot list who else is evaluated.
 * No company_id column: the company comes through cycle_id, the same as
 * cycle_assignments and the snapshot tables.
 */

import { sql } from "drizzle-orm";
import {
  check,
  index,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

import { cycles } from "./cycles";
import { users } from "./users";

export const cycleEvaluatees = pgTable(
  "cycle_evaluatees",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    cycleId: uuid("cycle_id")
      .notNull()
      .references(() => cycles.id, { onDelete: "cascade" }),
    evaluateeId: uuid("evaluatee_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    // users.job_title at activation. See header.
    jobTitle: text("job_title"),
    // Who gives the feedback conversation (M0042). See header.
    feedbackOwnerId: uuid("feedback_owner_id").references(() => users.id, {
      onDelete: "restrict",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique("cycle_evaluatees_cycle_evaluatee_unique").on(
      table.cycleId,
      table.evaluateeId,
    ),
    check(
      "cycle_evaluatees_owner_not_evaluatee",
      sql`${table.feedbackOwnerId} IS NULL OR ${table.feedbackOwnerId} <> ${table.evaluateeId}`,
    ),
    // "Whose feedback do I give?" (the Devolutivas area).
    index("cycle_evaluatees_feedback_owner_id_idx").on(table.feedbackOwnerId),
  ],
);

export type CycleEvaluatee = typeof cycleEvaluatees.$inferSelect;
