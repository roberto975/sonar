import { describe, expect, it } from "vitest";

import { computeFinalScores } from "@/lib/reports/final-score";

import type { CategoryMeta } from "./grouping";
import {
  isQuestionAnswer,
  planEvaluateeResponses,
  type PendingAnswer,
} from "./response-planning";

/**
 * Section comments through the closing plan (M0046, docs/ANONYMITY.md §3.4).
 * PRIVACY-CRITICAL: a section comment is text one respondent wrote, so it
 * must follow that respondent's scores exactly — same post-grouping slug,
 * same fate when the group does not exist — and never enter a number.
 */

const PEER: CategoryMeta = { id: "peer", slug: "peer", displayName: "Pares", hierarchyLevel: 20 };
const LEADER: CategoryMeta = { id: "leader", slug: "leader", displayName: "Líderes", hierarchyLevel: 30 };
const SELF: CategoryMeta = { id: "self", slug: "self", displayName: "Autoavaliação", hierarchyLevel: 0 };
const CATEGORIES = [PEER, LEADER, SELF];

function score(slug: string, value: number): PendingAnswer {
  return {
    snapshotQuestionId: "q1",
    snapshotSectionId: null,
    evaluatorRoleSlug: slug,
    score: value,
    comment: null,
  };
}

function sectionComment(slug: string, text: string): PendingAnswer {
  return {
    snapshotQuestionId: null,
    snapshotSectionId: "s1",
    evaluatorRoleSlug: slug,
    score: null,
    comment: text,
  };
}

function plan(
  counts: Record<string, number>,
  pendingAnswers: PendingAnswer[],
  hasSelfAssessment = false,
) {
  return planEvaluateeResponses({
    cycleId: "c",
    evaluateeId: "e",
    pendingAnswers,
    completedCountsByCategoryId: counts,
    categories: CATEGORIES,
    hasSelfAssessment,
  });
}

describe("section comments in the closing plan", () => {
  it("keeps the section, the text and no score", () => {
    const { rows } = plan({ peer: 3 }, [
      sectionComment("peer", "Comunica bem os prazos da área."),
    ]);
    expect(rows).toEqual([
      {
        cycleId: "c",
        evaluateeId: "e",
        snapshotQuestionId: null,
        snapshotSectionId: "s1",
        evaluatorRole: "peer",
        score: null,
        comment: "Comunica bem os prazos da área.",
      },
    ]);
  });

  it("gives a pooled respondent's section comment the group's slug, like their scores", () => {
    // 2 peers + 1 leader pool into one bucket; the receiver is "peer". The
    // lone leader's comment must not keep the "leader" slug: it would be
    // attributable to the only leader.
    const { rows, omitted } = plan({ peer: 2, leader: 1 }, [
      score("leader", 4),
      sectionComment("leader", "Poderia delegar mais nas entregas grandes."),
    ]);
    expect(omitted).toBe(0);
    expect(rows.map((row) => row.evaluatorRole)).toEqual(["peer", "peer"]);
  });

  it("drops the section comments together with the scores when there is no report", () => {
    const { rows, omitted, quorumMet } = plan({ peer: 1 }, [
      score("peer", 4),
      sectionComment("peer", "Texto de quem respondeu sozinho."),
    ]);
    expect(quorumMet).toBe(false);
    expect(rows).toEqual([]);
    expect(omitted).toBe(2);
  });

  it("keeps the self-assessment's section comment under self", () => {
    const { rows } = plan(
      { peer: 3, self: 1 },
      [sectionComment("self", "Quero melhorar a forma de dar retorno.")],
      true,
    );
    expect(rows.map((row) => row.evaluatorRole)).toEqual(["self"]);
  });
});

describe("section comments never enter a number", () => {
  it("isQuestionAnswer tells the two shapes apart", () => {
    const { rows } = plan({ peer: 3 }, [
      score("peer", 5),
      sectionComment("peer", "Comentário sobre a seção inteira."),
    ]);
    expect(rows.map(isQuestionAnswer)).toEqual([true, false]);
  });

  it("the final score is the same with and without section comments", () => {
    const scores = [score("peer", 5), score("peer", 3), score("peer", 4)];
    const comments = [
      sectionComment("peer", "Primeiro comentário de seção."),
      sectionComment("peer", "Segundo comentário de seção."),
    ];
    const finalScore = (pendingAnswers: PendingAnswer[]) =>
      computeFinalScores({
        rows: plan({ peer: 3 }, pendingAnswers).rows.filter(isQuestionAnswer),
        sectionByQuestionId: new Map([["q1", "s1"]]),
        weightBySectionId: new Map([["s1", 1]]),
      });
    expect(finalScore([...scores, ...comments])).toEqual(finalScore(scores));
    expect(finalScore(scores).evaluators).toBeCloseTo(80);
  });
});
