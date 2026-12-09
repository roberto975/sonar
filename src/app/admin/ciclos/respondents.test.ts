import { describe, expect, it } from "vitest";

import {
  countRespondentsByCategory,
  pruneRespondents,
  type RespondentsByEvaluatee,
} from "./respondents";

const PEERS = "category-peers";
const REPORTS = "category-reports";

const DRAFT: RespondentsByEvaluatee = {
  ana: [
    { evaluatorId: "m2", categoryId: REPORTS },
    { evaluatorId: "m3", categoryId: REPORTS },
    { evaluatorId: "m4", categoryId: PEERS },
  ],
  bruno: [{ evaluatorId: "m2", categoryId: REPORTS }],
};

describe("countRespondentsByCategory", () => {
  it("counts assignments under each category over all evaluatees", () => {
    expect([...countRespondentsByCategory(DRAFT)]).toEqual([
      [REPORTS, 3],
      [PEERS, 1],
    ]);
  });

  it("is empty for a draft without evaluators", () => {
    expect(countRespondentsByCategory({}).size).toBe(0);
  });
});

describe("pruneRespondents", () => {
  it("drops the evaluators of a category that stopped participating", () => {
    const { respondents, removed } = pruneRespondents(DRAFT, [PEERS]);

    expect(removed).toBe(3);
    expect(respondents).toEqual({
      ana: [{ evaluatorId: "m4", categoryId: PEERS }],
      bruno: [],
    });
  });

  it("keeps everything when every category still participates", () => {
    const { respondents, removed } = pruneRespondents(DRAFT, [PEERS, REPORTS]);

    expect(removed).toBe(0);
    expect(respondents).toEqual(DRAFT);
  });

  it("does not change the draft it was given", () => {
    pruneRespondents(DRAFT, []);
    expect(DRAFT.ana).toHaveLength(3);
  });
});
