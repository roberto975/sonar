import { describe, expect, it } from "vitest";

import { type QuestionReport, type ReportData } from "./aggregate";
import {
  computeHighlights,
  convergenceSummary,
  QUESTION_GAP_THRESHOLD,
} from "./highlights";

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

  it("lists the closest self vs group questions, with the count of all of them", () => {
    const result = computeHighlights(
      report([
        question("a", 3.0, 5.0),
        question("b", 4.2, 4.0),
        question("c", 4.0, 4.5),
        question("d", 3.6, 4.0),
        question("e", 4.0, 4.0),
        question("f", 3.9, 4.0),
        question("g", 4.0, null),
      ]),
    );
    // a is a gap; g has no self score. The other five converge.
    expect(result.comparableCount).toBe(6);
    expect(result.convergenceCount).toBe(5);
    expect(ids(result.convergences)).toEqual(["e", "f", "b"]);
    expect(result.convergences[0]?.gap).toBe(0);
    expect(result.convergences[2]?.self).toBe(4.0);
    expect(result.convergences[2]?.mean).toBe(4.2);
  });

  it("puts every comparable question in exactly one of gaps and convergences", () => {
    // Exactly half a point is a convergence: a gap starts past the threshold.
    const result = computeHighlights(
      report([question("a", 3.5, 4.0), question("b", 3.0, 4.0), question("c", 4.5, 4.0)]),
    );
    expect(ids(result.convergences)).toEqual(["a", "c"]);
    expect(ids(result.gaps)).toEqual(["b"]);
    expect(result.convergenceCount + result.gaps.length).toBe(result.comparableCount);
  });

  it("keeps report order when convergences tie, as few evaluators make them do", () => {
    const result = computeHighlights(
      report([
        question("a", 4.0, 4.0),
        question("b", 3.0, 3.0),
        question("c", 5.0, 5.0),
        question("d", 2.0, 2.0),
      ]),
    );
    expect(result.convergenceCount).toBe(4);
    expect(ids(result.convergences)).toEqual(["a", "b", "c"]);
  });

  it("reports no self-assessment when there is none", () => {
    const result = computeHighlights(report([question("a", 4.0), question("b", 3.0)]));
    expect(result.hasSelf).toBe(false);
    expect(result.gaps).toEqual([]);
    expect(result.convergences).toEqual([]);
    expect(result.comparableCount).toBe(0);
  });
});

describe("convergenceSummary", () => {
  it("counts the convergences over the comparable questions", () => {
    expect(
      convergenceSummary({ convergenceCount: 7, comparableCount: 12 }, "a sua autoavaliação"),
    ).toBe(
      "Em 7 de 12 perguntas, a sua autoavaliação ficou a até meio ponto da média dos avaliadores.",
    );
  });

  it("agrees in number with a single question and says so when there is none", () => {
    expect(
      convergenceSummary({ convergenceCount: 1, comparableCount: 1 }, "a autoavaliação"),
    ).toBe("Em 1 de 1 pergunta, a autoavaliação ficou a até meio ponto da média dos avaliadores.");
    expect(
      convergenceSummary({ convergenceCount: 0, comparableCount: 5 }, "a autoavaliação"),
    ).toBe("Em nenhuma pergunta a autoavaliação ficou a até meio ponto da média dos avaliadores.");
  });
});
