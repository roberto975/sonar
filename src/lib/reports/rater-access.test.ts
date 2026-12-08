import { describe, expect, it } from "vitest";

import { computeFinalScores, type FinalScoreRow } from "./final-score";
import { finalScoreExposesCoRater } from "./rater-access";

/**
 * Rater-access tests (docs/ANONYMITY.md §3.13, M0037). The first block pins
 * WHY the rule exists: with 2 non-self raters, the final score minus the
 * reader's own score gives back the other rater's score exactly; with 3, only
 * the mean of the other two. The second block pins the rule itself.
 */

const SECTION_BY_Q = new Map([
  ["q1", "s1"],
  ["q2", "s1"],
  ["q3", "s2"],
]);
const WEIGHTS = new Map([
  ["s1", 10],
  ["s2", 20],
]);

function rater(scores: [number, number, number]): FinalScoreRow[] {
  return scores.map((score, i) => ({
    snapshotQuestionId: `q${i + 1}`,
    evaluatorRole: "general",
    score,
  }));
}

function finalOf(rows: FinalScoreRow[]): number {
  const { evaluators } = computeFinalScores({
    rows,
    sectionByQuestionId: SECTION_BY_Q,
    weightBySectionId: WEIGHTS,
  });
  if (evaluators === null) throw new Error("expected a final score");
  return evaluators;
}

describe("the subtraction the rule prevents", () => {
  const reader = rater([5, 4, 5]);
  const other = rater([2, 3, 1]);
  const third = rater([4, 4, 4]);

  it("2 raters: 2 × final − own final = the other rater's final", () => {
    const cycleFinal = finalOf([...reader, ...other]);
    expect(2 * cycleFinal - finalOf(reader)).toBeCloseTo(finalOf(other), 10);
  });

  it("3 raters: the same subtraction yields only the mean of the others", () => {
    const cycleFinal = finalOf([...reader, ...other, ...third]);
    const remainder = (3 * cycleFinal - finalOf(reader)) / 2;
    expect(remainder).toBeCloseTo(finalOf([...other, ...third]), 10);
    expect(remainder).not.toBeCloseTo(finalOf(other), 1);
  });
});

describe("finalScoreExposesCoRater", () => {
  it("hides the final score from a reader who was one of exactly 2 raters", () => {
    expect(
      finalScoreExposesCoRater({ ratedByReader: true, nonSelfRespondentCount: 2 }),
    ).toBe(true);
  });

  it("keeps it with 3+ raters, even for a reader who rated", () => {
    for (const count of [3, 4, 10]) {
      expect(
        finalScoreExposesCoRater({
          ratedByReader: true,
          nonSelfRespondentCount: count,
        }),
      ).toBe(false);
    }
  });

  it("keeps it for a reader who did not rate, at any count", () => {
    for (const count of [0, 1, 2, 3]) {
      expect(
        finalScoreExposesCoRater({
          ratedByReader: false,
          nonSelfRespondentCount: count,
        }),
      ).toBe(false);
    }
  });

  it("below quorum there is no final score to protect", () => {
    expect(
      finalScoreExposesCoRater({ ratedByReader: true, nonSelfRespondentCount: 1 }),
    ).toBe(false);
  });
});
