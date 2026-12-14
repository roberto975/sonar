/**
 * Sonar — cycle_report_meta (per-evaluatee report aggregates). PRIVACY-CRITICAL
 * (docs/ANONYMITY.md §3.5; decision 2026-06-09, Option A).
 *
 * One row per (cycle, evaluatee), written by the closing shuffle worker
 * (super_admin) at cycle close. Holds ONLY the safe aggregates the evaluatee's
 * own report needs but cannot derive under member RLS.
 *
 * Why this table exists: a member CAN read `responses` about themselves (so the
 * report's per-section/per-question means come straight from there), but the
 * member RLS on `cycle_assignments` is EVALUATOR-scoped — a member cannot read
 * the rows where they are the evaluatee. So the two things the report needs
 * from the assignment side — the non-self RESPONDENT count (the
 * low-reliability caveat), the QUORUM verdict (M0045) and the weighted
 * FINAL SCORE (which needs the template's frozen section weights) — are
 * computed once, at close, by the privileged worker, and persisted here
 * for the member to read.
 *
 * Deliberately NO per-evaluator data: no evaluator_id, no per-rater
 * is_completed — nothing that reveals WHO responded (which the report path
 * takes pains to hide; see src/lib/reports/status.ts). Only counts + scores.
 *
 * RLS (ENABLE + FORCE):
 *   - super_admin: FOR ALL — the worker writes as super_admin; transversal.
 *   - member: FOR SELECT where evaluatee_id = current_user_id — own report.
 *   - admin: FOR SELECT company-wide via EXISTS on cycles (M0033, recursive
 *     RLS — the subquery is itself tenant-filtered). PRODUCT decision
 *     2026-06-10: the admin downloads evaluatee report PDFs and the
 *     final-scores spreadsheet from the cycle page, so admin reads report
 *     content now. The content is the POST-grouping aggregate (identical to
 *     the evaluatee's view) — evaluator anonymity is untouched. This
 *     reversed the M0028/M0030 "completion status only" stance; see the
 *     M0033 migration header for the rationale. M0037 carves one exception:
 *     the row is hidden from an admin who was one of exactly 2 non-self
 *     raters of that evaluatee (2 × final score − own score = the other
 *     rater's score; docs/ANONYMITY.md §3.13). Fail-closed for everyone
 *     else.
 * Regenerable (the worker upserts on re-run) — no immutability trigger, unlike
 * `responses`.
 *
 * Added by migration M0028. RLS/policies/GRANT live in that migration SQL
 * (Drizzle-invisible), same pattern as every other tenant table.
 */

import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  integer,
  jsonb,
  numeric,
  pgTable,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

import { cycles } from "./cycles";
import { users } from "./users";

export const cycleReportMeta = pgTable(
  "cycle_report_meta",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    cycleId: uuid("cycle_id")
      .notNull()
      .references(() => cycles.id, { onDelete: "cascade" }),
    // RESTRICT mirrors `responses` — a user with report history isn't
    // hard-deleted (soft-delete via is_active); cleanup goes via the cycle
    // (CASCADE above).
    evaluateeId: uuid("evaluatee_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    // Distinct completed ANONYMOUS respondents: everyone but self and the
    // identified `feedback_owner` evaluation of cycles started before
    // M0045 (the column name predates the owner). A feedback owner who
    // answered anonymously is one of them. The low-reliability caveat (<4)
    // adds the identified evaluation at read time
    // (src/lib/reports/aggregate.ts). 0 is valid (nobody responded).
    // NOT the quorum by itself since M0045: see quorum_met.
    nonSelfRespondentCount: integer("non_self_respondent_count").notNull(),
    // Whether this evaluatee has a report at all (M0045, docs/ANONYMITY.md
    // §3.5): the closing grouping's verdict (`minimumMet`), written by the
    // worker. It is not derivable from the count above: when the feedback
    // owner answered among the anonymous evaluators, their own answer does
    // not count toward the floor, so 2 respondents may not be enough. Every
    // reader decides "is there a report" from this column, never from the
    // count. Default false: a row without the verdict releases nothing.
    quorumMet: boolean("quorum_met").notNull().default(false),
    // Weighted final score 0–100 (per-question, section-weight multiplier —
    // template_sections.ts formula). NULL when there's no releasable non-self
    // data. numeric → string in Drizzle; the worker writes/reads convert.
    finalScore: numeric("final_score", { precision: 5, scale: 2 }),
    // Same formula over the self-assessment — the self×others contrast.
    finalScoreSelf: numeric("final_score_self", { precision: 5, scale: 2 }),
    // NON-self bucket composition as displayed (§3.5 "transparência de
    // composição", M0031): [{ slug, label, count }], array order = display
    // order. `slug` matches responses.evaluator_role (receiver or "general");
    // `count` is pooled RESPONDENTS. Composition is metadata, never
    // attribution — it reveals which categories fed a pool, never who said
    // what. Shape mirrors ReportBucketMeta (response-planning.ts), typed
    // structurally here so the schema layer doesn't import from lib.
    buckets: jsonb("buckets")
      .$type<{ slug: string; label: string; count: number }[]>()
      .notNull()
      .default([]),
    computedAt: timestamp("computed_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique("cycle_report_meta_cycle_evaluatee_unique").on(
      table.cycleId,
      table.evaluateeId,
    ),
    check(
      "cycle_report_meta_non_self_count_non_negative",
      sql`${table.nonSelfRespondentCount} >= 0`,
    ),
    check(
      "cycle_report_meta_final_score_range",
      sql`(${table.finalScore} IS NULL OR (${table.finalScore} >= 0 AND ${table.finalScore} <= 100))
          AND (${table.finalScoreSelf} IS NULL OR (${table.finalScoreSelf} >= 0 AND ${table.finalScoreSelf} <= 100))`,
    ),
  ],
);

export type CycleReportMeta = typeof cycleReportMeta.$inferSelect;
export type NewCycleReportMeta = typeof cycleReportMeta.$inferInsert;
