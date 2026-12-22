import { and, count, eq, gt, isNotNull, isNull, sql } from "drizzle-orm";

import { withTenant } from "@/db";
import {
  companies,
  cycleAssignments,
  cycleEvaluatees,
  cycleReportMeta,
  cycles,
  reportReleases,
  users,
} from "@/db/schema";
import { type CompanyContext } from "@/lib/auth/context";
import {
  buildCycleCloseNotice,
  buildFeedbackOwnerNotice,
  sendEmail,
} from "@/lib/email";
import { audit } from "@/lib/logger";

/**
 * Dispatch the close notice (cycle closed, your result comes out on DD/MM)
 * to each EVALUATEE of every closed cycle whose report release is still
 * ahead and who hasn't been told yet (M0041, board item 1a).
 *
 * Picker: status = 'closed' AND close_notice_sent_at IS NULL AND
 * report_release_at > now(). Same two callers and idempotency pattern as
 * the results e-mail (dispatch-results.ts, M0035): the manual close sends
 * at once for its cycle, the daily cron is the backstop. The marker is set
 * after the attempt; partial failures are logged as counts.
 *
 * The same batch tells each FEEDBACK OWNER (M0042) what is waiting for them
 * in Devolutivas: how many people they own, how many of those have a
 * report (the quorum verdict, M0045), the date those people read their
 * own, and that the owner may release each one earlier (M0047). Owner and
 * evaluatee e-mails share the marker and the counts.
 *
 * Cycles without a release date (pre-M0041) never match: their results
 * e-mail goes out at close, as before. Recipients: distinct active
 * evaluatees from cycle_assignments, minus anyone their feedback owner
 * already released (report_releases, M0047): that can only happen when
 * this notice is a retry, and "your result comes out on DD/MM" would
 * contradict the results e-mail they got at the release. Privacy: cycle,
 * company and date only;
 * failures logged as counts, never recipients (CLAUDE.md §7).
 */

export interface CloseNoticeDispatchSummary {
  cycles: number;
  sent: number;
  failed: number;
}

export async function dispatchCycleCloseNotices(
  ctx: CompanyContext,
  trigger: "cron" | "admin_close",
  /** Limit to one cycle (the manual close of that cycle). */
  onlyCycleId?: string,
): Promise<CloseNoticeDispatchSummary> {
  const dueCycles = await withTenant(ctx, (tx) =>
    tx
      .select({
        id: cycles.id,
        name: cycles.name,
        companyName: companies.name,
        releaseAt: cycles.reportReleaseAt,
      })
      .from(cycles)
      .innerJoin(companies, eq(companies.id, cycles.companyId))
      .where(
        and(
          eq(cycles.status, "closed"),
          isNull(cycles.closeNoticeSentAt),
          gt(cycles.reportReleaseAt, sql`now()`),
          onlyCycleId ? eq(cycles.id, onlyCycleId) : undefined,
        ),
      ),
  );

  const summary: CloseNoticeDispatchSummary = { cycles: 0, sent: 0, failed: 0 };
  for (const cycle of dueCycles) {
    if (!cycle.releaseAt) continue; // narrowed by the picker; keeps TS honest
    const evaluatees = await withTenant(ctx, (tx) =>
      tx
        .selectDistinct({ name: users.name, email: users.email })
        .from(cycleAssignments)
        .innerJoin(users, eq(users.id, cycleAssignments.evaluateeId))
        .leftJoin(
          reportReleases,
          and(
            eq(reportReleases.cycleId, cycleAssignments.cycleId),
            eq(reportReleases.evaluateeId, cycleAssignments.evaluateeId),
          ),
        )
        .where(
          and(
            eq(cycleAssignments.cycleId, cycle.id),
            eq(users.isActive, true),
            isNull(reportReleases.id),
          ),
        ),
    );

    const owners = await withTenant(ctx, (tx) =>
      tx
        .select({
          name: users.name,
          email: users.email,
          evaluateeCount: count(cycleEvaluatees.evaluateeId),
          // count() skips NULL: only the evaluatees whose meta row says
          // "there is a report". No meta row = nobody answered = none.
          withReportCount: count(
            sql`CASE WHEN ${cycleReportMeta.quorumMet} THEN 1 END`,
          ),
        })
        .from(cycleEvaluatees)
        .innerJoin(users, eq(users.id, cycleEvaluatees.feedbackOwnerId))
        .leftJoin(
          cycleReportMeta,
          and(
            eq(cycleReportMeta.cycleId, cycleEvaluatees.cycleId),
            eq(cycleReportMeta.evaluateeId, cycleEvaluatees.evaluateeId),
          ),
        )
        .where(
          and(
            eq(cycleEvaluatees.cycleId, cycle.id),
            isNotNull(cycleEvaluatees.feedbackOwnerId),
            eq(users.isActive, true),
          ),
        )
        .groupBy(users.id, users.name, users.email),
    );

    const releaseAt = cycle.releaseAt;
    const sends = await Promise.allSettled([
      ...evaluatees.map((evaluatee) =>
        sendEmail({
          to: evaluatee.email,
          ...buildCycleCloseNotice({
            evaluateeName: evaluatee.name,
            companyName: cycle.companyName,
            cycleName: cycle.name,
            releaseAt,
          }),
        }),
      ),
      ...owners.map((owner) =>
        sendEmail({
          to: owner.email,
          ...buildFeedbackOwnerNotice({
            ownerName: owner.name,
            companyName: cycle.companyName,
            cycleName: cycle.name,
            evaluateeCount: Number(owner.evaluateeCount),
            withReportCount: Number(owner.withReportCount),
            releaseAt,
          }),
        }),
      ),
    ]);
    const sent = sends.filter(
      (result) => result.status === "fulfilled" && result.value.success,
    ).length;
    const failed = sends.length - sent;

    await withTenant(ctx, (tx) =>
      tx
        .update(cycles)
        .set({ closeNoticeSentAt: new Date() })
        .where(eq(cycles.id, cycle.id)),
    );
    console.log(
      `[close-notice] cycle ${cycle.id}: sent=${sent} failed=${failed} of ${sends.length} (${owners.length} feedback owners)`,
    );
    summary.cycles += 1;
    summary.sent += sent;
    summary.failed += failed;
  }

  if (summary.cycles > 0) {
    audit.closeNoticesDispatched({ trigger, ...summary });
  }
  return summary;
}
