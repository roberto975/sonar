import { SYSTEM_CONTEXT } from "@/lib/auth/system-context";
import { checkCronAuthorization } from "@/lib/cron/authorization";
import { dispatchFeedbackReminders } from "@/lib/cycles/dispatch-feedback-reminders";
import { summarizeError } from "@/lib/error-summary";
import { audit } from "@/lib/logger";

/**
 * Sonar — 08:00 Brasília cron (Vercel Scheduled Function, `0 11 * * *` UTC
 * in vercel.json; Brazil has had no daylight saving since 2019). Board
 * request 21/12/2026, item 3; CLAUDE.md §6, decision 11.
 *
 * One job: remind the feedback owners who still have someone to release,
 * on the three days before a cycle's release date
 * (src/lib/cycles/dispatch-feedback-reminders.ts). On every other day it
 * finds nothing and sends nothing.
 *
 * Separate from the daily cron (src/app/api/cron/daily, 00:00 Brasília) on
 * purpose: that one closes cycles and drains the answer buffer, and must
 * not share a run, a failure or a schedule with an e-mail reminder. This
 * route touches no answer: it reads cycles, who owns whose feedback and
 * which releases exist, and writes one throttle column.
 *
 * Auth: the same CRON_SECRET as the daily cron
 * (src/lib/cron/authorization.ts). `/api/*` is outside the proxy matcher,
 * so the handler gates itself (CLAUDE.md §7).
 *
 * Every outcome leaves a line in the audit trail:
 *   - cron.request_rejected (route "feedback_reminders"): the 401 and why;
 *   - cron.step_failed (step "feedback_reminders"): it threw; name and code;
 *   - cron.feedback_reminders_run: it finished, with counts (zeros on the
 *     days outside the three-day window).
 * No line at all means Vercel did not call the route.
 */
export async function GET(request: Request): Promise<Response> {
  const rejection = checkCronAuthorization(
    process.env.CRON_SECRET,
    request.headers.get("authorization"),
  );
  if (rejection) {
    audit.cronRejected({ route: "feedback_reminders", reason: rejection });
    return new Response("Unauthorized", { status: 401 });
  }

  try {
    const reminders = await dispatchFeedbackReminders(SYSTEM_CONTEXT);
    // §3.11 external trail: counts only, never recipients.
    audit.feedbackRemindersRun(reminders);
    return Response.json({ ok: true, reminders });
  } catch (err) {
    audit.cronStepFailed({
      step: "feedback_reminders",
      ...summarizeError(err),
      fatal: true,
    });
    return new Response("cron run failed", { status: 500 });
  }
}
