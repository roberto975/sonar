import { describe, expect, it } from "vitest";

import {
  directReports,
  missingDirectReports,
  suggestedSubordinateEntries,
} from "./org-chart";

// Ana leads Bruno and Carla; Eva leads Ana.
const USERS = [
  { id: "ana", directLeaderId: "eva" },
  { id: "bruno", directLeaderId: "ana" },
  { id: "carla", directLeaderId: "ana" },
  { id: "davi", directLeaderId: null },
  { id: "eva", directLeaderId: null },
];

describe("directReports", () => {
  it("lists the people led by someone", () => {
    expect(directReports("ana", USERS)).toEqual(["bruno", "carla"]);
    expect(directReports("davi", USERS)).toEqual([]);
  });
});

describe("suggestedSubordinateEntries", () => {
  it("pre-fills the direct reports as Liderados", () => {
    expect(
      suggestedSubordinateEntries({
        evaluateeId: "ana",
        users: USERS,
        subordinateCategoryId: "cat-sub",
        excludedIds: ["eva"],
      }),
    ).toEqual([
      { evaluatorId: "bruno", categoryId: "cat-sub" },
      { evaluatorId: "carla", categoryId: "cat-sub" },
    ]);
  });

  it("leaves out the feedback owner", () => {
    const entries = suggestedSubordinateEntries({
      evaluateeId: "ana",
      users: USERS,
      subordinateCategoryId: "cat-sub",
      excludedIds: ["eva", "carla"],
    });
    expect(entries.map((e) => e.evaluatorId)).toEqual(["bruno"]);
  });

  it("suggests nobody when Liderados is not a participating category", () => {
    expect(
      suggestedSubordinateEntries({
        evaluateeId: "ana",
        users: USERS,
        subordinateCategoryId: null,
        excludedIds: [],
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
        ownerId: "eva",
      }),
    ).toEqual(["carla"]);
  });

  it("does not count the owner as missing", () => {
    expect(
      missingDirectReports({
        evaluateeId: "ana",
        users: USERS,
        evaluatorIds: ["bruno"],
        ownerId: "carla",
      }),
    ).toEqual([]);
  });
});
