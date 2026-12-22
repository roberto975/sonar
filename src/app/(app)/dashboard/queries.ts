import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";

import { withTenant } from "@/db";
import {
  cycleAssignments,
  cycleEvaluatees,
  cycleReportMeta,
  cycles,
  reportReleases,
  users,
} from "@/db/schema";
import { type CompanyContext } from "@/lib/auth/context";
import { getReportStatus, type ReportStatus } from "@/lib/reports/status";

/**
 * Sonar — member dashboard queries.
 *
 * All three queries run under `withTenant(ctx, ...)`. Member RLS in
 * cycles (M0014) and cycle_assignments (M0016) already scopes rows by
 * company_id; we never WHERE on company_id explicitly here. The
 * RLS-policy-as-truth pattern is deliberate — duplicating it in app
 * code is one more place to forget.
 *
 * Privacy invariants (see docs/ANONYMITY.md):
 *
 *   - `listEvaluateeReports` MUST NOT join users on evaluator_id. The
 *     evaluatee side of the dashboard sees only counts and statuses,
 *     and the counts are collapsed to a four-state enum via
 *     `getReportStatus()` before leaving this module. Raw
 *     `completedCount` / `totalCount` stay inside the function and
 *     never reach the client bundle.
 *
 *   - `listCompletedForEvaluator` does join users on evaluatee_id —
 *     that name is the evaluator's own history ("I evaluated Carla in
 *     cycle Q2"). The evaluator already knows who they evaluated; the
 *     join here is not a leak.
 *
 *   - We never read from `responses` from this module. The dashboard surfaces assignments and cycle state
 *     only — answer content lives on a separate path (Sprint 3,
 *     `/relatorio/[cycleId]`).
 */

export interface PendingEvaluation {
  assignmentId: string;
  cycleId: string;
  cycleName: string;
  evaluateeId: string;
  evaluateeName: string;
  responseWindowEnd: Date;
  isSelf: boolean;
}

export interface CompletedEvaluation {
  assignmentId: string;
  cycleId: string;
  cycleName: string;
  cycleStatus: "draft" | "active" | "closed";
  cycleCreatedAt: Date;
  evaluateeName: string;
  completedAt: Date;
  isSelf: boolean;
}

export interface MyReport {
  cycleId: string;
  cycleName: string;
  cycleStatus: "draft" | "active" | "closed";
  status: ReportStatus;
  /** When the report reaches this person (M0041); null = at close. */
  releaseAt: Date | null;
}

/**
 * Open assignments the user has to respond to. Filters to active
 * cycles whose response window is currently open — assignments in
 * drafts (impossible by RLS today) or in closed cycles fall off.
 *
 * Ordered by `responseWindowEnd ASC` so the closest deadline floats
 * to the top. No LIMIT: V1 won't see a single evaluator with more
 * than a handful of pending rows; if that changes we paginate.
 */
export async function listPendingForEvaluator(
  ctx: CompanyContext,
  userId: string,
): Promise<PendingEvaluation[]> {
  return withTenant(ctx, async (tx) => {
    const rows = await tx
      .select({
        assignmentId: cycleAssignments.id,
        cycleId: cycles.id,
        cycleName: cycles.name,
        evaluateeId: cycleAssignments.evaluateeId,
        evaluateeName: users.name,
        responseWindowEnd: cycles.responseWindowEnd,
        evaluatorId: cycleAssignments.evaluatorId,
      })
      .from(cycleAssignments)
      .innerJoin(cycles, eq(cycles.id, cycleAssignments.cycleId))
      .innerJoin(users, eq(users.id, cycleAssignments.evaluateeId))
      .where(
        and(
          eq(cycleAssignments.evaluatorId, userId),
          eq(cycleAssignments.isCompleted, false),
          eq(cycles.status, "active"),
          sql`now() BETWEEN ${cycles.responseWindowStart} AND ${cycles.responseWindowEnd}`,
        ),
      )
      .orderBy(cycles.responseWindowEnd);
    return rows.map((row) => ({
      assignmentId: row.assignmentId,
      cycleId: row.cycleId,
      cycleName: row.cycleName,
      evaluateeId: row.evaluateeId,
      evaluateeName: row.evaluateeName,
      responseWindowEnd: row.responseWindowEnd,
      isSelf: row.evaluatorId === row.evaluateeId,
    }));
  });
}

/**
 * Assignments the evaluator has already submitted. Joined on the
 * evaluatee — the evaluator knows who they answered about, so showing
 * "you completed: Carla" is context, not a leak.
 *
 * Capped at 20 — enough for the first months of usage; pagination is
 * V1.1 work. Closed cycles are included (history doesn't disappear
 * because the window closed).
 */
export async function listCompletedForEvaluator(
  ctx: CompanyContext,
  userId: string,
  limit = 20,
): Promise<CompletedEvaluation[]> {
  return withTenant(ctx, async (tx) => {
    const rows = await tx
      .select({
        assignmentId: cycleAssignments.id,
        cycleId: cycles.id,
        cycleName: cycles.name,
        cycleStatus: cycles.status,
        cycleCreatedAt: cycles.createdAt,
        evaluateeName: users.name,
        completedAt: cycleAssignments.completedAt,
        evaluatorId: cycleAssignments.evaluatorId,
        evaluateeId: cycleAssignments.evaluateeId,
      })
      .from(cycleAssignments)
      .innerJoin(cycles, eq(cycles.id, cycleAssignments.cycleId))
      .innerJoin(users, eq(users.id, cycleAssignments.evaluateeId))
      .where(
        and(
          eq(cycleAssignments.evaluatorId, userId),
          eq(cycleAssignments.isCompleted, true),
        ),
      )
      .orderBy(desc(cycleAssignments.completedAt))
      .limit(limit);
    return rows
      .filter((r): r is typeof r & { completedAt: Date } => r.completedAt !== null)
      .map((row) => ({
        assignmentId: row.assignmentId,
        cycleId: row.cycleId,
        cycleName: row.cycleName,
        cycleStatus: row.cycleStatus as "draft" | "active" | "closed",
        cycleCreatedAt: row.cycleCreatedAt,
        evaluateeName: row.evaluateeName,
        completedAt: row.completedAt,
        isSelf: row.evaluatorId === row.evaluateeId,
      }));
  });
}

/**
 * Cycles where the user is an evaluatee, with the qualitative report
 * status derived per-cycle. Aggregates over cycle_assignments by
 * cycleId; `completed`/`total` never leave this function (they go
 * into `getReportStatus` and the enum is returned).
 *
 * The count behind the status is the ANONYMOUS respondents the worker
 * stored at close (cycle_report_meta.non_self_respondent_count): the
 * self-assessment and the feedback owner's identified evaluation never
 * count toward the quorum (docs/ANONYMITY.md §3.5, §3.16).
 *
 * Ordered by activation date (most-recent first), falling back to
 * created_at for drafts (which a member shouldn't see anyway, but
 * the ORDER is stable either way).
 */
export async function listEvaluateeReports(
  ctx: CompanyContext,
  userId: string,
): Promise<MyReport[]> {
  return withTenant(ctx, async (tx) => {
    // Reads cycle_report_meta (member reads own evaluatee rows), NOT
    // cycle_assignments — member RLS there is evaluator-scoped, so a member
    // can't read the rows where they are the evaluatee (the count would read
    // as 0). Meta exists only for CLOSED cycles (the worker writes it at
    // close), so this lists exactly the cycles that actually have a report —
    // an active cycle has no report to show yet.
    const rows = await tx
      .select({
        cycleId: cycles.id,
        cycleName: cycles.name,
        cycleStatus: cycles.status,
        releaseAt: cycles.reportReleaseAt,
        activatedAt: cycles.activatedAt,
        quorumMet: cycleReportMeta.quorumMet,
        earlyReleaseId: reportReleases.id,
      })
      .from(cycleReportMeta)
      .innerJoin(cycles, eq(cycles.id, cycleReportMeta.cycleId))
      .leftJoin(
        reportReleases,
        and(
          eq(reportReleases.cycleId, cycleReportMeta.cycleId),
          eq(reportReleases.evaluateeId, cycleReportMeta.evaluateeId),
        ),
      )
      .where(eq(cycleReportMeta.evaluateeId, userId));

    // Before the release RLS hides the meta row (M0041), so a closed cycle
    // still ahead of its date comes from cycle_evaluatees instead: the
    // person was evaluated there. Without an early release the date is all
    // there is to show. With one (M0047) and still no meta row above,
    // nobody answered about the person: the release was of the "no report"
    // notice, and the status below says so.
    const scheduled = await tx
      .select({
        cycleId: cycles.id,
        cycleName: cycles.name,
        releaseAt: cycles.reportReleaseAt,
        activatedAt: cycles.activatedAt,
        earlyReleaseId: reportReleases.id,
      })
      .from(cycleEvaluatees)
      .innerJoin(cycles, eq(cycles.id, cycleEvaluatees.cycleId))
      .leftJoin(
        reportReleases,
        and(
          eq(reportReleases.cycleId, cycleEvaluatees.cycleId),
          eq(reportReleases.evaluateeId, cycleEvaluatees.evaluateeId),
        ),
      )
      .where(
        and(
          eq(cycleEvaluatees.evaluateeId, userId),
          eq(cycles.status, "closed"),
          sql`${cycles.reportReleaseAt} > now()`,
        ),
      );

    const now = new Date();
    const reports: (MyReport & { activatedAt: Date | null })[] = rows.map(
      (row) => {
        const status = row.cycleStatus as "draft" | "active" | "closed";
        return {
          cycleId: row.cycleId,
          cycleName: row.cycleName,
          cycleStatus: status,
          releaseAt: row.releaseAt,
          activatedAt: row.activatedAt,
          status: getReportStatus(status, row.quorumMet, {
            releaseAt: row.releaseAt,
            releasedEarly: row.earlyReleaseId !== null,
            now,
          }),
        };
      },
    );
    const listed = new Set(reports.map((r) => r.cycleId));
    for (const row of scheduled) {
      if (listed.has(row.cycleId)) continue;
      reports.push({
        cycleId: row.cycleId,
        cycleName: row.cycleName,
        cycleStatus: "closed",
        releaseAt: row.releaseAt,
        activatedAt: row.activatedAt,
        // No meta row → no verdict → false, as everywhere (status.ts).
        status: getReportStatus("closed", false, {
          releaseAt: row.releaseAt,
          releasedEarly: row.earlyReleaseId !== null,
          now,
        }),
      });
    }
    // Most recently activated first.
    reports.sort(
      (a, b) => (b.activatedAt?.getTime() ?? 0) - (a.activatedAt?.getTime() ?? 0),
    );
    return reports.map((report) => ({
      cycleId: report.cycleId,
      cycleName: report.cycleName,
      cycleStatus: report.cycleStatus,
      status: report.status,
      releaseAt: report.releaseAt,
    }));
  });
}

export interface FeedbackDuty {
  cycleId: string;
  cycleName: string;
  evaluateeId: string;
  evaluateeName: string;
  /** Frozen at activation (M0040). */
  jobTitle: string | null;
  /** When the evaluatee starts reading their own report (M0041). */
  releaseAt: Date | null;
  /** When this owner released the evaluatee before that date (M0047). */
  earlyReleasedAt: Date | null;
  /** Owner's view: no release gate (they prepare the feedback first). */
  status: ReportStatus;
}

/**
 * The people `userId` is the feedback owner of (M0042), in active and
 * closed cycles, most recent first. The owner reads the report from the
 * close on: RLS (responses/cycle_report_meta feedback-owner policies, or
 * the admin company policy) lets them, and the status here is computed
 * without the evaluatee's release date. `earlyReleasedAt` says whether the
 * owner already released that person before the date (M0047).
 */
export async function listFeedbackDuties(
  ctx: CompanyContext,
  userId: string,
): Promise<FeedbackDuty[]> {
  return withTenant(ctx, async (tx) => {
    const rows = await tx
      .select({
        cycleId: cycles.id,
        cycleName: cycles.name,
        cycleStatus: cycles.status,
        releaseAt: cycles.reportReleaseAt,
        evaluateeId: cycleEvaluatees.evaluateeId,
        evaluateeName: users.name,
        jobTitle: cycleEvaluatees.jobTitle,
        quorumMet: cycleReportMeta.quorumMet,
        earlyReleasedAt: reportReleases.releasedAt,
      })
      .from(cycleEvaluatees)
      .innerJoin(cycles, eq(cycles.id, cycleEvaluatees.cycleId))
      .innerJoin(users, eq(users.id, cycleEvaluatees.evaluateeId))
      .leftJoin(
        cycleReportMeta,
        and(
          eq(cycleReportMeta.cycleId, cycleEvaluatees.cycleId),
          eq(cycleReportMeta.evaluateeId, cycleEvaluatees.evaluateeId),
        ),
      )
      .leftJoin(
        reportReleases,
        and(
          eq(reportReleases.cycleId, cycleEvaluatees.cycleId),
          eq(reportReleases.evaluateeId, cycleEvaluatees.evaluateeId),
        ),
      )
      .where(
        and(
          eq(cycleEvaluatees.feedbackOwnerId, userId),
          inArray(cycles.status, ["active", "closed"]),
        ),
      )
      .orderBy(
        sql`${cycles.activatedAt} DESC NULLS LAST`,
        asc(users.name),
      );
    return rows.map((row) => ({
      cycleId: row.cycleId,
      cycleName: row.cycleName,
      evaluateeId: row.evaluateeId,
      evaluateeName: row.evaluateeName,
      jobTitle: row.jobTitle,
      releaseAt: row.releaseAt,
      earlyReleasedAt: row.earlyReleasedAt,
      status: getReportStatus(
        row.cycleStatus as "draft" | "active" | "closed",
        row.quorumMet ?? false,
      ),
    }));
  });
}
