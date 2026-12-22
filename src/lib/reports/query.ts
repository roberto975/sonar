/**
 * Sonar — report data query. PRIVACY-RELEVANT (docs/ANONYMITY.md §3.5, §3.9).
 *
 * The bridge between the DB and the pure aggregation (`aggregateReport`): for
 * one (cycle, evaluatee) it assembles the `AggregationInput` and returns the
 * rendered `ReportData` + cycle header + availability status + final score.
 * Runs entirely under the caller's tenant context — every table it reads is
 * member-readable by RLS (the evaluatee reads their OWN report):
 *   - `cycles` (member: active/closed in company),
 *   - `cycle_report_meta` (member: own-evaluatee row) — the non-self respondent
 *      count, the quorum verdict + the weighted final score, computed by the
 *      worker at close
 *      because the member CANNOT read them from `cycle_assignments` (member RLS
 *      there is evaluator-scoped),
 *   - `responses` (member: rows where they are the evaluatee),
 *   - `cycle_snapshot_sections` / `_questions` (member: active/closed cycle),
 *   - `report_releases` (member: the row about themself, M0047).
 * No `cycle_assignments` read, no privilege escalation, no SECURITY DEFINER.
 *
 * Section/question means come straight from `responses` (which the member can
 * read), grouped by the post-grouping slug. Bucket display labels are NOT
 * reconstructed at read time — the worker persisted the composition to
 * `cycle_report_meta.buckets` at close (M0031, same simulateGrouping run that
 * stamped the slugs), so the §3.5 grouping is never recomputed here.
 *
 * Every report reader comes through here (the evaluatee's page and PDF, the
 * admin's PDF), so this is where the self-comment rule is applied
 * (selfCommentsVisible, M0038): the self comment is included when the cycle
 * disclosed it or when the reader is the evaluatee.
 */

import { and, eq, inArray } from "drizzle-orm";

import { withTenant } from "@/db";
import {
  cycleEvaluatees,
  cycleReportMeta,
  cycleSnapshotQuestions,
  cycleSnapshotSections,
  cycles,
  responses,
} from "@/db/schema";
import { type ReportBucketMeta } from "@/lib/anonymity/response-planning";
import { type CompanyContext } from "@/lib/auth/context";
import {
  toSectionCommentMode,
  type SectionCommentMode,
} from "@/lib/evaluations/section-comments";

import { aggregateReport, type ReportData } from "./aggregate";
import { findEarlyRelease } from "./early-release";
import { selfCommentsVisible } from "./self-comment-access";
import {
  getReportStatus,
  type CycleStatusForReport,
  type ReportStatus,
} from "./status";

export interface ReportCycleMeta {
  id: string;
  name: string;
  description: string | null;
  status: CycleStatusForReport;
  evaluationPeriodStart: Date;
  evaluationPeriodEnd: Date;
  responseWindowStart: Date;
  responseWindowEnd: Date;
  /** When the cycle closed. Null only while not closed. */
  closedAt: Date | null;
  commentsRequired: boolean;
  /** The comment at the end of each section (M0046). */
  sectionComments: SectionCommentMode;
  /** Respondents were told the self-assessment is identified (M0038). */
  selfAssessmentDisclosed: boolean;
  /** When the evaluatee starts reading the report (M0041); null = at close. */
  reportReleaseAt: Date | null;
  /** Frozen scale name (M0026). NULL only while draft. */
  scaleName: string | null;
  /** Frozen Likert labels (index 0 → score 1 … 4 → score 5). NULL only while
   *  draft — always present once active/closed. */
  scaleLabels: string[] | null;
}

export interface ReportFinalScore {
  /** Weighted final score over non-self raters, 0–100 (null if no data). */
  evaluators: number | null;
  /** Same formula over the self-assessment — the contrast. */
  self: number | null;
}

export interface ReportView {
  cycle: ReportCycleMeta;
  status: ReportStatus;
  /** Aggregated report. Null unless the cycle is closed with quorum. */
  data: ReportData | null;
  /** Headline final score (from cycle_report_meta). Null unless available. */
  finalScore: ReportFinalScore | null;
  /** Non-self bucket composition persisted at close (M0031), display order.
   *  Empty for cycles finalized before M0031 — the UI hides the banner. */
  buckets: ReportBucketMeta[];
  /** The evaluatee's job title frozen at activation (cycle_evaluatees,
   *  M0040); null when none or the cycle predates M0040. */
  evaluateeJobTitle: string | null;
  /** When the feedback owner released this evaluatee before the cycle's
   *  date (report_releases, M0047); null when they did not. */
  earlyReleasedAt: Date | null;
}

/** numeric column → number, preserving null. Drizzle returns numeric as string. */
function toScore(value: string | null): number | null {
  return value === null ? null : Number(value);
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
        name: cycles.name,
        description: cycles.description,
        status: cycles.status,
        evaluationPeriodStart: cycles.evaluationPeriodStart,
        evaluationPeriodEnd: cycles.evaluationPeriodEnd,
        responseWindowStart: cycles.responseWindowStart,
        responseWindowEnd: cycles.responseWindowEnd,
        closedAt: cycles.closedAt,
        commentsRequired: cycles.commentsRequired,
        sectionComments: cycles.sectionComments,
        selfAssessmentDisclosed: cycles.selfAssessmentDisclosed,
        reportReleaseAt: cycles.reportReleaseAt,
        scaleName: cycles.scaleName,
        scaleLabels: cycles.scaleLabels,
      })
      .from(cycles)
      .where(eq(cycles.id, cycleId))
      .limit(1);

    if (!cycleRow) return null;

    const [evaluateeRow] = await tx
      .select({ jobTitle: cycleEvaluatees.jobTitle })
      .from(cycleEvaluatees)
      .where(
        and(
          eq(cycleEvaluatees.cycleId, cycleId),
          eq(cycleEvaluatees.evaluateeId, evaluateeId),
        ),
      )
      .limit(1);
    const evaluateeJobTitle = evaluateeRow?.jobTitle ?? null;

    const cycle: ReportCycleMeta = {
      id: cycleRow.id,
      name: cycleRow.name,
      description: cycleRow.description,
      status: cycleRow.status as CycleStatusForReport,
      evaluationPeriodStart: cycleRow.evaluationPeriodStart,
      evaluationPeriodEnd: cycleRow.evaluationPeriodEnd,
      responseWindowStart: cycleRow.responseWindowStart,
      responseWindowEnd: cycleRow.responseWindowEnd,
      closedAt: cycleRow.closedAt,
      commentsRequired: cycleRow.commentsRequired,
      sectionComments: toSectionCommentMode(cycleRow.sectionComments),
      selfAssessmentDisclosed: cycleRow.selfAssessmentDisclosed,
      reportReleaseAt: cycleRow.reportReleaseAt,
      scaleName: cycleRow.scaleName,
      scaleLabels: cycleRow.scaleLabels,
    };

    // The aggregates the worker persisted at close. No row → not finalized
    // (nobody responded, or a manual close hasn't been drained yet) → count 0
    // and no quorum verdict.
    const [meta] = await tx
      .select({
        nonSelfRespondentCount: cycleReportMeta.nonSelfRespondentCount,
        quorumMet: cycleReportMeta.quorumMet,
        finalScore: cycleReportMeta.finalScore,
        finalScoreSelf: cycleReportMeta.finalScoreSelf,
        buckets: cycleReportMeta.buckets,
      })
      .from(cycleReportMeta)
      .where(
        and(
          eq(cycleReportMeta.cycleId, cycleId),
          eq(cycleReportMeta.evaluateeId, evaluateeId),
        ),
      )
      .limit(1);

    const nonSelfRespondentCount = meta?.nonSelfRespondentCount ?? 0;
    // The release gates only the evaluatee reading their own report: the
    // cycle's date (M0041) or the feedback owner's early release (M0047).
    // RLS gates the same rows, so before the release the meta above came
    // back empty and there is no verdict: "scheduled" must win.
    const earlyReleasedAt = await findEarlyRelease(tx, cycleId, evaluateeId);
    const readerIsEvaluatee = ctx.userId === evaluateeId;
    const status = getReportStatus(
      cycle.status,
      meta?.quorumMet ?? false,
      readerIsEvaluatee
        ? {
            releaseAt: cycle.reportReleaseAt,
            releasedEarly: earlyReleasedAt !== null,
            now: new Date(),
          }
        : undefined,
    );
    if (status !== "available") {
      return {
        cycle,
        status,
        data: null,
        finalScore: null,
        buckets: [],
        evaluateeJobTitle,
        earlyReleasedAt,
      };
    }

    const buckets: ReportBucketMeta[] = meta?.buckets ?? [];

    const finalScore: ReportFinalScore = {
      evaluators: toScore(meta?.finalScore ?? null),
      self: toScore(meta?.finalScoreSelf ?? null),
    };

    const storedRows = await tx
      .select({
        snapshotQuestionId: responses.snapshotQuestionId,
        snapshotSectionId: responses.snapshotSectionId,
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

    // A stored row is a question answer or a section comment (M0046,
    // responses.ts). The numbers of the report come from the question
    // answers only; the section comments are text shown at the end of
    // their section, under the same rules as a question's comments.
    const sectionComments = storedRows.flatMap((row) =>
      row.snapshotSectionId !== null && row.comment !== null
        ? [
            {
              snapshotSectionId: row.snapshotSectionId,
              evaluatorRole: row.evaluatorRole,
              comment: row.comment,
            },
          ]
        : [],
    );
    const responseRows = storedRows.flatMap((row) =>
      row.snapshotQuestionId !== null && row.score !== null
        ? [
            {
              snapshotQuestionId: row.snapshotQuestionId,
              evaluatorRole: row.evaluatorRole,
              score: row.score,
              comment: row.comment,
            },
          ]
        : [],
    );

    // Sections/questions scoped to what this evaluatee was actually asked,
    // derived from the answered snapshot questions (their template). Guards the
    // closed-but-not-yet-shuffled window: no responses → empty report data and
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
            description: cycleSnapshotQuestions.description,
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
        description: q.description,
        position: q.displayOrder,
      })),
      responses: responseRows,
      sectionComments,
      // Display meta for the per-bucket series + comment labels — straight
      // from the persisted composition (array order = display order).
      buckets: buckets.map((b, index) => ({
        slug: b.slug,
        label: b.label,
        position: index,
      })),
      nonSelfRespondentCount,
      includeSelfComments: selfCommentsVisible({
        disclosed: cycle.selfAssessmentDisclosed,
        readerIsEvaluatee,
      }),
    });

    return {
      cycle,
      status,
      data,
      finalScore,
      buckets,
      evaluateeJobTitle,
      earlyReleasedAt,
    };
  });
}
