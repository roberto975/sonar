/**
 * Sonar — report data query. PRIVACY-RELEVANT (docs/ANONYMITY.md §3.5, §3.9).
 *
 * The bridge between the DB and the pure aggregation (`aggregateReport`): for
 * one (cycle, evaluatee) it assembles the `AggregationInput` and returns the
 * rendered `ReportData` plus the cycle header + availability status. Runs
 * entirely under the caller's tenant context — every table it reads is
 * member-readable by RLS (the evaluatee reads their OWN report):
 *   - `cycles` (member: active/closed in company),
 *   - `cycle_assignments` (member: own-evaluatee rows — for the respondent
 *      counts that drive the §3.5 quorum + the grouping reconstruction),
 *   - `evaluator_role_categories` (reports read display_name live),
 *   - `responses` (member: rows where they are the evaluatee),
 *   - `cycle_snapshot_sections` / `_questions` (member: active/closed cycle).
 * No privilege escalation, no SECURITY DEFINER.
 *
 * Two things worth calling out:
 *
 *   1. NON-SELF QUORUM. The §3.5 floor counts NON-self respondents only, so
 *      `getReportStatus` is fed `nonSelfRespondentCount` (self excluded), not
 *      the raw completed-assignment count. A report is released only when the
 *      cycle is closed AND ≥2 non-self responded.
 *
 *   2. LABEL RECONSTRUCTION. `responses.evaluator_role` stores the post-
 *      grouping RECEIVER slug, never the composition label ("Líderes +
 *      Gestores"). We rebuild the labels by re-running `simulateGrouping` over
 *      the SAME final respondent counts the closing shuffle used (decision
 *      2026-06-09: grouping is finalized once at close, so this recomputation
 *      is guaranteed to match the stored slugs). See ./buckets.
 */

import { and, eq, inArray, sql } from "drizzle-orm";

import { withTenant } from "@/db";
import {
  cycleAssignments,
  cycleSnapshotQuestions,
  cycleSnapshotSections,
  cycles,
  evaluatorRoleCategories,
  responses,
} from "@/db/schema";
import { type CompanyContext } from "@/lib/auth/context";
import { simulateGrouping, type CategoryMeta } from "@/lib/anonymity/grouping";

import { aggregateReport, type ReportData } from "./aggregate";
import { bucketMetasFromGrouping } from "./buckets";
import {
  getReportStatus,
  type CycleStatusForReport,
  type ReportStatus,
} from "./status";

const SELF_SLUG = "self";

export interface ReportCycleMeta {
  id: string;
  name: string;
  description: string | null;
  status: CycleStatusForReport;
  evaluationPeriodStart: Date;
  evaluationPeriodEnd: Date;
  /** Frozen Likert labels (index 0 → score 1 … 4 → score 5). NULL only while
   *  draft — always present once active/closed. */
  scaleLabels: string[] | null;
}

export interface ReportView {
  cycle: ReportCycleMeta;
  status: ReportStatus;
  /** Aggregated report. Null when the cycle isn't closed yet (no responses
   *  exist) or quorum failed — the page renders the status message instead. */
  data: ReportData | null;
}

/**
 * Assemble the report for one evaluatee. Returns null only when the cycle
 * doesn't exist / isn't visible to the caller. When the cycle exists but isn't
 * releasable (not closed, or quorum failed), returns the status with
 * `data: null` so the page can render the right message.
 */
export async function getEvaluateeReport(
  ctx: CompanyContext,
  cycleId: string,
  evaluateeId: string,
): Promise<ReportView | null> {
  return withTenant(ctx, async (tx) => {
    const [cycleRow] = await tx
      .select({
        id: cycles.id,
        companyId: cycles.companyId,
        name: cycles.name,
        description: cycles.description,
        status: cycles.status,
        evaluationPeriodStart: cycles.evaluationPeriodStart,
        evaluationPeriodEnd: cycles.evaluationPeriodEnd,
        scaleLabels: cycles.scaleLabels,
      })
      .from(cycles)
      .where(eq(cycles.id, cycleId))
      .limit(1);

    if (!cycleRow) return null;

    const cycle: ReportCycleMeta = {
      id: cycleRow.id,
      name: cycleRow.name,
      description: cycleRow.description,
      status: cycleRow.status as CycleStatusForReport,
      evaluationPeriodStart: cycleRow.evaluationPeriodStart,
      evaluationPeriodEnd: cycleRow.evaluationPeriodEnd,
      scaleLabels: cycleRow.scaleLabels,
    };

    // Company categories (for self-detection, the §3.5 grouping, and labels).
    const categories: CategoryMeta[] = await tx
      .select({
        id: evaluatorRoleCategories.id,
        slug: evaluatorRoleCategories.slug,
        displayName: evaluatorRoleCategories.displayName,
        hierarchyLevel: evaluatorRoleCategories.hierarchyLevel,
      })
      .from(evaluatorRoleCategories)
      .where(eq(evaluatorRoleCategories.companyId, cycleRow.companyId));

    // Completed respondents per category for this evaluatee — the same basis
    // the closing shuffle used. One row per respondent (not per answer).
    const countRows = await tx
      .select({
        categoryId: cycleAssignments.evaluatorRoleCategoryId,
        n: sql<number>`count(*)::int`,
      })
      .from(cycleAssignments)
      .where(
        and(
          eq(cycleAssignments.cycleId, cycleId),
          eq(cycleAssignments.evaluateeId, evaluateeId),
          eq(cycleAssignments.isCompleted, true),
        ),
      )
      .groupBy(cycleAssignments.evaluatorRoleCategoryId);

    const completedCountsByCategoryId: Record<string, number> = {};
    for (const row of countRows) {
      completedCountsByCategoryId[row.categoryId] = Number(row.n);
    }

    const selfCategoryId = categories.find((c) => c.slug === SELF_SLUG)?.id;
    const hasSelfAssessment = selfCategoryId
      ? (completedCountsByCategoryId[selfCategoryId] ?? 0) > 0
      : false;
    // §3.5 quorum is NON-self: self never substitutes for a real respondent.
    const nonSelfRespondentCount = categories
      .filter((c) => c.slug !== SELF_SLUG)
      .reduce((sum, c) => sum + (completedCountsByCategoryId[c.id] ?? 0), 0);

    const status = getReportStatus(cycle.status, nonSelfRespondentCount);
    if (status !== "available") return { cycle, status, data: null };

    // Rebuild the bucket labels from the SAME counts the worker grouped on.
    const grouping = simulateGrouping({
      countsByCategoryId: completedCountsByCategoryId,
      categories,
      hasSelfAssessment,
    });
    const categoriesById = new Map(
      categories.map((c) => [
        c.id,
        { slug: c.slug, hierarchyLevel: c.hierarchyLevel },
      ]),
    );
    const buckets = bucketMetasFromGrouping(grouping, categoriesById);

    const responseRows = await tx
      .select({
        snapshotQuestionId: responses.snapshotQuestionId,
        evaluatorRole: responses.evaluatorRole,
        score: responses.score,
        comment: responses.comment,
      })
      .from(responses)
      .where(
        and(
          eq(responses.cycleId, cycleId),
          eq(responses.evaluateeId, evaluateeId),
        ),
      );

    // Sections/questions are scoped to what this evaluatee was actually asked,
    // derived from the answered snapshot questions (their template). Guards the
    // closed-but-not-yet-shuffled window: no responses → empty report data, and
    // the page falls back to the unavailability message via hasAnyNonSelf.
    const questionIds = [
      ...new Set(responseRows.map((r) => r.snapshotQuestionId)),
    ];
    const questionRows = questionIds.length
      ? await tx
          .select({
            id: cycleSnapshotQuestions.id,
            snapshotSectionId: cycleSnapshotQuestions.snapshotSectionId,
            text: cycleSnapshotQuestions.text,
            displayOrder: cycleSnapshotQuestions.displayOrder,
          })
          .from(cycleSnapshotQuestions)
          .where(inArray(cycleSnapshotQuestions.id, questionIds))
      : [];

    const sectionIds = [
      ...new Set(questionRows.map((q) => q.snapshotSectionId)),
    ];
    const sectionRows = sectionIds.length
      ? await tx
          .select({
            id: cycleSnapshotSections.id,
            name: cycleSnapshotSections.name,
            displayOrder: cycleSnapshotSections.displayOrder,
          })
          .from(cycleSnapshotSections)
          .where(inArray(cycleSnapshotSections.id, sectionIds))
      : [];

    const data: ReportData = aggregateReport({
      sections: sectionRows.map((s) => ({
        id: s.id,
        name: s.name,
        position: s.displayOrder,
      })),
      questions: questionRows.map((q) => ({
        id: q.id,
        sectionId: q.snapshotSectionId,
        text: q.text,
        position: q.displayOrder,
      })),
      responses: responseRows,
      buckets,
      nonSelfRespondentCount,
    });

    return { cycle, status, data };
  });
}
