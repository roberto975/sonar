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
 * (cycleStatus, completedCount) pair into a three-state qualitative enum at
 * the server, and only the enum crosses into the rendered JSX —
 * `completedCount` never reaches the client bundle.
 *
 *   not closed (draft/active) → "collecting"   (no report until the cycle ends)
 *   closed, before the release → "scheduled"   (evaluatee only, M0041)
 *   closed + completedCount ≥ 2 → "available"   (report + PDF)
 *   closed + completedCount < 2 → "unavailable" (quorum failed, by design)
 *
 * `completedCount` is the ANONYMOUS respondent count: the §3.5 floor is an
 * anonymity gate, so neither self nor the feedback owner's identified
 * evaluation counts toward it (both are structural buckets).
 */

import { isReportReleased } from "./release";

export type CycleStatusForReport = "draft" | "active" | "closed";

export type ReportStatus =
  | "collecting"
  /** Closed, but the release date has not come for this reader (M0041). */
  | "scheduled"
  | "available"
  | "unavailable";

/** Absolute floor to release a report at all (§3.5): ≥2 non-self respondents.
 *  This is an ANONYMITY gate, not a reliability guarantee — see
 *  RELIABILITY_THRESHOLD and docs/LIMITS.md §2. */
const FINAL_QUORUM = 2;

/**
 * Below this many raters (everyone whose scores feed the means: anonymous
 * respondents plus the feedback owner, never self), an available report
 * carries an explicit low-reliability caveat (research-backed, decision
 * 2026-06-09 —
 * docs/ANONYMITY.md §3.5 + docs/LIMITS.md). This is NOT the release floor:
 * FINAL_QUORUM (2) decides whether the report exists at all. RELIABILITY_-
 * THRESHOLD is orthogonal — the report still renders and exports, but the UI
 * flags it as indicative, not statistically reliable, because individual-score
 * reliability needs far more raters (~8 peers for r=.70; Greguras & Robie
 * 1998) and n≤2-3 is a "microsample" (Bracken & Rose 2011). 4 is the agreed
 * line: a report built on 2-3 non-self answers is honest-but-weak; ≥4 stops
 * nagging.
 */
const RELIABILITY_THRESHOLD = 4;

/**
 * `release` applies only when the reader is the evaluatee (M0041): until
 * `releaseAt`, they see "scheduled", whatever the quorum (RLS hides their
 * report rows anyway). Readers preparing the feedback (administration,
 * feedback owner) pass no release and see the report from the close.
 */
export function getReportStatus(
  cycleStatus: CycleStatusForReport,
  completedCount: number,
  release?: { releaseAt: Date | null; now: Date },
): ReportStatus {
  // No report until the cycle closes: during draft/active, `responses` holds
  // nothing for this cycle (the shuffle runs at close), so there is nothing to
  // show and nothing to export.
  if (cycleStatus !== "closed") return "collecting";
  if (release && !isReportReleased(release.releaseAt, release.now)) {
    return "scheduled";
  }
  return completedCount >= FINAL_QUORUM ? "available" : "unavailable";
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
