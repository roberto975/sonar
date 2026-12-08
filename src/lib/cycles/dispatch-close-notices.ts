import { and, eq, gt, isNull, sql } from "drizzle-orm";

import { withTenant } from "@/db";
import { companies, cycleAssignments, cycles, users } from "@/db/schema";
import { type CompanyContext } from "@/lib/auth/context";
import { buildCycleCloseNotice, sendEmail } from "@/lib/email";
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
 * Cycles without a release date (pre-M0041) never match: their results
 * e-mail goes out at close, as before. Recipients: distinct active
 * evaluatees from cycle_assignments. Privacy: cycle, company and date only;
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
        .where(
          and(eq(cycleAssignments.cycleId, cycle.id), eq(users.isActive, true)),
        ),
    );

    const releaseAt = cycle.releaseAt;
    const sends = await Promise.allSettled(
      evaluatees.map((evaluatee) =>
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
    );
    const sent = sends.filter(
      (result) => result.status === "fulfilled" && result.value.success,
    ).length;
    const failed = evaluatees.length - sent;

    await withTenant(ctx, (tx) =>
      tx
        .update(cycles)
        .set({ closeNoticeSentAt: new Date() })
        .where(eq(cycles.id, cycle.id)),
    );
    console.log(
      `[close-notice] cycle ${cycle.id}: sent=${sent} failed=${failed} of ${evaluatees.length}`,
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
