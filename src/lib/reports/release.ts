import { addDaysYmd } from "@/lib/dates";

/**
 * Sonar — report release (M0041, board item 1a; docs/ANONYMITY.md §3.15).
 *
 * A cycle's report reaches the evaluatee at `cycles.report_release_at`.
 * Between the close and that instant, the administration and the feedback
 * owner read it to prepare the feedback conversation. NULL (cycles created
 * before M0041) means released at close.
 *
 * Since M0047 (board request 21/12/2026) the feedback owner may release one
 * evaluatee earlier: a row in report_releases. The date still applies to
 * everyone without a row. So "the evaluatee may read" is: the date has
 * come OR their release row exists.
 *
 * The same rule runs in three places that must agree: the RLS policies on
 * responses and cycle_report_meta (`report_release_at <= now()` or EXISTS
 * on report_releases), the report status shown to the evaluatee
 * (getReportStatus), and the e-mail pickers (close notice before; results
 * e-mail at the early release or, for everyone else, from the date on).
 * Callers get the row from early-release.ts.
 *
 * How the date is chosen (decision 09/12/2026): the admin sets a number of
 * DAYS after the response window's last day, from MIN to MAX, DEFAULT when
 * untouched. The date is always derived from the window, so moving the
 * window moves the release with it; before this the admin picked a date
 * that stayed put when the window changed. The cycle stores the resulting
 * instant, and nothing changes it once the cycle is started.
 */

/** Days between the end of the response window and the default release. */
export const DEFAULT_RELEASE_GAP_DAYS = 14;
export const MIN_RELEASE_GAP_DAYS = 1;
export const MAX_RELEASE_GAP_DAYS = 30;

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * What decides whether one evaluatee may read their report. One object, with
 * every field required, so no reader can check the date and forget the early
 * release (or the other way round).
 */
export interface ReleaseState {
  /** cycles.report_release_at; null = released at close (pre-M0041). */
  releaseAt: Date | null;
  /** The feedback owner released this evaluatee before the date (M0047). */
  releasedEarly: boolean;
  now: Date;
}

export function isReportReleased(release: ReleaseState): boolean {
  return (
    release.releasedEarly ||
    release.releaseAt === null ||
    release.releaseAt.getTime() <= release.now.getTime()
  );
}

/** Why a feedback owner cannot release an evaluatee right now. */
export type EarlyReleaseBlock =
  /** The cycle has not closed: there is no report and no verdict yet. */
  | "cycle_open"
  /** The owner already released this evaluatee. A release is never undone. */
  | "already_released"
  /** The date has come (or the cycle has none): the evaluatee already reads. */
  | "date_reached";

/**
 * Whether the feedback owner may release now; null when they may. The same
 * conditions as the INSERT policy of report_releases (M0047: cycle closed,
 * release date still ahead, one row per evaluatee), stated once so the
 * owner's page (which shows the button) and the action (which runs it) give
 * the same answer. "Is this person the owner" is not decided here: the page
 * and the action check that first (feedback-duty.ts), and the policy last.
 */
export function earlyReleaseBlock(input: {
  cycleClosed: boolean;
  release: ReleaseState;
}): EarlyReleaseBlock | null {
  if (!input.cycleClosed) return "cycle_open";
  if (input.release.releasedEarly) return "already_released";
  if (isReportReleased(input.release)) return "date_reached";
  return null;
}

/** The release day (YYYY-MM-DD) `gapDays` after a window whose last day is
 *  `windowEndYmd`. */
export function releaseYmd(windowEndYmd: string, gapDays: number): string {
  return addDaysYmd(windowEndYmd, gapDays);
}

/** The default release day for a window: DEFAULT_RELEASE_GAP_DAYS later. */
export function defaultReleaseYmd(windowEndYmd: string): string {
  return releaseYmd(windowEndYmd, DEFAULT_RELEASE_GAP_DAYS);
}

export function isValidReleaseGap(gapDays: number): boolean {
  return (
    Number.isInteger(gapDays) &&
    gapDays >= MIN_RELEASE_GAP_DAYS &&
    gapDays <= MAX_RELEASE_GAP_DAYS
  );
}

/**
 * Whole days from the window's last day to the release day, both as
 * YYYY-MM-DD. Calendar arithmetic in UTC, so no timezone shifts a day.
 * NaN when either value is not a date.
 */
export function releaseGapDays(
  windowEndYmd: string,
  releaseDayYmd: string,
): number {
  return Math.round(
    (utcMidnight(releaseDayYmd) - utcMidnight(windowEndYmd)) / MS_PER_DAY,
  );
}

function utcMidnight(ymd: string): number {
  const [year, month, day] = ymd.split("-").map(Number);
  if (year === undefined || month === undefined || day === undefined) {
    return Number.NaN;
  }
  return Date.UTC(year, month - 1, day);
}
