import { describe, expect, it } from "vitest";

import {
  simulateGrouping,
  type CategoryMeta,
  type GroupingResult,
} from "./grouping";

/**
 * Grouping tests — the anonymity-critical class-grouping rule
 * (docs/ANONYMITY.md §3.5). The α–ζ scenarios below are copied verbatim
 * from the §3.5 table; the expected bucket layout is exactly what the doc
 * documents, so a failure here means `simulateGrouping` diverges from the
 * spec (and, by extension, the wizard preview would mislead the admin about
 * how the worker will group their cycle).
 *
 * The rule is a partition optimizer (rewritten 2026-06-05): buckets are
 * contiguous runs of categories in hierarchy order, every run ≥3, choosing
 * the most COHERENT partition (smallest widest run) first. See §3.5.
 *
 * Hierarchy levels follow PRODUCT.md §1 — lower = closer to the work. `self`
 * is keyed by slug; its level is irrelevant (never grouped).
 */
const LIDERADOS: CategoryMeta = {
  id: "liderados",
  slug: "liderados",
  displayName: "Liderados",
  hierarchyLevel: 10,
};
const PARES: CategoryMeta = {
  id: "pares",
  slug: "pares",
  displayName: "Pares",
  hierarchyLevel: 20,
};
const LIDERES: CategoryMeta = {
  id: "lideres",
  slug: "lideres",
  displayName: "Líderes",
  hierarchyLevel: 30,
};
const GESTORES: CategoryMeta = {
  id: "gestores",
  slug: "gestores",
  displayName: "Gestores",
  hierarchyLevel: 40,
};
const SELF: CategoryMeta = {
  id: "self",
  slug: "self",
  displayName: "Autoavaliação",
  hierarchyLevel: 0,
};
const ALL = [LIDERADOS, PARES, LIDERES, GESTORES, SELF];

/** Stable, comparable view of the resulting buckets. */
function summary(result: GroupingResult): string[] {
  return result.buckets.map((b) => `${b.kind}|${b.label}|${b.count}`).sort();
}

describe("simulateGrouping — ANONYMITY.md §3.5 canonical scenarios", () => {
  it("α: 3 pares + 2 líderes + 1 gestor + self → Self / Pares (3) / Líderes + Gestores (3)", () => {
    // A self-sufficient strong category (Pares=3) stays its OWN bucket; the
    // two weak leadership categories pool together to clear ≥3. The earlier
    // greedy rule wrongly dissolved Pares into a single 6-blob.
    const r = simulateGrouping({
      countsByCategoryId: { pares: 3, lideres: 2, gestores: 1 },
      categories: ALL,
      hasSelfAssessment: true,
    });
    expect(summary(r)).toEqual([
      "category|Líderes + Gestores|3",
      "category|Pares|3",
      "self|Autoavaliação|1",
    ]);
    expect(r.minimumMet).toBe(true);
  });

  it("β: 2 liderados + 2 pares + 2 líderes + 2 gestores → Liderados + Pares (4) / Líderes + Gestores (4)", () => {
    // No category clears ≥3 alone, so the line splits into the two tightest
    // contiguous runs: the "below/peer" cluster and the "above" cluster.
    const r = simulateGrouping({
      countsByCategoryId: { liderados: 2, pares: 2, lideres: 2, gestores: 2 },
      categories: ALL,
      hasSelfAssessment: false,
    });
    expect(summary(r)).toEqual([
      "category|Liderados + Pares|4",
      "category|Líderes + Gestores|4",
    ]);
    expect(r.minimumMet).toBe(true);
  });

  it("γ: 3 liderados + 3 pares + 3 líderes + 3 gestores → all four separate", () => {
    const r = simulateGrouping({
      countsByCategoryId: { liderados: 3, pares: 3, lideres: 3, gestores: 3 },
      categories: ALL,
      hasSelfAssessment: false,
    });
    expect(summary(r)).toEqual([
      "category|Gestores|3",
      "category|Liderados|3",
      "category|Líderes|3",
      "category|Pares|3",
    ]);
  });

  it("δ: 3 liderados + 2 pares + 1 líder + 2 gestores → Liderados + Pares (5) / Líderes + Gestores (3)", () => {
    // Coherence first: isolating Liderados(3) is possible, but it would force
    // a wide Pares+Líderes+Gestores(5) blend (span 20). The tighter
    // below/above split (each span 10) wins.
    const r = simulateGrouping({
      countsByCategoryId: { liderados: 3, pares: 2, lideres: 1, gestores: 2 },
      categories: ALL,
      hasSelfAssessment: false,
    });
    expect(summary(r)).toEqual([
      "category|Liderados + Pares|5",
      "category|Líderes + Gestores|3",
    ]);
  });

  it("ε: 1 liderado + 1 par + 1 líder + 1 gestor + self → Self / single pooled bucket (4)", () => {
    // Data too thin to split: no contiguous run can reach ≥3 except the whole
    // line, so everything pools into one bucket (privacy over resolution).
    const r = simulateGrouping({
      countsByCategoryId: { liderados: 1, pares: 1, lideres: 1, gestores: 1 },
      categories: ALL,
      hasSelfAssessment: true,
    });
    expect(summary(r)).toEqual([
      "category|Liderados + Pares + Líderes + Gestores|4",
      "self|Autoavaliação|1",
    ]);
  });

  it("ζ: 1 par + self only → report not generated (minimum not met)", () => {
    const r = simulateGrouping({
      countsByCategoryId: { pares: 1 },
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
      countsByCategoryId: { pares: 5 },
      categories: ALL,
      hasSelfAssessment: true,
    });
    expect(r.buckets.some((b) => b.kind === "self" && b.count === 1)).toBe(true);
  });

  it("no self bucket when hasSelfAssessment is false", () => {
    const r = simulateGrouping({
      countsByCategoryId: { pares: 5 },
      categories: ALL,
      hasSelfAssessment: false,
    });
    expect(r.buckets.some((b) => b.kind === "self")).toBe(false);
  });

  it("a category with ≥3 stands alone", () => {
    const r = simulateGrouping({
      countsByCategoryId: { pares: 3 },
      categories: ALL,
      hasSelfAssessment: false,
    });
    expect(summary(r)).toEqual(["category|Pares|3"]);
  });

  it("a lone category with exactly 2 falls to Geral, not its own bucket", () => {
    const r = simulateGrouping({
      countsByCategoryId: { pares: 2 },
      categories: ALL,
      hasSelfAssessment: false,
    });
    expect(summary(r)).toEqual(["general|Geral (Pares)|2"]);
    expect(r.minimumMet).toBe(true);
  });

  it("general bucket when the non-self total is exactly 2 across categories", () => {
    const r = simulateGrouping({
      countsByCategoryId: { liderados: 1, gestores: 1 },
      categories: [LIDERADOS, GESTORES, SELF],
      hasSelfAssessment: false,
    });
    expect(r.minimumMet).toBe(true);
    expect(summary(r)).toEqual(["general|Geral (Liderados + Gestores)|2"]);
  });

  it("below the floor (<2 non-self) → minimumMet false", () => {
    const r = simulateGrouping({
      countsByCategoryId: { pares: 1 },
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

  it("every category bucket holds ≥3 — the anonymity floor per pooled score", () => {
    // Exhaustive guard across 1–4 respondents in each of the four categories:
    // the partition rule must never emit a category bucket below 3.
    const cats = [LIDERADOS, PARES, LIDERES, GESTORES];
    for (let a = 1; a <= 4; a++)
      for (let b = 1; b <= 4; b++)
        for (let c = 1; c <= 4; c++)
          for (let d = 1; d <= 4; d++) {
            const r = simulateGrouping({
              countsByCategoryId: {
                liderados: a,
                pares: b,
                lideres: c,
                gestores: d,
              },
              categories: cats,
              hasSelfAssessment: false,
            });
            for (const bucket of r.buckets) {
              if (bucket.kind === "category") {
                expect(bucket.count).toBeGreaterThanOrEqual(3);
              }
            }
          }
  });
});
