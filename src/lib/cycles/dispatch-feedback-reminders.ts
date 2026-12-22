import { and, count, eq, gt, isNotNull, isNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import { withTenant } from "@/db";
import {
  companies,
  cycleEvaluatees,
  cycles,
  reportReleases,
  users,
} from "@/db/schema";
import { type CompanyContext } from "@/lib/auth/context";
import { buildFeedbackReleaseReminder, sendEmail } from "@/lib/email";
import { summarizeError } from "@/lib/error-summary";

import {
  daysUntilRelease,
  FEEDBACK_REMINDER_WINDOW_DAYS,
  isFeedbackReminderDay,
  wasRemindedToday,
} from "./feedback-reminder-schedule";

/**
 * Reminder to FEEDBACK OWNERS who still have someone to release (board
 * request 21/12/2026, item 3; CLAUDE.md §6, decision 11). Called by
 * /api/cron/feedback-reminders at 08:00 Brasília time.
 *
 * Which cycles: closed, with a release date ahead, on D-3, D-2 or D-1 of it
 * (feedback-reminder-schedule.ts), and not reminded yet today
 * (cycles.last_feedback_reminder_at, M0047). The SQL picker only narrows to
 * "closed, release within the next few days"; the day rule is the pure
 * function, so it is the tested one.
 *
 * Which owners: the ones with at least one evaluatee of the cycle without a
 * row in report_releases. People without a report count too: what the owner
 * releases for them is the notice. A deactivated evaluatee does not count
 * (there is nobody to talk to), and a deactivated owner gets no e-mail.
 *
 * One e-mail per owner per cycle with a COUNT, never the evaluatees' names
 * (decision 22/12/2026) and nothing about respondents. The cycle is marked
 * after the attempt, even on partial send failure: the next day's run
 * reaches whoever is still pending, and there are at most three.
 *
 * Runs in the cron's super_admin context, which reads report_releases and
 * never writes it (M0047). Logs counts and the cycle id only.
 */

export interface FeedbackReminderSummary {
  cycles: number;
  sent: number;
  failed: number;
}

export async function dispatchFeedbackReminders(
  ctx: CompanyContext,
): Promise<FeedbackReminderSummary> {
  const now = new Date();
  const candidates = await withTenant(ctx, (tx) =>
    tx
      .select({
        id: cycles.id,
        name: cycles.name,
        companyName: companies.name,
        releaseAt: cycles.reportReleaseAt,
        lastReminderAt: cycles.lastFeedbackReminderAt,
      })
      .from(cycles)
      .innerJoin(companies, eq(companies.id, cycles.companyId))
      .where(
        and(
          eq(cycles.status, "closed"),
          gt(cycles.reportReleaseAt, sql`now()`),
          sql`${cycles.reportReleaseAt} <= now() + make_interval(days => ${FEEDBACK_REMINDER_WINDOW_DAYS + 1})`,
        ),
      ),
  );

  const summary: FeedbackReminderSummary = { cycles: 0, sent: 0, failed: 0 };
  for (const cycle of candidates) {
    const releaseAt = cycle.releaseAt;
    if (!releaseAt) continue; // narrowed by the picker; keeps TS honest
    if (!isFeedbackReminderDay(releaseAt, now)) continue;
    if (wasRemindedToday(cycle.lastReminderAt, now)) continue;

    try {
      const owners = await listOwnersWithPending(ctx, cycle.id);
      // Everyone released: nothing to say, and nothing to mark.
      if (owners.length === 0) continue;

      const daysLeft = daysUntilRelease(releaseAt, now);
      const sends = await Promise.allSettled(
        owners.map((owner) =>
          sendEmail({
            to: owner.email,
            ...buildFeedbackReleaseReminder({
              ownerName: owner.name,
              companyName: cycle.companyName,
              cycleName: cycle.name,
              pendingCount: owner.pendingCount,
              releaseAt,
              daysLeft,
            }),
          }),
        ),
      );
      const sent = sends.filter(
        (result) => result.status === "fulfilled" && result.value.success,
      ).length;
      const failed = sends.length - sent;

      await withTenant(ctx, (tx) =>
        tx
          .update(cycles)
          .set({ lastFeedbackReminderAt: now })
          .where(eq(cycles.id, cycle.id)),
      );
      console.log(
        `[feedback-reminders] cycle ${cycle.id}: D-${daysLeft}, sent=${sent} failed=${failed} of ${owners.length} owners`,
      );
      summary.cycles += 1;
      summary.sent += sent;
      summary.failed += failed;
    } catch (err) {
      // One bad cycle must not stop the others. Name and code only.
      console.error(
        `[feedback-reminders] cycle ${cycle.id} failed:`,
        summarizeError(err),
      );
    }
  }
  return summary;
}

/** Active feedback owners of the cycle with at least one active evaluatee
 *  not released yet, and how many each one has. */
async function listOwnersWithPending(
  ctx: CompanyContext,
  cycleId: string,
): Promise<{ name: string; email: string; pendingCount: number }[]> {
  const evaluatee = alias(users, "evaluatee");
  const rows = await withTenant(ctx, (tx) =>
    tx
      .select({
        name: users.name,
        email: users.email,
        pendingCount: count(cycleEvaluatees.evaluateeId),
      })
      .from(cycleEvaluatees)
      .innerJoin(users, eq(users.id, cycleEvaluatees.feedbackOwnerId))
      .innerJoin(evaluatee, eq(evaluatee.id, cycleEvaluatees.evaluateeId))
      .leftJoin(
        reportReleases,
        and(
          eq(reportReleases.cycleId, cycleEvaluatees.cycleId),
          eq(reportReleases.evaluateeId, cycleEvaluatees.evaluateeId),
        ),
      )
      .where(
        and(
          eq(cycleEvaluatees.cycleId, cycleId),
          isNotNull(cycleEvaluatees.feedbackOwnerId),
          isNull(reportReleases.id),
          eq(users.isActive, true),
          eq(evaluatee.isActive, true),
        ),
      )
      .groupBy(users.id, users.name, users.email),
  );
  return rows.map((row) => ({
    name: row.name,
    email: row.email,
    pendingCount: Number(row.pendingCount),
  }));
}
