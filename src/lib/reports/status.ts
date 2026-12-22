/**
 * Sonar — report-status derivation.
 *
 * A report exists ONLY after the cycle closes (decision 2026-06-09, Option 3:
 * the shuffle/grouping is finalized at close — see src/lib/anonymity/shuffle.ts
 * and docs/ANONYMITY.md §3.9-§3.10). While a cycle is active its answers sit
 * in `pending_submissions` and `responses` is empty for it, so there is
 * deliberately NO on-screen report and NO PDF during the response window. This
 * replaced the earlier "partial during active" state, which could only ever
 * show provisional grouping.
 *
 * Anonymity-critical (docs/ANONYMITY.md §3.5): the evaluatee dashboard MUST
 * NOT show absolute counts of who-has-responded. We collapse the
 * (cycleStatus, quorumMet) pair into a qualitative enum at the server, and
 * only the enum crosses into the rendered JSX.
 *
 *   not closed (draft/active)  → "collecting"   (no report until the cycle ends)
 *   closed, before the release → "scheduled"    (evaluatee only, M0041;
 *                                                the release is the cycle's
 *                                                date or the owner's early
 *                                                release, M0047)
 *   closed + quorum met        → "available"    (report + PDF)
 *   closed + quorum not met    → "unavailable"  (by design)
 *
 * `quorumMet` is the closing grouping's verdict, persisted at close in
 * cycle_report_meta.quorum_met (M0045). It is NOT recomputed here and not
 * derived from a respondent count: the floor is 2 anonymous respondents,
 * counted without the feedback owner's own answer when the owner answered
 * anonymously, and only the grouping knows that
 * (src/lib/anonymity/grouping.ts, REPORT_FLOOR). An evaluatee without a
 * meta row (nobody answered, or the close has not been drained yet) has no
 * verdict: callers pass false.
 */

import { isReportReleased, type ReleaseState } from "./release";

export type CycleStatusForReport = "draft" | "active" | "closed";

export type ReportStatus =
  | "collecting"
  /** Closed, but the release date has not come for this reader (M0041). */
  | "scheduled"
  | "available"
  | "unavailable";

/**
 * Below this many raters (everyone whose scores feed the means: anonymous
 * respondents plus the feedback owner, never self), an available report
 * carries an explicit low-reliability caveat (research-backed, decision
 * 2026-06-09 —
 * docs/ANONYMITY.md §3.5 + docs/LIMITS.md). This is NOT the release floor:
 * the anonymity quorum (`quorumMet` above) decides whether the report
 * exists at all. RELIABILITY_THRESHOLD is orthogonal — the report still
 * renders and exports, but the UI
 * flags it as indicative, not statistically reliable, because individual-score
 * reliability needs far more raters (~8 peers for r=.70; Greguras & Robie
 * 1998) and n≤2-3 is a "microsample" (Bracken & Rose 2011). 4 is the agreed
 * line: a report built on 2-3 non-self answers is honest-but-weak; ≥4 stops
 * nagging.
 */
const RELIABILITY_THRESHOLD = 4;

/**
 * `release` applies only when the reader is the evaluatee (M0041): until
 * the cycle's date, or their feedback owner's early release (M0047), they
 * see "scheduled", whatever the quorum (RLS hides their report rows
 * anyway). Readers preparing the feedback (administration, feedback owner)
 * pass no release and see the report from the close.
 */
export function getReportStatus(
  cycleStatus: CycleStatusForReport,
  quorumMet: boolean,
  release?: ReleaseState,
): ReportStatus {
  // No report until the cycle closes: during draft/active, `responses` holds
  // nothing for this cycle (the shuffle runs at close), so there is nothing to
  // show and nothing to export.
  if (cycleStatus !== "closed") return "collecting";
  if (release && !isReportReleased(release)) {
    return "scheduled";
  }
  return quorumMet ? "available" : "unavailable";
}

/**
 * Whether the evaluatee can export the report to PDF. Gated to the same
 * closed-with-quorum state the report itself needs — there is no other state
 * in which a report exists to export.
 */
export function canExportPdf(status: ReportStatus): boolean {
  return status === "available";
}

/**
 * Whether an available report should carry a low-reliability caveat. Takes
 * the number of raters whose scores feed the means: the anonymous
 * respondents plus the feedback owner's identified evaluation (`raterCount`
 * in aggregate.ts). NOT the quorum's basis: the quorum protects anonymity
 * and counts anonymous respondents only; this one is about how many
 * opinions a mean summarizes. True for the honest-but-weak band of 2-3
 * raters; the report still renders and exports, the caveat just tells the
 * reader to treat the numbers as indicative, not precise. See
 * RELIABILITY_THRESHOLD.
 */
export function isLowReliability(raterCount: number): boolean {
  return raterCount < RELIABILITY_THRESHOLD;
}
