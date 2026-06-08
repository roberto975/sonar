import { sql } from "drizzle-orm";

import { withTenant } from "@/db";
import { runDailyShuffle } from "@/lib/anonymity/shuffle";
import { dispatchCycleReminders } from "@/lib/cycles/dispatch-reminders";
import { type CompanyContext } from "@/lib/auth/context";

/**
 * Sonar — daily cron (Vercel Scheduled Function). PRIVACY-CRITICAL path.
 *
 * Drains pending_submissions → responses (the Node shuffle worker) and runs
 * the cycle lifecycle (activate due drafts, close due cycles) in ONE
 * super_admin transaction. Auth: Vercel sends
 * `Authorization: Bearer ${CRON_SECRET}` to scheduled functions when the env
 * var is set on the project; anything else is rejected. `/api/*` is outside
 * the proxy matcher, so this handler gates itself (CLAUDE.md §7).
 *
 * Logs counts only — never evaluator identity or answer content (§7).
 */

// System context for the cron — there is no logged-in user. withTenant
// validates userId is a UUID v4; super_admin RLS gates on the role only, so
// this sentinel never identifies anyone and sets no company scope.
const CRON_CONTEXT: CompanyContext = {
  role: "super_admin",
  userId: "00000000-0000-4000-8000-000000000000",
  companyId: null,
};

export async function GET(request: Request): Promise<Response> {
  const secret = process.env.CRON_SECRET;
  const authorization = request.headers.get("authorization");
  if (!secret || authorization !== `Bearer ${secret}`) {
    return new Response("Unauthorized", { status: 401 });
  }

  try {
    const shuffle = await withTenant(CRON_CONTEXT, async (tx) => {
      // Shuffle first: a cycle activated later in this same run has no buffer
      // yet, so the order has no effect on correctness.
      const result = await runDailyShuffle(tx);
      // Cycle lifecycle (activate due drafts, close due cycles). As of M0023
      // cycle_run_daily no longer shuffles — that is the Node worker above.
      await tx.execute(sql`SELECT cycle_run_daily()`);
      return result;
    });

    // Reminders run AFTER the shuffle/lifecycle transaction commits: they
    // send e-mail (external IO must not hold a DB transaction open) and act on
    // cycles the lifecycle step may have just activated. Internally robust
    // (per-cycle try/catch + Promise.allSettled), and wrapped here so a
    // reminder failure never masks a successful shuffle/lifecycle run. Logs
    // counts only (§7).
    let reminders;
    try {
      reminders = await dispatchCycleReminders(CRON_CONTEXT);
    } catch (err) {
      console.error("[cron] reminder dispatch failed:", err);
      reminders = { cyclesReminded: 0, sent: 0, failed: 0 };
    }

    return Response.json({ ok: true, shuffle, reminders });
  } catch {
    // No detail leaked; the failure is observable via the 500 + platform logs.
    return new Response("cron run failed", { status: 500 });
  }
}
