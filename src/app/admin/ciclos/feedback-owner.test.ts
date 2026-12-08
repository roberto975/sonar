import { describe, expect, it } from "vitest";

import { defaultFeedbackOwner, feedbackOwnerProblem } from "./feedback-owner";

const RESPONDENTS = {
  ana: [{ evaluatorId: "bruno" }, { evaluatorId: "carla" }],
  davi: [{ evaluatorId: "ana" }, { evaluatorId: "carla" }],
};

describe("feedbackOwnerProblem", () => {
  it("accepts one owner per evaluatee who does not evaluate them", () => {
    expect(
      feedbackOwnerProblem(["ana", "davi"], RESPONDENTS, { ana: "eva", davi: "bruno" }),
    ).toBeNull();
  });

  it("requires an owner for every evaluatee", () => {
    expect(feedbackOwnerProblem(["ana", "davi"], RESPONDENTS, { ana: "eva" })).toMatch(
      /cada avaliado/,
    );
  });

  it("rejects the evaluatee as their own owner", () => {
    expect(feedbackOwnerProblem(["ana"], RESPONDENTS, { ana: "ana" })).toMatch(
      /próprio avaliado/,
    );
  });

  it("rejects an owner who is one of the evaluatee's anonymous evaluators", () => {
    expect(feedbackOwnerProblem(["ana"], RESPONDENTS, { ana: "carla" })).toMatch(
      /avaliadores anônimos/,
    );
  });
});

describe("defaultFeedbackOwner", () => {
  const eligible = new Set(["ana", "bruno", "carla", "eva"]);

  it("suggests the direct leader", () => {
    expect(
      defaultFeedbackOwner({
        evaluateeId: "ana",
        directLeaderId: "eva",
        eligibleUserIds: eligible,
        evaluatorIds: new Set(["bruno", "carla"]),
      }),
    ).toBe("eva");
  });

  it("suggests nobody when the leader already evaluates, is gone, or is missing", () => {
    const base = { evaluateeId: "ana", eligibleUserIds: eligible };
    expect(
      defaultFeedbackOwner({ ...base, directLeaderId: "bruno", evaluatorIds: new Set(["bruno"]) }),
    ).toBeNull();
    expect(
      defaultFeedbackOwner({ ...base, directLeaderId: "zeca", evaluatorIds: new Set() }),
    ).toBeNull();
    expect(
      defaultFeedbackOwner({ ...base, directLeaderId: null, evaluatorIds: new Set() }),
    ).toBeNull();
  });
});
