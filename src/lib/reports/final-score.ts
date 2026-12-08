/**
 * Sonar — final-score formula (PURE). PRIVACY-RELEVANT (docs/PRODUCT.md "Meu
 * relatório"; template_sections.ts weight formula).
 *
 * The weighted "nota final" of a 360 report, 0–100. Per-question, with the
 * section weight as a multiplier — the formula the client requested
 * (2026-05-28), documented on `template_sections.weight`:
 *
 *   final = Σ_question (mean_q × weight_of_its_section)
 *         / Σ_question (5      × weight_of_its_section) × 100
 *
 * So a section with more questions OR a higher weight pulls more total
 * influence (NOT "normalize each section then weight"). Each question
 * contributes its MEAN (across that question's raters) — not the raw sum — so
 * an uneven number of raters per question doesn't skew the weighting.
 *
 * Self stays its OWN number (decision 2026-06-09): `evaluators` is computed
 * over NON-self responses only; `self` runs the same formula over the
 * self-assessment, as the contrast — never blended into `evaluators`.
 * The feedback owner's identified evaluation (M0043) is a non-self rater
 * and counts in `evaluators` (decision 07/12/2026).
 *
 * Computed once, at cycle close, by the worker (which has the section weights
 * via the snapshot template) and persisted to cycle_report_meta, because the
 * member can't read the assignment-side weights at report time (RLS). Pure +
 * unit-tested here; the worker only feeds it data.
 */

import { SELF_SLUG } from "@/lib/anonymity/structural-roles";

const MAX_SCORE = 5;

export interface FinalScoreRow {
  snapshotQuestionId: string;
  /** Post-grouping slug; `self` is the self-assessment, anything else is a
   *  non-self rater. */
  evaluatorRole: string;
  score: number;
}

export interface FinalScores {
  /** Weighted non-self final score, 0–100. Null when there are no non-self
   *  answers (or no resolvable section weight). */
  evaluators: number | null;
  /** Same formula over the self-assessment. Null when there's no self answer. */
  self: number | null;
}

export function computeFinalScores(input: {
  rows: FinalScoreRow[];
  /** snapshot_question_id → snapshot_section_id. */
  sectionByQuestionId: Map<string, string>;
  /** snapshot_section_id → section weight (frozen on the cycle's template). */
  weightBySectionId: Map<string, number>;
}): FinalScores {
  // Split each question's scores into self vs non-self.
  const byQuestion = new Map<string, { nonSelf: number[]; self: number[] }>();
  for (const row of input.rows) {
    let bucket = byQuestion.get(row.snapshotQuestionId);
    if (!bucket) {
      bucket = { nonSelf: [], self: [] };
      byQuestion.set(row.snapshotQuestionId, bucket);
    }
    if (row.evaluatorRole === SELF_SLUG) bucket.self.push(row.score);
    else bucket.nonSelf.push(row.score);
  }

  // Σ(mean_q × weight) / Σ(5 × weight) × 100 over questions with a value and a
  // resolvable section weight.
  function weighted(pick: (b: { nonSelf: number[]; self: number[] }) => number[]) {
    let num = 0;
    let den = 0;
    for (const [questionId, bucket] of byQuestion) {
      const scores = pick(bucket);
      if (scores.length === 0) continue;
      const sectionId = input.sectionByQuestionId.get(questionId);
      if (sectionId === undefined) continue;
      const weight = input.weightBySectionId.get(sectionId);
      if (weight === undefined) continue;
      const mean = scores.reduce((sum, s) => sum + s, 0) / scores.length;
      num += mean * weight;
      den += MAX_SCORE * weight;
    }
    return den === 0 ? null : (num / den) * 100;
  }

  return {
    evaluators: weighted((b) => b.nonSelf),
    self: weighted((b) => b.self),
  };
}
