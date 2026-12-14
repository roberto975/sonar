import { describe, expect, it } from "vitest";

import {
  defaultFeedbackOwner,
  feedbackOwnerProblem,
  minimumEvaluators,
  ownerCategoryId,
  staffingProblem,
  understaffedEvaluatees,
} from "./feedback-owner";

const PEER = "cat-peer";
const LEADER = "cat-leader";

const RESPONDENTS = {
  ana: [
    { evaluatorId: "bruno", categoryId: PEER },
    { evaluatorId: "carla", categoryId: PEER },
  ],
  davi: [
    { evaluatorId: "ana", categoryId: PEER },
    { evaluatorId: "carla", categoryId: PEER },
  ],
};

describe("feedbackOwnerProblem", () => {
  it("accepts one owner per evaluatee", () => {
    expect(
      feedbackOwnerProblem(["ana", "davi"], { ana: "eva", davi: "bruno" }),
    ).toBeNull();
  });

  it("accepts an owner who is one of the evaluatee's evaluators (14/12/2026)", () => {
    expect(feedbackOwnerProblem(["ana"], { ana: "carla" })).toBeNull();
  });

  it("requires an owner for every evaluatee", () => {
    expect(feedbackOwnerProblem(["ana", "davi"], { ana: "eva" })).toMatch(
      /cada avaliado/,
    );
  });

  it("rejects the evaluatee as their own owner", () => {
    expect(feedbackOwnerProblem(["ana"], { ana: "ana" })).toMatch(
      /próprio avaliado/,
    );
  });
});

describe("the minimum of evaluators", () => {
  it("is 2, or 3 when the owner is one of them", () => {
    expect(minimumEvaluators(false)).toBe(2);
    expect(minimumEvaluators(true)).toBe(3);
  });

  it("accepts 2 evaluators when the owner does not evaluate", () => {
    expect(staffingProblem(["ana"], RESPONDENTS, { ana: "eva" })).toBeNull();
    expect(understaffedEvaluatees(["ana"], RESPONDENTS, { ana: "eva" })).toEqual([]);
  });

  it("refuses 2 evaluators when one of them is the owner", () => {
    // Owner + 1 other: after the owner subtracts their own answer, the
    // report would be one person's answers.
    expect(staffingProblem(["ana"], RESPONDENTS, { ana: "carla" })).toMatch(
      /três avaliadores/,
    );
    expect(understaffedEvaluatees(["ana"], RESPONDENTS, { ana: "carla" })).toEqual([
      "ana",
    ]);
  });

  it("accepts 3 evaluators with the owner among them", () => {
    const respondents = {
      ana: [...RESPONDENTS.ana, { evaluatorId: "eva", categoryId: LEADER }],
    };
    expect(staffingProblem(["ana"], respondents, { ana: "eva" })).toBeNull();
  });

  it("refuses fewer than 2 with the plain message, owner or not", () => {
    const respondents = { ana: [{ evaluatorId: "eva", categoryId: LEADER }] };
    expect(staffingProblem(["ana"], respondents, { ana: "eva" })).toMatch(
      /pelo menos dois/,
    );
    expect(staffingProblem(["ana"], {}, { ana: "eva" })).toMatch(/pelo menos dois/);
  });

  it("reports the plain message first when both problems exist", () => {
    const respondents = {
      ana: RESPONDENTS.ana, // 2, owner (carla) among them
      davi: [{ evaluatorId: "ana", categoryId: PEER }], // 1
    };
    expect(
      staffingProblem(["ana", "davi"], respondents, { ana: "carla", davi: "eva" }),
    ).toMatch(/pelo menos dois/);
  });
});

describe("ownerCategoryId", () => {
  const entries = [
    { evaluatorId: "bruno", categoryId: PEER },
    { evaluatorId: "eva", categoryId: LEADER },
  ];

  it("is the category the owner evaluates under", () => {
    expect(ownerCategoryId(entries, "eva")).toBe(LEADER);
  });

  it("is null when the owner is not an evaluator, or there is no owner", () => {
    expect(ownerCategoryId(entries, "zeca")).toBeNull();
    expect(ownerCategoryId(entries, null)).toBeNull();
    expect(ownerCategoryId(entries, "")).toBeNull();
  });
});

describe("defaultFeedbackOwner", () => {
  const eligible = new Set(["ana", "bruno", "carla", "eva"]);

  it("suggests the direct leader, also when the leader evaluates", () => {
    expect(
      defaultFeedbackOwner({
        evaluateeId: "ana",
        directLeaderId: "eva",
        eligibleUserIds: eligible,
      }),
    ).toBe("eva");
  });

  it("suggests nobody when the leader is gone, missing, or the person themself", () => {
    const base = { evaluateeId: "ana", eligibleUserIds: eligible };
    expect(defaultFeedbackOwner({ ...base, directLeaderId: "zeca" })).toBeNull();
    expect(defaultFeedbackOwner({ ...base, directLeaderId: null })).toBeNull();
    expect(defaultFeedbackOwner({ ...base, directLeaderId: "ana" })).toBeNull();
  });
});
