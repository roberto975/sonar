import { sql } from "drizzle-orm";

import { withTenant } from "@/db";
import { holdShuffleLock } from "@/lib/anonymity/closing-lock";
import { runClosingShuffle, type ShuffleResult } from "@/lib/anonymity/shuffle";
import { SYSTEM_CONTEXT } from "@/lib/auth/system-context";
import { checkCronAuthorization } from "@/lib/cron/authorization";
import { dispatchCycleCloseNotices } from "@/lib/cycles/dispatch-close-notices";
import { dispatchCycleReminders } from "@/lib/cycles/dispatch-reminders";
import { dispatchCycleResults } from "@/lib/cycles/dispatch-results";
import { summarizeError } from "@/lib/error-summary";
import { audit, type CronStep } from "@/lib/logger";

/**
 * Sonar — daily cron (Vercel Scheduled Function). PRIVACY-CRITICAL path.
 *
 * Closes due cycles (cycle_run_daily) and drains the just-closed cycles'
 * pending_submissions → responses (the Node closing shuffle), in ONE
 * super_admin transaction, then sends reminders and results e-mails. M0029:
 * the cron no longer activates drafts; activation is the wizard's "Iniciar
 * ciclo" (activateCycle) only. Auth: src/lib/cron/authorization.ts. `/api/*`
 * is outside the proxy matcher, so this handler gates itself (CLAUDE.md §7).
 *
 * Every outcome leaves a line in the audit trail (docs/PLANO-DIRETORIA.md
 * PR 5; until 08/12/2026 the route failed without a trace):
 *   - cron.request_rejected: the 401, with the reason;
 *   - cron.step_failed: a step threw, with the step and the error's name and
 *     code. Never the message: it can carry query parameters, such as
 *     comments in a failed shuffle insert (src/lib/error-summary.ts);
 *   - buffer.buffer_drain (trigger "cron"): the close and the drain were
 *     committed, with counts; emitted before the e-mail steps;
 *   - cron.daily_run: the run finished, with counts.
 * No line at all means Vercel did not call the route.
 */

const NO_REMINDERS = { cyclesReminded: 0, sent: 0, failed: 0 };
const NO_RESULTS = { cycles: 0, sent: 0, failed: 0 };
const NO_CLOSE_NOTICES = { cycles: 0, sent: 0, failed: 0 };

export async function GET(request: Request): Promise<Response> {
  const rejection = checkCronAuthorization(
    process.env.CRON_SECRET,
    request.headers.get("authorization"),
  );
  if (rejection) {
    audit.cronRejected({ reason: rejection });
    return new Response("Unauthorized", { status: 401 });
  }

  // The step in progress, so a failure says where it happened.
  const progress: { step: CronStep } = { step: "close_cycles" };
  let lifecycle: LifecycleResult;
  try {
    lifecycle = await closeAndFinalize(progress);
  } catch (err) {
    audit.cronStepFailed({
      step: progress.step,
      ...summarizeError(err),
      fatal: true,
    });
    return new Response("cron run failed", { status: 500 });
  }

  // §3.11 external trail: the drain leaves its line as soon as it is
  // committed, BEFORE the e-mail steps. cron.daily_run only goes out at the
  // end, so a timeout while sending e-mails used to leave a drained buffer
  // with no line at all. Counts only, never content.
  audit.bufferDrain({
    trigger: "cron",
    evaluatees: lifecycle.shuffle.evaluatees,
    rows: lifecycle.shuffle.shuffled,
    omitted: lifecycle.shuffle.omitted,
    metaWritten: lifecycle.shuffle.metaWritten,
  });

  // E-mail steps run AFTER the lifecycle transaction commits (external IO
  // must not hold a DB transaction open). Each is isolated: a failure is
  // logged and never masks the closes and the shuffle that already happened.
  // Results also retries a manual close whose dispatch crashed (M0035).
  // Close notices go to cycles whose report release is still ahead; the
  // results e-mail goes out from the release day on (M0041).
  const reminders = await runIsolatedStep(
    "reminders",
    () => dispatchCycleReminders(SYSTEM_CONTEXT),
    NO_REMINDERS,
  );
  const closeNotices = await runIsolatedStep(
    "close_notices",
    () => dispatchCycleCloseNotices(SYSTEM_CONTEXT, "cron"),
    NO_CLOSE_NOTICES,
  );
  const results = await runIsolatedStep(
    "results",
    () => dispatchCycleResults(SYSTEM_CONTEXT, "cron"),
    NO_RESULTS,
  );

  // §3.11 external trail: the daily run and its counts (never content).
  const { cyclesClosed, shuffle } = lifecycle;
  audit.cronRun({
    cyclesClosed,
    shuffled: shuffle.shuffled,
    omitted: shuffle.omitted,
    evaluatees: shuffle.evaluatees,
    metaWritten: shuffle.metaWritten,
    remindersSent: reminders.sent,
    remindersFailed: reminders.failed,
  });

  return Response.json({
    ok: true,
    cyclesClosed,
    shuffle,
    reminders,
    closeNotices,
    results,
  });
}

interface LifecycleResult {
  /** Cycles closed by this run; null if cycle_run_daily's reply had an
   *  unexpected shape (logged as unknown rather than failing the run). */
  cyclesClosed: number | null;
  shuffle: ShuffleResult;
}

/**
 * Closes due cycles, then drains the closed cycles' buffers, in one
 * transaction. Closing comes FIRST, so a cycle whose response window ended
 * today is already 'closed' when the shuffle runs and is finalized in this
 * same run. The shuffle drains CLOSED cycles only: grouping is applied once,
 * over the final respondent set, and active cycles' buffers stay untouched.
 */
async function closeAndFinalize(progress: {
  step: CronStep;
}): Promise<LifecycleResult> {
  return withTenant(SYSTEM_CONTEXT, async (tx) => {
    progress.step = "close_cycles";
    // The shuffle's lock, taken BEFORE closing (closing-lock.ts): the
    // submissions in flight finish against a still-active cycle and are in
    // the buffer when it is read; the ones arriving now wait for this
    // transaction and then find the cycle closed.
    await holdShuffleLock(tx);
    const lifecycle = await tx.execute(
      sql`SELECT cycle_run_daily() AS result`,
    );
    progress.step = "closing_shuffle";
    const shuffle = await runClosingShuffle(tx);
    return { cyclesClosed: readClosedCount(lifecycle.rows[0]), shuffle };
  });
}

/** cycle_run_daily() returns json {timestamp, closed_cycles} (M0029). */
function readClosedCount(row: unknown): number | null {
  const result = (row as { result?: { closed_cycles?: unknown } } | undefined)
    ?.result;
  return typeof result?.closed_cycles === "number"
    ? result.closed_cycles
    : null;
}

/** Runs a step whose failure must not stop the cron: logs it and returns
 *  `fallback` so the run still reports what it did. */
async function runIsolatedStep<T>(
  step: CronStep,
  run: () => Promise<T>,
  fallback: T,
): Promise<T> {
  try {
    return await run();
  } catch (err) {
    audit.cronStepFailed({ step, ...summarizeError(err), fatal: false });
    return fallback;
  }
}
