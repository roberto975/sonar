import { addDaysYmd } from "@/lib/dates";

/**
 * Sonar — report release (M0041, board item 1a; docs/ANONYMITY.md §3.15).
 *
 * A cycle's report reaches the evaluatee at `cycles.report_release_at`.
 * Between the close and that instant, the administration and the feedback
 * owner read it to prepare the feedback conversation. NULL (cycles created
 * before M0041) means released at close.
 *
 * The same rule runs in three places that must agree: the RLS policies on
 * responses and cycle_report_meta (`report_release_at <= now()`), the
 * report status shown to the evaluatee (getReportStatus), and the e-mail
 * pickers (close notice before, results e-mail from the release on).
 */

/** Days between the end of the response window and the default release. */
export const DEFAULT_RELEASE_GAP_DAYS = 14;

export function isReportReleased(releaseAt: Date | null, now: Date): boolean {
  return releaseAt === null || releaseAt.getTime() <= now.getTime();
}

/** The default release day (YYYY-MM-DD) for a window whose last day is
 *  `windowEndYmd`: 14 days later. Tela 1 pre-fills it. */
export function defaultReleaseYmd(windowEndYmd: string): string {
  return addDaysYmd(windowEndYmd, DEFAULT_RELEASE_GAP_DAYS);
}
