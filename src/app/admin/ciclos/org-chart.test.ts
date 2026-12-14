import { describe, expect, it } from "vitest";

import {
  directLeader,
  directReports,
  missingDirectLeader,
  missingDirectReports,
  suggestedLeaderEntries,
  suggestedSubordinateEntries,
} from "./org-chart";

// Ana leads Bruno and Carla; Eva leads Ana. Fábio's leader left the company
// (not in the active list).
const USERS = [
  { id: "ana", directLeaderId: "eva" },
  { id: "bruno", directLeaderId: "ana" },
  { id: "carla", directLeaderId: "ana" },
  { id: "davi", directLeaderId: null },
  { id: "eva", directLeaderId: null },
  { id: "fabio", directLeaderId: "zeca" },
];

describe("directReports", () => {
  it("lists the people led by someone", () => {
    expect(directReports("ana", USERS)).toEqual(["bruno", "carla"]);
    expect(directReports("davi", USERS)).toEqual([]);
  });
});

describe("directLeader", () => {
  it("is the leader in the active list", () => {
    expect(directLeader("ana", USERS)).toBe("eva");
  });

  it("is null without a leader, or with one who is not in the list", () => {
    expect(directLeader("davi", USERS)).toBeNull();
    expect(directLeader("fabio", USERS)).toBeNull();
    expect(directLeader("nobody", USERS)).toBeNull();
  });
});

describe("suggestedSubordinateEntries", () => {
  it("pre-fills the direct reports as Liderados", () => {
    expect(
      suggestedSubordinateEntries({
        evaluateeId: "ana",
        users: USERS,
        subordinateCategoryId: "cat-sub",
      }),
    ).toEqual([
      { evaluatorId: "bruno", categoryId: "cat-sub" },
      { evaluatorId: "carla", categoryId: "cat-sub" },
    ]);
  });

  it("suggests nobody when Liderados is not a participating category", () => {
    expect(
      suggestedSubordinateEntries({
        evaluateeId: "ana",
        users: USERS,
        subordinateCategoryId: null,
      }),
    ).toEqual([]);
  });
});

describe("suggestedLeaderEntries", () => {
  it("pre-fills the direct leader as Líderes", () => {
    expect(
      suggestedLeaderEntries({
        evaluateeId: "ana",
        users: USERS,
        leaderCategoryId: "cat-leader",
      }),
    ).toEqual([{ evaluatorId: "eva", categoryId: "cat-leader" }]);
  });

  it("suggests nobody without a leader or without the Líderes category", () => {
    expect(
      suggestedLeaderEntries({
        evaluateeId: "davi",
        users: USERS,
        leaderCategoryId: "cat-leader",
      }),
    ).toEqual([]);
    expect(
      suggestedLeaderEntries({
        evaluateeId: "ana",
        users: USERS,
        leaderCategoryId: null,
      }),
    ).toEqual([]);
  });
});

describe("missingDirectReports", () => {
  it("names the direct reports left out of the evaluation", () => {
    expect(
      missingDirectReports({
        evaluateeId: "ana",
        users: USERS,
        evaluatorIds: ["bruno", "davi"],
      }),
    ).toEqual(["carla"]);
  });
});

describe("missingDirectLeader", () => {
  it("names the leader left out of the evaluation", () => {
    expect(
      missingDirectLeader({
        evaluateeId: "ana",
        users: USERS,
        evaluatorIds: ["bruno", "carla"],
      }),
    ).toBe("eva");
  });

  it("is null when the leader evaluates, or there is none", () => {
    expect(
      missingDirectLeader({
        evaluateeId: "ana",
        users: USERS,
        evaluatorIds: ["eva"],
      }),
    ).toBeNull();
    expect(
      missingDirectLeader({ evaluateeId: "davi", users: USERS, evaluatorIds: [] }),
    ).toBeNull();
  });
});
