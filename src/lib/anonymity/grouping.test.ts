import { describe, expect, it } from "vitest";

import {
  simulateGrouping,
  type CategoryMeta,
  type GroupingResult,
} from "./grouping";

/**
 * Cascade tests — the anonymity-critical class-grouping rule
 * (docs/ANONYMITY.md §3.5). The α–ζ scenarios below are copied verbatim
 * from the §3.5 table; the expected bucket layout is exactly what the
 * doc documents, so a failure here means `simulateGrouping` diverges
 * from the spec (and, by extension, the wizard preview would mislead the
 * admin about how the worker will group their cycle).
 *
 * Hierarchy levels follow PRODUCT.md §1 — lower = closer to the work
 * (peer < leader < manager). `self` is keyed by slug, level is irrelevant.
 */
const PEER: CategoryMeta = {
  id: "peer",
  slug: "peer",
  displayName: "Pares",
  hierarchyLevel: 10,
};
const LEADER: CategoryMeta = {
  id: "leader",
  slug: "leader",
  displayName: "Líderes",
  hierarchyLevel: 20,
};
const MANAGER: CategoryMeta = {
  id: "manager",
  slug: "manager",
  displayName: "Gestores",
  hierarchyLevel: 30,
};
const SELF: CategoryMeta = {
  id: "self",
  slug: "self",
  displayName: "Autoavaliação",
  hierarchyLevel: 0,
};
const ALL = [PEER, LEADER, MANAGER, SELF];

/** Stable, comparable view of the resulting buckets. */
function summary(result: GroupingResult): string[] {
  return result.buckets
    .map((b) => `${b.kind}|${b.label}|${b.count}`)
    .sort();
}

describe("simulateGrouping — ANONYMITY.md §3.5 canonical scenarios", () => {
  it("α: 5 pares + 5 líderes + 1 gestor + self → Self / Pares (5) / Líderes + Gestores (6)", () => {
    const r = simulateGrouping({
      countsByCategoryId: { peer: 5, leader: 5, manager: 1 },
      categories: ALL,
      hasSelfAssessment: true,
    });
    expect(summary(r)).toEqual([
      "category|Líderes + Gestores|6",
      "category|Pares|5",
      "self|Autoavaliação|1",
    ]);
    expect(r.minimumMet).toBe(true);
  });

  it("β: 1 par + 5 líderes + 5 gestores + self → Self / Pares + Líderes (6) / Gestores (5)", () => {
    const r = simulateGrouping({
      countsByCategoryId: { peer: 1, leader: 5, manager: 5 },
      categories: ALL,
      hasSelfAssessment: true,
    });
    expect(summary(r)).toEqual([
      "category|Gestores|5",
      "category|Pares + Líderes|6",
      "self|Autoavaliação|1",
    ]);
  });

  it("γ: 2 pares + 1 líder + 5 gestores + self → Self / Pares + Líderes (3) / Gestores (5)", () => {
    const r = simulateGrouping({
      countsByCategoryId: { peer: 2, leader: 1, manager: 5 },
      categories: ALL,
      hasSelfAssessment: true,
    });
    expect(summary(r)).toEqual([
      "category|Gestores|5",
      "category|Pares + Líderes|3",
      "self|Autoavaliação|1",
    ]);
  });

  it("δ: 1 par + 1 líder + 1 gestor + self → Self / Pares + Líderes + Gestores (3)", () => {
    const r = simulateGrouping({
      countsByCategoryId: { peer: 1, leader: 1, manager: 1 },
      categories: ALL,
      hasSelfAssessment: true,
    });
    expect(summary(r)).toEqual([
      "category|Pares + Líderes + Gestores|3",
      "self|Autoavaliação|1",
    ]);
  });

  it("ε: 5 pares + 5 líderes + 5 gestores + self → all separate", () => {
    const r = simulateGrouping({
      countsByCategoryId: { peer: 5, leader: 5, manager: 5 },
      categories: ALL,
      hasSelfAssessment: true,
    });
    expect(summary(r)).toEqual([
      "category|Gestores|5",
      "category|Líderes|5",
      "category|Pares|5",
      "self|Autoavaliação|1",
    ]);
  });

  it("ζ: 1 par + self only → report not generated (minimum not met)", () => {
    const r = simulateGrouping({
      countsByCategoryId: { peer: 1 },
      categories: ALL,
      hasSelfAssessment: true,
    });
    expect(r.minimumMet).toBe(false);
    expect(r.totalNonSelf).toBe(1);
    expect(r.buckets.filter((b) => b.kind !== "self")).toHaveLength(0);
  });
});

describe("simulateGrouping — invariants", () => {
  it("self always its own bucket when hasSelfAssessment", () => {
    const r = simulateGrouping({
      countsByCategoryId: { peer: 5 },
      categories: ALL,
      hasSelfAssessment: true,
    });
    expect(r.buckets.some((b) => b.kind === "self" && b.count === 1)).toBe(true);
  });

  it("no self bucket when hasSelfAssessment is false", () => {
    const r = simulateGrouping({
      countsByCategoryId: { peer: 5 },
      categories: ALL,
      hasSelfAssessment: false,
    });
    expect(r.buckets.some((b) => b.kind === "self")).toBe(false);
  });

  it("a category with ≥3 stands alone", () => {
    const r = simulateGrouping({
      countsByCategoryId: { peer: 3 },
      categories: ALL,
      hasSelfAssessment: false,
    });
    expect(summary(r)).toEqual(["category|Pares|3"]);
  });

  it("general bucket only when its total ≥2", () => {
    const r = simulateGrouping({
      countsByCategoryId: { peer: 1, manager: 1 },
      categories: [PEER, MANAGER, SELF],
      hasSelfAssessment: false,
    });
    expect(r.minimumMet).toBe(true);
    expect(r.buckets.some((b) => b.kind === "general")).toBe(true);
  });

  it("below the floor (<2 non-self) → minimumMet false", () => {
    const r = simulateGrouping({
      countsByCategoryId: { peer: 1 },
      categories: ALL,
      hasSelfAssessment: true,
    });
    expect(r.minimumMet).toBe(false);
  });

  it("empty input → no buckets, minimum not met", () => {
    const r = simulateGrouping({
      countsByCategoryId: {},
      categories: ALL,
      hasSelfAssessment: false,
    });
    expect(r.buckets).toHaveLength(0);
    expect(r.minimumMet).toBe(false);
  });
});
