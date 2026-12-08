import { and, eq, isNull, lte, or, sql } from "drizzle-orm";

import { withTenant } from "@/db";
import {
  companies,
  cycleAssignments,
  cycleReportMeta,
  cycles,
  users,
} from "@/db/schema";
import { type CompanyContext } from "@/lib/auth/context";
import { buildCycleResults, sendEmail } from "@/lib/email";
import { audit } from "@/lib/logger";
import { getReportStatus } from "@/lib/reports/status";

/**
 * Dispatch the cycle-results email to each EVALUATEE of every closed cycle
 * that hasn't been notified yet (PRODUCT.md §3.10; decision 2026-06-12).
 *
 * Picker: status = 'closed' AND results_notified_at IS NULL (M0035) AND the
 * report is released (report_release_at NULL or past, M0041): with a
 * release date, the e-mail goes out on that day, from the daily cron, and
 * the close only sends the close notice (dispatch-close-notices.ts). Both
 * close paths call this — the manual close right after draining the buffer
 * (immediate delivery), the daily cron right after its own close+shuffle
 * pass (and as the retry/backstop for any manual dispatch that crashed).
 * The marker is set after the attempt; partial send failures are logged as
 * counts and not retried per-recipient — same philosophy as invitations.
 *
 * Variant per evaluatee, decided by the SAME single source the report
 * screen uses (getReportStatus over cycle_report_meta's non-self
 * respondent count, §3.5 quorum ≥2):
 *   - available   → "seus resultados estão disponíveis".
 *   - unavailable → honest no-quorum message (cycle closed, no report —
 *     anonymity floor, by design). A missing meta row means nobody's
 *     answers survived the shuffle → count 0 → same honest variant.
 *
 * Recipients: DISTINCT active evaluatees from cycle_assignments. An
 * evaluatee still pending onboarding receives it too — their report (or
 * its absence) exists regardless, and the CTA lands on /login, from where
 * the earlier onboarding email completes the path. Privacy: the email
 * carries cycle + company names only — never who responded, never counts
 * (a respondent tally invites social cross-referencing), never content.
 * Failures are logged per cycle as counts, NOT recipients (CLAUDE.md §7).
 */

export interface ResultsDispatchSummary {
  cycles: number;
  sent: number;
  failed: number;
}

export async function dispatchCycleResults(
  ctx: CompanyContext,
  trigger: "cron" | "admin_close",
  /** Limit to one cycle (the manual close of that cycle). */
  onlyCycleId?: string,
): Promise<ResultsDispatchSummary> {
  const dueCycles = await withTenant(ctx, (tx) =>
    tx
      .select({
        id: cycles.id,
        name: cycles.name,
        companyName: companies.name,
      })
      .from(cycles)
      .innerJoin(companies, eq(companies.id, cycles.companyId))
      .where(
        and(
          eq(cycles.status, "closed"),
          isNull(cycles.resultsNotifiedAt),
          or(
            isNull(cycles.reportReleaseAt),
            lte(cycles.reportReleaseAt, sql`now()`),
          ),
          onlyCycleId ? eq(cycles.id, onlyCycleId) : undefined,
        ),
      ),
  );

  const summary: ResultsDispatchSummary = { cycles: 0, sent: 0, failed: 0 };
  if (dueCycles.length === 0) return summary;

  for (const cycle of dueCycles) {
    const evaluatees = await withTenant(ctx, (tx) =>
      tx
        .selectDistinct({
          evaluateeId: cycleAssignments.evaluateeId,
          name: users.name,
          email: users.email,
          nonSelfRespondentCount: cycleReportMeta.nonSelfRespondentCount,
        })
        .from(cycleAssignments)
        .innerJoin(users, eq(users.id, cycleAssignments.evaluateeId))
        .leftJoin(
          cycleReportMeta,
          and(
            eq(cycleReportMeta.cycleId, cycleAssignments.cycleId),
            eq(cycleReportMeta.evaluateeId, cycleAssignments.evaluateeId),
          ),
        )
        .where(
          and(
            eq(cycleAssignments.cycleId, cycle.id),
            eq(users.isActive, true),
          ),
        ),
    );

    // External IO outside any transaction. Per-recipient isolation via
    // allSettled: one bounced address never blocks the rest.
    const sends = await Promise.allSettled(
      evaluatees.map((evaluatee) => {
        const hasReport =
          getReportStatus("closed", evaluatee.nonSelfRespondentCount ?? 0) ===
          "available";
        const message = buildCycleResults({
          evaluateeName: evaluatee.name,
          companyName: cycle.companyName,
          cycleName: cycle.name,
          hasReport,
        });
        return sendEmail({ to: evaluatee.email, ...message });
      }),
    );

    let sent = 0;
    for (const result of sends) {
      if (result.status === "fulfilled" && result.value.success) sent += 1;
    }
    const failed = evaluatees.length - sent;

    // Mark attempted regardless of partial failures (header rationale).
    await withTenant(ctx, (tx) =>
      tx
        .update(cycles)
        .set({ resultsNotifiedAt: new Date() })
        .where(eq(cycles.id, cycle.id)),
    );

    // Counts only — never recipients (§3.7).
    console.log(
      `[results] cycle ${cycle.id}: sent=${sent} failed=${failed} of ${evaluatees.length}`,
    );
    summary.cycles += 1;
    summary.sent += sent;
    summary.failed += failed;
  }

  // §3.11 external trail: the results batch left the building (counts only).
  audit.resultsDispatched({
    trigger,
    cycles: summary.cycles,
    sent: summary.sent,
    failed: summary.failed,
  });

  return summary;
}
