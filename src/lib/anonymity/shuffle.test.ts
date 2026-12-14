import { describe, expect, it } from "vitest";

import type { CategoryMeta } from "./grouping";
import { planEvaluateeResponses } from "./response-planning";

const CATEGORIES: CategoryMeta[] = [
  { id: "peer", slug: "peer", displayName: "Pares", hierarchyLevel: 20 },
  { id: "leader", slug: "leader", displayName: "Líderes", hierarchyLevel: 30 },
  { id: "manager", slug: "manager", displayName: "Gestores", hierarchyLevel: 40 },
  { id: "self", slug: "self", displayName: "Autoavaliação", hierarchyLevel: 0 },
];

/** One pending answer per slug — the score/question are placeholders; only
 *  the slug → post-grouping role mapping is under test. (Grouping counts are
 *  passed separately via completedCountsByCategoryId, since a respondent is
 *  a completed assignment, not a pending row.) */
function answer(slug: string, score = 3) {
  return {
    snapshotQuestionId: `q-${slug}`,
    snapshotSectionId: null,
    evaluatorRoleSlug: slug,
    score,
    comment: null as string | null,
  };
}

describe("planEvaluateeResponses — grouping relabeling", () => {
  it("keeps strong categories, pools a weak one into its bucket receiver, keeps self", () => {
    // counts: peer 2 + leader 1 pool into peer (receiver = most original);
    // manager 5 stays; self present.
    const { rows, omitted } = planEvaluateeResponses({
      cycleId: "c",
      evaluateeId: "e",
      completedCountsByCategoryId: { peer: 2, leader: 1, manager: 5, self: 1 },
      categories: CATEGORIES,
      hasSelfAssessment: true,
      pendingAnswers: [
        answer("peer"),
        answer("leader"),
        answer("manager"),
        answer("self"),
      ],
    });
    expect(omitted).toBe(0);
    expect(rows.map((r) => r.evaluatorRole).sort()).toEqual([
      "manager",
      "peer", // peer itself
      "peer", // peer+leader pooled into one bucket, receiver = peer
      "self",
    ]);
  });

  it("relabels a lone weak respondent to the pool receiver (anti-reconstruction)", () => {
    // The single leader's answer must NOT carry the 'leader' slug — it is
    // pooled into peer, becoming indistinguishable from peer responses.
    const { rows } = planEvaluateeResponses({
      cycleId: "c",
      evaluateeId: "e",
      completedCountsByCategoryId: { peer: 2, leader: 1, manager: 5 },
      categories: CATEGORIES,
      hasSelfAssessment: false,
      pendingAnswers: [answer("leader")],
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.evaluatorRole).toBe("peer");
    // The row carries NO field that identifies the evaluator. (M0046 added
    // snapshotSectionId: which section a section comment is about.)
    expect(Object.keys(rows[0]!).sort()).toEqual([
      "comment",
      "cycleId",
      "evaluateeId",
      "evaluatorRole",
      "score",
      "snapshotQuestionId",
      "snapshotSectionId",
    ]);
  });

  it("drops a lone respondent below the floor (<2 non-self → no report)", () => {
    const { rows, omitted } = planEvaluateeResponses({
      cycleId: "c",
      evaluateeId: "e",
      completedCountsByCategoryId: { peer: 1 },
      categories: CATEGORIES,
      hasSelfAssessment: false,
      pendingAnswers: [answer("peer")],
    });
    expect(rows).toHaveLength(0);
    expect(omitted).toBe(1);
  });

  it("all-weak (1/1/1) pool into a single bucket (receiver = lowest level); self stays", () => {
    const { rows, omitted } = planEvaluateeResponses({
      cycleId: "c",
      evaluateeId: "e",
      completedCountsByCategoryId: { peer: 1, leader: 1, manager: 1, self: 1 },
      categories: CATEGORIES,
      hasSelfAssessment: true,
      pendingAnswers: [
        answer("peer"),
        answer("leader"),
        answer("manager"),
        answer("self"),
      ],
    });
    expect(omitted).toBe(0);
    expect(rows.map((r) => r.evaluatorRole).sort()).toEqual([
      "peer",
      "peer",
      "peer",
      "self",
    ]);
  });

  it("writes self even with no other respondents", () => {
    const { rows, omitted } = planEvaluateeResponses({
      cycleId: "c",
      evaluateeId: "e",
      completedCountsByCategoryId: { self: 1 },
      categories: CATEGORIES,
      hasSelfAssessment: true,
      pendingAnswers: [answer("self")],
    });
    expect(omitted).toBe(0);
    expect(rows.map((r) => r.evaluatorRole)).toEqual(["self"]);
  });
});
