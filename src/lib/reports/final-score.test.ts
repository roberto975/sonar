import { describe, expect, it } from "vitest";

import { computeFinalScores, type FinalScoreRow } from "./final-score";

/**
 * Final-score tests. Pins the per-question, section-weight-multiplier formula
 * (template_sections.ts; client decision 2026-05-28) and the self-stays-its-
 * own-number rule (2026-06-09). The headline case is Roberto's worked example:
 * Competências (5q, peso 10), Engajamento (4q, peso 10), Liderança (7q, peso
 * 20) → 74,78 (per-question weighting), NOT 73,25 (the rejected
 * normalize-then-weight).
 */

const SECTION_BY_Q = new Map<string, string>();
const WEIGHTS = new Map<string, number>([
  ["comp", 10],
  ["eng", 10],
  ["lid", 20],
]);

/** Build one row per score; each score is its own question (so mean_q = score),
 *  matching the worked example's "one score per question". Registers the
 *  question→section mapping as a side effect. */
function rowsFor(section: string, scores: number[]): FinalScoreRow[] {
  return scores.map((score, i) => {
    const qid = `${section}-${i}`;
    SECTION_BY_Q.set(qid, section);
    return { snapshotQuestionId: qid, evaluatorRole: "peer", score };
  });
}

describe("computeFinalScores — per-question weighted", () => {
  it("matches the worked example (74,78), not normalize-then-weight (73,25)", () => {
    const rows = [
      ...rowsFor("comp", [3, 4, 3, 2, 5]),
      ...rowsFor("eng", [2, 2, 5, 4]),
      ...rowsFor("lid", [3, 5, 5, 5, 4, 5, 1]),
    ];
    const { evaluators } = computeFinalScores({
      rows,
      sectionByQuestionId: SECTION_BY_Q,
      weightBySectionId: WEIGHTS,
    });
    // num = 170 + 130 + 560 = 860; den = 5×(50+40+140) = 1150.
    expect(evaluators).toBeCloseTo((860 / 1150) * 100, 4); // 74.78…
    expect(evaluators).not.toBeCloseTo(73.25, 1);
  });

  it("uses the MEAN of a question's raters (uneven rater counts don't skew)", () => {
    // One question in 'comp': three raters give 2, 4, 3 → mean 3.
    const sectionByQ = new Map([["q1", "comp"]]);
    const rows: FinalScoreRow[] = [
      { snapshotQuestionId: "q1", evaluatorRole: "peer", score: 2 },
      { snapshotQuestionId: "q1", evaluatorRole: "leader", score: 4 },
      { snapshotQuestionId: "q1", evaluatorRole: "peer", score: 3 },
    ];
    const { evaluators } = computeFinalScores({
      rows,
      sectionByQuestionId: sectionByQ,
      weightBySectionId: new Map([["comp", 10]]),
    });
    // mean 3 of 5 → 60.
    expect(evaluators).toBeCloseTo(60, 4);
  });

  it("computes self separately, never blended into evaluators", () => {
    const sectionByQ = new Map([
      ["q1", "comp"],
      ["q2", "comp"],
    ]);
    const rows: FinalScoreRow[] = [
      { snapshotQuestionId: "q1", evaluatorRole: "peer", score: 2 },
      { snapshotQuestionId: "q1", evaluatorRole: "self", score: 5 },
      { snapshotQuestionId: "q2", evaluatorRole: "peer", score: 4 },
      { snapshotQuestionId: "q2", evaluatorRole: "self", score: 5 },
    ];
    const { evaluators, self } = computeFinalScores({
      rows,
      sectionByQuestionId: sectionByQ,
      weightBySectionId: new Map([["comp", 10]]),
    });
    // evaluators: means 2 and 4 → (2+4)/(5+5)×100 = 60. self: 5 and 5 → 100.
    expect(evaluators).toBeCloseTo(60, 4);
    expect(self).toBeCloseTo(100, 4);
  });

  it("returns null for evaluators when there are no non-self answers", () => {
    const rows: FinalScoreRow[] = [
      { snapshotQuestionId: "q1", evaluatorRole: "self", score: 4 },
    ];
    const { evaluators, self } = computeFinalScores({
      rows,
      sectionByQuestionId: new Map([["q1", "comp"]]),
      weightBySectionId: new Map([["comp", 10]]),
    });
    expect(evaluators).toBeNull();
    expect(self).toBeCloseTo(80, 4); // 4/5
  });

  it("skips questions whose section weight can't be resolved (no crash, no skew)", () => {
    const rows: FinalScoreRow[] = [
      { snapshotQuestionId: "q1", evaluatorRole: "peer", score: 4 }, // comp, weight 10
      { snapshotQuestionId: "q2", evaluatorRole: "peer", score: 1 }, // unknown section
    ];
    const { evaluators } = computeFinalScores({
      rows,
      sectionByQuestionId: new Map([["q1", "comp"]]), // q2 missing
      weightBySectionId: new Map([["comp", 10]]),
    });
    // Only q1 counts: 4/5 → 80.
    expect(evaluators).toBeCloseTo(80, 4);
  });
});
