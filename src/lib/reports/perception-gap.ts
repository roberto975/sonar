/**
 * Sonar — self vs. evaluators perception gap (PURE).
 *
 * Classifies how the evaluatee's self-assessment compares to the evaluators'
 * final score, both on the 0–100 scale of `computeFinalScores`. The report
 * headline uses the verdict to show a soft, development-oriented label
 * (none of the three outcomes is framed as "bad" — copy lives in the page).
 *
 * Threshold (client decision 2026-06-10): a gap is only meaningful past
 * **10 absolute points**. Roberto's worked example: self = 70 → evaluators in
 * [60, 80] reads as aligned; above 80 the user under-rates themselves; below
 * 60 they over-rate. Bounds are inclusive — exactly ±10 is still "aligned"
 * ("acima de 80 / abaixo de 60", strict). A fixed, named constant (not a
 * standard-deviation band) keeps the rule transparent and auditable, in line
 * with the project's legibility principle (CLAUDE.md §2.5).
 *
 * `no-self` covers BOTH reasons a self score can be missing: the cycle was
 * configured without self-assessment (`cycles.has_self_assessment = false`)
 * and the evaluatee simply never submitted theirs before close. Either way
 * the report renders a single headline card with no comparison label.
 */

export const PERCEPTION_GAP_THRESHOLD = 10;

export type PerceptionGapVerdict =
  /** Self-assessment sits more than 10 points ABOVE the evaluators' score. */
  | "over-rater"
  /** Self-assessment sits more than 10 points BELOW the evaluators' score. */
  | "under-rater"
  /** Within ±10 points — self-perception matches the group's perception. */
  | "aligned"
  /** No self-assessment to compare against. */
  | "no-self";

export interface PerceptionGap {
  verdict: PerceptionGapVerdict;
  /** evaluators − self, 0–100 scale. Null when there is no self score. */
  delta: number | null;
}

/**
 * Returns null when there is no evaluators score — without it there is no
 * headline at all, so a verdict would be meaningless (the caller doesn't
 * render the cards in that state).
 */
export function classifyPerceptionGap(scores: {
  evaluators: number | null;
  self: number | null;
}): PerceptionGap | null {
  if (scores.evaluators === null) return null;
  if (scores.self === null) return { verdict: "no-self", delta: null };

  const delta = scores.evaluators - scores.self;
  if (delta > PERCEPTION_GAP_THRESHOLD) return { verdict: "under-rater", delta };
  if (delta < -PERCEPTION_GAP_THRESHOLD) return { verdict: "over-rater", delta };
  return { verdict: "aligned", delta };
}
