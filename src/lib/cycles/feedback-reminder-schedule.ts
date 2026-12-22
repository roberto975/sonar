import { toDateInputBRT } from "@/lib/dates";
import { releaseGapDays } from "@/lib/reports/release";

/**
 * Sonar — when the feedback-owner reminder goes out (PURE). Board request
 * 21/12/2026, item 3, as decided on 22/12/2026 (CLAUDE.md §6, decision 11):
 * NOT every day. Only on the three days before the cycle's release date
 * (D-3, D-2 and D-1), at 08:00 Brasília time, and only to owners who still
 * have someone to release.
 *
 * Days are Brasília calendar days (src/lib/dates.ts): the release instant is
 * 00:00 BRT of day D, and the cron runs at 08:00 BRT, so on D-1 the report
 * opens in 16 hours.
 */

/** How many days before the release the last reminders go out. */
export const FEEDBACK_REMINDER_WINDOW_DAYS = 3;

/** Whole Brasília calendar days from `now` to the release day: 0 on the
 *  release day itself, negative after it. */
export function daysUntilRelease(releaseAt: Date, now: Date): number {
  return releaseGapDays(toDateInputBRT(now), toDateInputBRT(releaseAt));
}

/** D-3, D-2 or D-1. Not the release day: by then the report is open. */
export function isFeedbackReminderDay(releaseAt: Date, now: Date): boolean {
  const days = daysUntilRelease(releaseAt, now);
  return days >= 1 && days <= FEEDBACK_REMINDER_WINDOW_DAYS;
}

/** Whether the cycle's owners were already reminded on today's Brasília day
 *  (cycles.last_feedback_reminder_at, M0047). Makes a second run on the same
 *  day, by retry or by hand, send nothing. */
export function wasRemindedToday(
  lastReminderAt: Date | null,
  now: Date,
): boolean {
  return (
    lastReminderAt !== null &&
    toDateInputBRT(lastReminderAt) === toDateInputBRT(now)
  );
}
