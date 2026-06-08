import { and, eq, sql } from "drizzle-orm";

import { withTenant } from "@/db";
import { companies, cycleAssignments, cycles, users } from "@/db/schema";
import { type CompanyContext } from "@/lib/auth/context";
import { buildCycleReminder, sendEmail } from "@/lib/email";

/**
 * Daily reminder dispatch — nudges evaluators who still have pending
 * assignments in an active cycle. Called by /api/cron/daily AFTER the
 * shuffle/lifecycle transaction commits (external IO must not hold a DB
 * transaction open; and it should see cycles the lifecycle step just
 * activated/closed).
 *
 * Cadence + throttle: a cycle is "due" when
 * COALESCE(cycles.last_reminded_at, cycles.activated_at) is older than
 * REMINDER_CADENCE_DAYS. Using activated_at as the fallback means the first
 * nudge lands ~3 days after activation (not on the activation run itself),
 * and every ~3 days after, without seeding last_reminded_at at activation.
 * After reminding a cycle we stamp last_reminded_at = now().
 *
 * Recipient set per cycle: DISTINCT evaluator_id of NOT-completed assignments
 * (active users only). One email per evaluator — "you have pending
 * evaluations", never naming the evaluatees (same privacy posture as the
 * invitation: the evaluator → evaluatee map must not leave the buffered
 * pipeline, ANONYMITY.md §3.x). Self-rows are included (they're assignments
 * too) — a self-evaluation left undone is also worth a nudge.
 *
 * Robustness: per-cycle try/catch + Promise.allSettled on the sends, so one
 * bad cycle or one failed send never aborts the run. The throttle is bumped
 * even on partial send failure — the next cadence retries whoever is still
 * pending. Logs counts + cycle id only, never recipient identity (§7).
 */

const REMINDER_CADENCE_DAYS = 3;

export interface ReminderDispatchSummary {
  cyclesReminded: number;
  sent: number;
  failed: number;
}

export async function dispatchCycleReminders(
  ctx: CompanyContext,
): Promise<ReminderDispatchSummary> {
  const now = new Date();

  // Active cycles still within their response window and due for a reminder.
  const dueCycles = await withTenant(ctx, (tx) =>
    tx
      .select({
        id: cycles.id,
        name: cycles.name,
        responseWindowEnd: cycles.responseWindowEnd,
        companyName: companies.name,
      })
      .from(cycles)
      .innerJoin(companies, eq(companies.id, cycles.companyId))
      .where(
        sql`${cycles.status} = 'active'
            AND ${cycles.responseWindowEnd} >= now()
            AND COALESCE(${cycles.lastRemindedAt}, ${cycles.activatedAt})
                <= now() - make_interval(days => ${REMINDER_CADENCE_DAYS})`,
      ),
  );

  let cyclesReminded = 0;
  let sent = 0;
  let failed = 0;

  for (const cycle of dueCycles) {
    try {
      const pendingEvaluators = await withTenant(ctx, (tx) =>
        tx
          .selectDistinct({
            id: users.id,
            name: users.name,
            email: users.email,
          })
          .from(cycleAssignments)
          .innerJoin(users, eq(users.id, cycleAssignments.evaluatorId))
          .where(
            and(
              eq(cycleAssignments.cycleId, cycle.id),
              eq(cycleAssignments.isCompleted, false),
              eq(users.isActive, true),
            ),
          ),
      );

      // Everyone already responded → nothing to remind; leave the throttle
      // untouched so the cycle simply drops out of the due set.
      if (pendingEvaluators.length === 0) continue;

      const sends = pendingEvaluators.map(async (evaluator) => {
        const built = buildCycleReminder({
          evaluatorName: evaluator.name,
          companyName: cycle.companyName,
          cycleName: cycle.name,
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
      let cycleSent = 0;
      let cycleFailed = 0;
      for (const result of results) {
        if (result.status === "fulfilled" && result.value.success) cycleSent++;
        else cycleFailed++;
      }
      sent += cycleSent;
      failed += cycleFailed;

      // Bump the throttle (non-status UPDATE → fires no cycles status trigger;
      // super_admin RLS admits the cron). Done even on partial failure.
      await withTenant(ctx, (tx) =>
        tx
          .update(cycles)
          .set({ lastRemindedAt: now })
          .where(eq(cycles.id, cycle.id)),
      );
      cyclesReminded++;

      console.log(
        `[cycle-reminders] cycle ${cycle.id}: ${cycleSent}/${pendingEvaluators.length} reminders sent (${cycleFailed} failed)`,
      );
    } catch (err) {
      // One bad cycle must not abort the rest of the run.
      console.error(`[cycle-reminders] cycle ${cycle.id} failed:`, err);
    }
  }

  console.log(
    `[cycle-reminders] ${cyclesReminded} cycle(s) reminded, ${sent} sent, ${failed} failed`,
  );

  return { cyclesReminded, sent, failed };
}
