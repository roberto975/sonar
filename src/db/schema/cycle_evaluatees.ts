/**
 * Sonar — cycle_evaluatees table (M0040).
 *
 * One row per person evaluated in a cycle, created at activation. It holds
 * what the cycle freezes about that person:
 *   - `job_title`: users.job_title at activation (board item 3). The
 *     evaluation header ("Avaliando: Nome · Cargo"), the report and the PDF
 *     read it from here, so a later promotion never rewrites an old cycle.
 *     NULL when the person had no title.
 * The feedback owner (PLANO-DIRETORIA PR 12) will join it here.
 *
 * Written only by the trigger freeze_cycle_evaluatees_on_activate (draft →
 * active), from the evaluatees of the cycle's assignments. sonar_app has
 * SELECT and INSERT only (UPDATE and DELETE revoked): the frozen values never
 * change; a cycle DELETE cascades.
 *
 * Not anonymity data: it says who was evaluated, which cycle_assignments
 * already says. RLS (ENABLE + FORCE):
 *   - super_admin: all;
 *   - admin: cycles of their company (via cycle_id → cycles.company_id);
 *   - member: their own row (they are the evaluatee) and the rows of the
 *     people they evaluate in that cycle (the evaluation header). Nothing
 *     else, so a member cannot list who else is evaluated.
 * No company_id column: the company comes through cycle_id, the same as
 * cycle_assignments and the snapshot tables.
 */

import {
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
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique("cycle_evaluatees_cycle_evaluatee_unique").on(
      table.cycleId,
      table.evaluateeId,
    ),
  ],
);

export type CycleEvaluatee = typeof cycleEvaluatees.$inferSelect;
