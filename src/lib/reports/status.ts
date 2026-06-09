/**
 * Sonar — report-status derivation.
 *
 * Anonymity-critical decision (docs/ANONYMITY.md §3.5 + dashboard plan
 * 2026-05-29): the evaluatee dashboard MUST NOT show absolute counts of
 * who-has-responded. We collapse the (cycleStatus, completedCount) pair
 * into a four-state qualitative enum at the server, and only the enum
 * crosses into the rendered JSX. completedCount staying out of the
 * client bundle is what prevents a curious evaluatee from inferring,
 * day-by-day, who responded today.
 *
 * Quorum thresholds are higher than the §3.5 cascade requires (which
 * needs ≥2 per class after grouping). The 3-during-active / 2-after-
 * close margin is deliberate slack so partial views and final reports
 * still survive one or two cascaded merges.
 *
 *   active  + completedCount < 3 → "collecting"  (no signal yet)
 *   active  + completedCount ≥ 3 → "partial"     (view-only, no PDF)
 *   closed  + completedCount ≥ 2 → "available"   (PDF unlocked)
 *   closed  + completedCount < 2 → "unavailable" (quorum failed)
 *
 * `totalCount` is unused today but stays in the signature: a future
 * tweak ("partial only when ≥60% of expected respondents are in")
 * would need it, and threading the value through the queries means
 * we won't have to refactor every call site to add it later.
 */

export type CycleStatusForReport = "draft" | "active" | "closed";

export type ReportStatus =
  | "collecting"
  | "partial"
  | "available"
  | "unavailable";

const PARTIAL_THRESHOLD = 3;
const FINAL_QUORUM = 2;

/**
 * Below this many non-self respondents, an available report carries an
 * explicit low-reliability caveat (research-backed, decision 2026-06-09 —
 * docs/ANONYMITY.md §3.5 + docs/LIMITS.md). This is NOT the release floor:
 * FINAL_QUORUM (2) decides whether the report exists at all, an ANONYMITY
 * gate. RELIABILITY_THRESHOLD is orthogonal — the report still renders and
 * exports, but the UI flags it as indicative, not statistically reliable,
 * because individual-score reliability needs far more raters (~8 peers for
 * r=.70; Greguras & Robie 1998) and n≤2-3 is a "microsample" (Bracken &
 * Rose 2011). 4 is the agreed line: a report built on 2-3 non-self answers
 * is honest-but-weak; ≥4 stops nagging.
 */
const RELIABILITY_THRESHOLD = 4;

export function getReportStatus(
  cycleStatus: CycleStatusForReport,
  completedCount: number,
  _totalCount: number,
): ReportStatus {
  if (cycleStatus === "closed") {
    return completedCount >= FINAL_QUORUM ? "available" : "unavailable";
  }
  // active or draft — drafts shouldn't reach here in practice (they
  // have no assignments visible to a member), but treating draft as
  // "collecting" is the conservative fallback if one does slip in.
  return completedCount >= PARTIAL_THRESHOLD ? "partial" : "collecting";
}

/**
 * Whether the evaluatee can export the report to PDF. The rule (per
 * product 2026-05-29): export is gated to closed cycles with quorum,
 * never during the response window — partial views are screen-only so
 * the artifact a respondent could see today can't be printed and
 * circulated before the cycle officially closes.
 */
export function canExportPdf(status: ReportStatus): boolean {
  return status === "available";
}

/**
 * Whether an available report should carry a low-reliability caveat. Takes
 * the non-self respondent count (same basis as the quorum — `self` never
 * counts). True for the honest-but-weak band of 2-3 non-self answers; the
 * report still renders and exports, the caveat just tells the reader to
 * treat the numbers as indicative, not precise. See RELIABILITY_THRESHOLD.
 */
export function isLowReliability(completedNonSelfCount: number): boolean {
  return completedNonSelfCount < RELIABILITY_THRESHOLD;
}
