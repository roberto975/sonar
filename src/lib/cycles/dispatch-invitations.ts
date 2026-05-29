import { eq, sql } from "drizzle-orm";

import { withTenant } from "@/db";
import {
  companies,
  cycleAssignments,
  cycles,
  users,
} from "@/db/schema";
import { type CompanyContext } from "@/lib/auth/context";
import { buildCycleInvitation, sendEmail } from "@/lib/email";

/**
 * Dispatch cycle-invitation emails for a freshly-activated cycle.
 *
 * Called from two paths:
 *
 *   1. Manual activation — `/admin/ciclos` actions.activateCycle()
 *      invokes this AFTER the activation transaction commits. External
 *      IO is deliberately outside the transaction: Resend latency can
 *      hold a Postgres connection open for seconds; and a failed send
 *      cannot be rolled back anyway.
 *
 *   2. Cron activation (Sprint 2 follow-up) — when the
 *      `/api/cron/daily` route lands, it will call this for every
 *      cycle the cron just flipped from draft → active.
 *
 * Recipient set: DISTINCT evaluator_id from cycle_assignments for the
 * cycle. This naturally covers self-rows inserted by the
 * `populate_cycle_self_assignments` trigger (those are also in
 * cycle_assignments). Multiple assignments for the same evaluator
 * collapse to a single email — that's the "you have evaluations" UX,
 * not "one email per assignment".
 *
 * Failure handling: each send is awaited individually via
 * Promise.allSettled. A failed send is logged (count + cycle id, NOT
 * the recipient — even for admin-side logs we prefer count-level info
 * since "X received cycle invite" indirectly reveals X is an
 * evaluator). The dispatch returns a summary; callers do NOT throw on
 * partial failure — the cycle is already active, missed emails get
 * re-dispatched manually later (the cycle-detail page exposes a
 * "Reenviar convites" button — out of scope for this commit).
 *
 * Note: when RESEND_API_KEY is missing (CI build, dev without key),
 * `sendEmail` returns { success: false } per send. The dispatch
 * surfaces that as failedCount = total, sentCount = 0 — and the
 * caller just sees the activation succeed with zero emails out, which
 * is the same UX as a Resend outage.
 */

export interface CycleDispatchSummary {
  total: number;
  sent: number;
  failed: number;
}

export async function dispatchCycleInvitations(
  ctx: CompanyContext,
  cycleId: string,
): Promise<CycleDispatchSummary> {
  const cycleRows = await withTenant(ctx, (tx) =>
    tx
      .select({
        cycleName: cycles.name,
        responseWindowStart: cycles.responseWindowStart,
        responseWindowEnd: cycles.responseWindowEnd,
        companyName: companies.name,
      })
      .from(cycles)
      .innerJoin(companies, eq(companies.id, cycles.companyId))
      .where(eq(cycles.id, cycleId))
      .limit(1),
  );
  const cycle = cycleRows[0];
  if (!cycle) {
    console.error(
      `[cycle-dispatch] cycle ${cycleId} not visible from context — skipping`,
    );
    return { total: 0, sent: 0, failed: 0 };
  }

  const evaluatorRows = await withTenant(ctx, (tx) =>
    tx
      .selectDistinct({
        id: users.id,
        name: users.name,
        email: users.email,
      })
      .from(cycleAssignments)
      .innerJoin(users, eq(users.id, cycleAssignments.evaluatorId))
      .where(
        sql`${cycleAssignments.cycleId} = ${cycleId} AND ${users.isActive} = true`,
      ),
  );
  if (evaluatorRows.length === 0) {
    console.log(`[cycle-dispatch] cycle ${cycleId}: no evaluators to notify`);
    return { total: 0, sent: 0, failed: 0 };
  }

  const sends = evaluatorRows.map(async (evaluator) => {
    const built = buildCycleInvitation({
      evaluatorName: evaluator.name,
      companyName: cycle.companyName,
      cycleName: cycle.cycleName,
      responseWindowStart: cycle.responseWindowStart,
      responseWindowEnd: cycle.responseWindowEnd,
    });
    return sendEmail({
      to: evaluator.email,
      subject: built.subject,
      html: built.html,
      text: built.text,
    });
  });

  const results = await Promise.allSettled(sends);
  let sent = 0;
  let failed = 0;
  for (const result of results) {
    if (result.status === "fulfilled" && result.value.success) sent++;
    else failed++;
  }

  console.log(
    `[cycle-dispatch] cycle ${cycleId}: invitations ${sent}/${evaluatorRows.length} sent (${failed} failed)`,
  );

  return { total: evaluatorRows.length, sent, failed };
}
