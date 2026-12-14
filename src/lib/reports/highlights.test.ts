import { describe, expect, it } from "vitest";

import { type QuestionReport, type ReportData } from "./aggregate";
import { computeHighlights, QUESTION_GAP_THRESHOLD } from "./highlights";

function question(
  id: string,
  mean: number | null,
  self: number | null = null,
  sectionId = "s1",
): QuestionReport {
  return {
    questionId: id,
    sectionId,
    text: `Pergunta ${id}`,
    description: null,
    overall: mean === null ? null : { mean, count: 4 },
    buckets: [],
    self,
    selfComment: null,
    ownerComment: null,
    comments: [],
  };
}

const NO_SECTION_COMMENTS = { selfComment: null, ownerComment: null, comments: [] };

function report(questions: QuestionReport[]): ReportData {
  return {
    sections: [
      { sectionId: "s1", name: "Comportamental", overall: null, self: null, buckets: [], ...NO_SECTION_COMMENTS },
      { sectionId: "s2", name: "Técnica", overall: null, self: null, buckets: [], ...NO_SECTION_COMMENTS },
    ],
    questions,
    radar: [],
    nonSelfRespondentCount: 4,
    raterCount: 4,
    lowReliability: false,
    hasAnyNonSelf: true,
  };
}

const ids = (items: { questionId: string }[]) => items.map((i) => i.questionId);

describe("computeHighlights", () => {
  it("picks the 3 highest and the 3 lowest means, with section names", () => {
    const result = computeHighlights(
      report([
        question("a", 4.8),
        question("b", 3.1, null, "s2"),
        question("c", 4.5),
        question("d", 2.4),
        question("e", 4.0),
        question("f", 3.9),
        question("g", 2.9),
        question("h", 3.5),
      ]),
    );
    expect(ids(result.strengths)).toEqual(["a", "c", "e"]);
    expect(ids(result.opportunities)).toEqual(["d", "g", "b"]);
    expect(result.opportunities[2]?.sectionName).toBe("Técnica");
  });

  it("splits few questions in halves, never listing one question twice", () => {
    const result = computeHighlights(
      report([question("a", 4.0), question("b", 3.0), question("c", 4.5), question("d", 2.0)]),
    );
    expect(ids(result.strengths)).toEqual(["c", "a"]);
    expect(ids(result.opportunities)).toEqual(["d", "b"]);
  });

  it("singles out no opportunity when every question has the same mean", () => {
    const result = computeHighlights(
      report([question("a", 4.0), question("b", 4.0), question("c", 4.0), question("d", 4.0)]),
    );
    expect(result.strengths).toHaveLength(2);
    expect(result.opportunities).toEqual([]);
  });

  it("skips questions nobody answered and keeps report order on ties", () => {
    const result = computeHighlights(
      report([question("a", null), question("b", 4.0), question("c", 4.0)]),
    );
    expect(ids(result.strengths)).toEqual(["b"]);
    expect(ids(result.opportunities)).toEqual([]);
  });

  it("lists the largest self vs group gaps, only past half a point", () => {
    expect(QUESTION_GAP_THRESHOLD).toBe(0.5);
    const result = computeHighlights(
      report([
        question("a", 3.0, 5.0),
        question("b", 4.5, 3.0),
        question("c", 4.0, 4.5),
        question("d", 3.6, 4.4),
        question("e", 2.0, 3.0),
        question("f", 4.0, null),
      ]),
    );
    expect(result.hasSelf).toBe(true);
    expect(ids(result.gaps)).toEqual(["a", "b", "e"]);
    expect(result.gaps[0]?.gap).toBeCloseTo(2.0);
    expect(result.gaps[1]?.gap).toBeCloseTo(-1.5);
  });

  it("reports no self-assessment when there is none", () => {
    const result = computeHighlights(report([question("a", 4.0), question("b", 3.0)]));
    expect(result.hasSelf).toBe(false);
    expect(result.gaps).toEqual([]);
  });
});
