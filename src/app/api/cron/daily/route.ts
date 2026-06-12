import { timingSafeEqual } from "node:crypto";

import { sql } from "drizzle-orm";

import { withTenant } from "@/db";
import { runClosingShuffle } from "@/lib/anonymity/shuffle";
import { SYSTEM_CONTEXT } from "@/lib/auth/system-context";
import { dispatchCycleReminders } from "@/lib/cycles/dispatch-reminders";
import { dispatchCycleResults } from "@/lib/cycles/dispatch-results";
import { audit } from "@/lib/logger";

/**
 * Sonar — daily cron (Vercel Scheduled Function). PRIVACY-CRITICAL path.
 *
 * Closes due cycles (cycle_run_daily) and drains the just-closed cycles'
 * pending_submissions → responses (the Node closing shuffle), in ONE
 * super_admin transaction. M0029: the cron no longer activates drafts —
 * activation is the wizard's "Iniciar ciclo" (activateCycle) only. Auth: Vercel sends
 * `Authorization: Bearer ${CRON_SECRET}` to scheduled functions when the env
 * var is set on the project; anything else is rejected. `/api/*` is outside
 * the proxy matcher, so this handler gates itself (CLAUDE.md §7).
 *
 * Logs counts only — never evaluator identity or answer content (§7).
 */

/**
 * Constant-time string comparison (2026-06-11 audit). A plain !== leaks
 * how many leading bytes matched through response timing; with a 32-byte
 * hex secret that is not realistically exploitable over HTTP, but
 * timingSafeEqual costs nothing. Length is compared first (timingSafeEqual
 * throws on length mismatch) — length itself is not secret here.
 */
function timingSafeEquals(a: string, b: string): boolean {
  const bufferA = Buffer.from(a, "utf8");
  const bufferB = Buffer.from(b, "utf8");
  if (bufferA.length !== bufferB.length) return false;
  return timingSafeEqual(bufferA, bufferB);
}

export async function GET(request: Request): Promise<Response> {
  const secret = process.env.CRON_SECRET;
  const authorization = request.headers.get("authorization");
  if (!secret || !timingSafeEquals(authorization ?? "", `Bearer ${secret}`)) {
    return new Response("Unauthorized", { status: 401 });
  }

  try {
    const shuffle = await withTenant(SYSTEM_CONTEXT, async (tx) => {
      // Close due cycles FIRST (cycle_run_daily — M0029: it no longer
      // activates drafts, only closes), so a cycle whose response window ended
      // today is already 'closed' before the shuffle runs — the closing
      // shuffle then finalizes its buffer in this same transaction.
      await tx.execute(sql`SELECT cycle_run_daily()`);
      // Drain pending → responses for CLOSED cycles only: grouping is applied
      // once over the final respondent set (see runClosingShuffle). Active
      // cycles' buffers are left untouched until they close.
      return await runClosingShuffle(tx);
    });

    // Reminders run AFTER the shuffle/lifecycle transaction commits: they
    // send e-mail (external IO must not hold a DB transaction open) and act on
    // cycles the lifecycle step may have just activated. Internally robust
    // (per-cycle try/catch + Promise.allSettled), and wrapped here so a
    // reminder failure never masks a successful shuffle/lifecycle run. Logs
    // counts only (§7).
    let reminders;
    try {
      reminders = await dispatchCycleReminders(SYSTEM_CONTEXT);
    } catch (err) {
      console.error("[cron] reminder dispatch failed:", err);
      reminders = { cyclesReminded: 0, sent: 0, failed: 0 };
    }

    // Results email to evaluatees of cycles that just closed (or whose
    // manual-close dispatch crashed — M0035 picker makes this the retry
    // backstop). External IO, isolated like the reminders.
    let results;
    try {
      results = await dispatchCycleResults(SYSTEM_CONTEXT, "cron");
    } catch (err) {
      console.error("[cron] results dispatch failed:", err);
      results = { cycles: 0, sent: 0, failed: 0 };
    }

    // §3.11 external trail: the daily run and its counts (never content).
    audit.cronRun({
      shuffled: shuffle.shuffled,
      omitted: shuffle.omitted,
      evaluatees: shuffle.evaluatees,
      metaWritten: shuffle.metaWritten,
      remindersSent: reminders.sent,
      remindersFailed: reminders.failed,
    });

    return Response.json({ ok: true, shuffle, reminders, results });
  } catch {
    // No detail leaked; the failure is observable via the 500 + platform logs.
    return new Response("cron run failed", { status: 500 });
  }
}
