import { describe, expect, it } from "vitest";

import { computeFinalScores } from "@/lib/reports/final-score";
import { aggregateReport } from "@/lib/reports/aggregate";

import { simulateGrouping, type CategoryMeta } from "./grouping";
import { planEvaluateeResponses, type PendingAnswer } from "./response-planning";

/**
 * The feedback owner's identified evaluation (M0043, docs/ANONYMITY.md
 * §3.16) through the whole pipeline: grouping, planning, final score and
 * the report. The rules pinned here:
 *   1. the owner never pools with anonymous answers and is never a target;
 *   2. the owner does NOT count toward the ≥2 anonymous floor — with
 *      "owner + 1 anonymous", the anonymous answer must be dropped, never
 *      shown next to an identified one;
 *   3. the owner counts in the evaluators' means and the final score, and
 *      is labeled with their name; their comment is never anonymous.
 */

const OWNER: CategoryMeta = {
  id: "owner",
  slug: "feedback_owner",
  displayName: "Responsável pelo feedback",
  hierarchyLevel: 0,
};
const PEERS: CategoryMeta = {
  id: "peers",
  slug: "peer",
  displayName: "Pares",
  hierarchyLevel: 20,
};
const CATEGORIES = [OWNER, PEERS];

function answer(slug: string, score: number, comment: string | null = null): PendingAnswer {
  return {
    snapshotQuestionId: "q1",
    snapshotSectionId: null,
    evaluatorRoleSlug: slug,
    score,
    comment,
  };
}

describe("grouping with a feedback owner", () => {
  it("keeps the owner in a bucket of their own, outside the floor", () => {
    const result = simulateGrouping({
      countsByCategoryId: { owner: 1, peers: 3 },
      categories: CATEGORIES,
      hasSelfAssessment: false,
    });
    expect(result.totalNonSelf).toBe(3);
    expect(result.buckets.map((b) => b.kind)).toEqual(["owner", "category"]);
  });

  it("does not let the owner lift one anonymous answer over the floor", () => {
    const result = simulateGrouping({
      countsByCategoryId: { owner: 1, peers: 1 },
      categories: CATEGORIES,
      hasSelfAssessment: false,
    });
    expect(result.totalNonSelf).toBe(1);
    expect(result.minimumMet).toBe(false);
    expect(result.buckets.map((b) => b.kind)).toEqual(["owner"]);
  });

  it("pools exactly 2 anonymous answers into Geral, owner apart", () => {
    const result = simulateGrouping({
      countsByCategoryId: { owner: 1, peers: 2 },
      categories: CATEGORIES,
      hasSelfAssessment: false,
    });
    expect(result.minimumMet).toBe(true);
    expect(result.buckets.map((b) => b.kind)).toEqual(["owner", "general"]);
  });
});

describe("planning with a feedback owner", () => {
  it("drops the lone anonymous answer and keeps the owner's, labeled", () => {
    const plan = planEvaluateeResponses({
      cycleId: "c",
      evaluateeId: "e",
      pendingAnswers: [answer("feedback_owner", 4), answer("peer", 2)],
      completedCountsByCategoryId: { owner: 1, peers: 1 },
      categories: CATEGORIES,
      hasSelfAssessment: false,
      feedbackOwnerName: "Ana Souza",
    });
    expect(plan.rows.map((r) => r.evaluatorRole)).toEqual(["feedback_owner"]);
    expect(plan.omitted).toBe(1);
    expect(plan.buckets).toEqual([
      { slug: "feedback_owner", label: "Responsável pelo feedback: Ana Souza", count: 1 },
    ]);
  });
});

describe("final score and report with a feedback owner", () => {
  const rows = [
    { snapshotQuestionId: "q1", evaluatorRole: "feedback_owner", score: 5 },
    { snapshotQuestionId: "q1", evaluatorRole: "general", score: 3 },
    { snapshotQuestionId: "q1", evaluatorRole: "general", score: 1 },
  ];

  it("counts the owner in the evaluators' final score", () => {
    const scores = computeFinalScores({
      rows,
      sectionByQuestionId: new Map([["q1", "s1"]]),
      weightBySectionId: new Map([["s1", 1]]),
    });
    // mean(5, 3, 1) = 3 → 3/5 = 60.
    expect(scores.evaluators).toBeCloseTo(60);
  });

  it("puts the owner in the means but keeps their comment out of the anonymous ones", () => {
    const report = aggregateReport({
      sections: [{ id: "s1", name: "Seção", position: 1 }],
      questions: [{ id: "q1", sectionId: "s1", text: "Q1", description: null, position: 1 }],
      responses: [
        { snapshotQuestionId: "q1", evaluatorRole: "feedback_owner", score: 5, comment: "Evoluiu bem." },
        { snapshotQuestionId: "q1", evaluatorRole: "general", score: 3, comment: "Anônimo A" },
        { snapshotQuestionId: "q1", evaluatorRole: "general", score: 1, comment: null },
      ],
      sectionComments: [],
      buckets: [
        { slug: "feedback_owner", label: "Responsável pelo feedback: Ana Souza", position: 0 },
        { slug: "general", label: "Geral (Pares)", position: 1 },
      ],
      nonSelfRespondentCount: 2,
      includeSelfComments: true,
    });
    const q1 = report.questions[0]!;
    expect(q1.overall).toEqual({ mean: 3, count: 3 });
    expect(q1.ownerComment).toEqual({
      label: "Responsável pelo feedback: Ana Souza",
      text: "Evoluiu bem.",
    });
    expect(q1.comments.map((c) => c.text)).toEqual(["Anônimo A"]);
  });
});
