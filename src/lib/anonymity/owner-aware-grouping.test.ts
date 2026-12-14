import { describe, expect, it } from "vitest";

import {
  simulateGrouping,
  type CategoryMeta,
  type GroupingBucket,
  type GroupingResult,
} from "./grouping";
import { planEvaluateeResponses, type PendingAnswer } from "./response-planning";

/**
 * The grouping rule when the feedback owner answers among the anonymous
 * evaluators (decision 14/12/2026, docs/ANONYMITY.md §3.13). PRIVACY-CRITICAL.
 *
 * The owner reads the report and knows their own answers, so they can
 * subtract them from every number of the group those answers fell in. The
 * rule pinned here: the owner's own answer does not count toward the floors
 * of that group, and of that group only.
 *   - report: ≥2 anonymous respondents besides the owner;
 *   - the owner's group stands as a bucket only with ≥3 besides the owner;
 *   - every other group keeps the ≥3 of §3.5.
 *
 * Four layers: named cases, invariants over every composition of a grid,
 * the counts the decision was made on (so the figures in the decision
 * record stay reproducible), and the planning of the rows the worker
 * writes.
 */

const LIDERADOS: CategoryMeta = {
  id: "liderados",
  slug: "subordinate",
  displayName: "Liderados",
  hierarchyLevel: 10,
};
const PARES: CategoryMeta = {
  id: "pares",
  slug: "peer",
  displayName: "Pares",
  hierarchyLevel: 20,
};
const LIDERES: CategoryMeta = {
  id: "lideres",
  slug: "leader",
  displayName: "Líderes",
  hierarchyLevel: 30,
};
const GESTORES: CategoryMeta = {
  id: "gestores",
  slug: "manager",
  displayName: "Gestores",
  hierarchyLevel: 40,
};
const SELF: CategoryMeta = {
  id: "self",
  slug: "self",
  displayName: "Autoavaliação",
  hierarchyLevel: 0,
};
const CATEGORIES = [LIDERADOS, PARES, LIDERES, GESTORES, SELF];
const ANONYMOUS_IDS = [LIDERADOS.id, PARES.id, LIDERES.id, GESTORES.id];

/** In every case below the owner is one of the evaluatee's leaders. */
const OWNER_CATEGORY = LIDERES.id;

type Counts = Partial<Record<string, number>>;

function group(counts: Counts, ownerAnonymousCategoryId: string | null) {
  return simulateGrouping({
    countsByCategoryId: counts as Record<string, number>,
    categories: CATEGORIES,
    hasSelfAssessment: false,
    ownerAnonymousCategoryId,
  });
}

function total(counts: Counts): number {
  return ANONYMOUS_IDS.reduce((sum, id) => sum + (counts[id] ?? 0), 0);
}

/** The category ids pooled in a bucket, in hierarchy order. */
function membersOf(bucket: GroupingBucket): string[] {
  if (bucket.kind === "category") {
    const ids = [bucket.receivingCategoryId, ...bucket.absorbedCategoryIds];
    return ANONYMOUS_IDS.filter((id) => ids.includes(id));
  }
  if (bucket.kind === "general") return bucket.composedFromCategoryIds;
  return [];
}

function summary(result: GroupingResult): string[] {
  return result.buckets.map((b) => `${b.kind}|${b.label}|${b.count}`);
}

/** Comparable shape of a result: "none", "general", or the runs. */
function layout(result: GroupingResult): string {
  if (!result.minimumMet) return "none";
  if (result.buckets.some((b) => b.kind === "general")) return "general";
  return result.buckets.map((b) => membersOf(b).join("+")).join(" | ");
}

/** How many OTHER people share the owner's group; null without a report. */
function othersWithOwner(result: GroupingResult): number | null {
  if (!result.minimumMet) return null;
  const bucket = result.buckets.find((b) =>
    membersOf(b).includes(OWNER_CATEGORY),
  );
  return bucket ? bucket.count - 1 : null;
}

describe("the feedback owner answers among the anonymous evaluators", () => {
  it("owner + 1 other: no report (the remainder would be one person)", () => {
    const result = group({ lideres: 1, pares: 1 }, OWNER_CATEGORY);
    expect(result.minimumMet).toBe(false);
    expect(result.buckets).toEqual([]);
    expect(result.totalNonSelf).toBe(2);
  });

  it("owner + 2 others: Geral, holding the three", () => {
    const result = group({ lideres: 1, pares: 2 }, OWNER_CATEGORY);
    expect(result.minimumMet).toBe(true);
    expect(summary(result)).toEqual(["general|Geral (Pares + Líderes)|3"]);
  });

  it("owner + 2 others, from two categories: Geral too", () => {
    const result = group({ lideres: 1, pares: 1, gestores: 1 }, OWNER_CATEGORY);
    expect(summary(result)).toEqual([
      "general|Geral (Pares + Líderes + Gestores)|3",
    ]);
  });

  it("owner + 3 others: one named group of four", () => {
    const result = group({ lideres: 1, pares: 3 }, OWNER_CATEGORY);
    expect(summary(result)).toEqual(["category|Pares + Líderes|4"]);
  });

  it("widens the owner's group when only 2 others would share it", () => {
    const counts = { liderados: 3, pares: 2, lideres: 1 };
    expect(summary(group(counts, null))).toEqual([
      "category|Liderados|3",
      "category|Pares + Líderes|3",
    ]);
    expect(summary(group(counts, OWNER_CATEGORY))).toEqual([
      "category|Liderados + Pares + Líderes|6",
    ]);
  });

  it("a category of 3 that includes the owner does not stand alone", () => {
    const counts = { pares: 3, lideres: 3 };
    expect(summary(group(counts, null))).toEqual([
      "category|Pares|3",
      "category|Líderes|3",
    ]);
    expect(summary(group(counts, OWNER_CATEGORY))).toEqual([
      "category|Pares + Líderes|6",
    ]);
  });

  it("with 3 others in the owner's own category, it stands alone", () => {
    const result = group({ pares: 3, lideres: 4 }, OWNER_CATEGORY);
    expect(summary(result)).toEqual(["category|Pares|3", "category|Líderes|4"]);
  });

  it("leaves the groups the owner is not in at 3", () => {
    const result = group(
      { liderados: 3, pares: 3, lideres: 4, gestores: 3 },
      OWNER_CATEGORY,
    );
    expect(summary(result)).toEqual([
      "category|Liderados|3",
      "category|Pares|3",
      "category|Líderes|4",
      "category|Gestores|3",
    ]);
  });

  it("prefers the tighter neighbor for the owner's group", () => {
    // Líderes (owner + 1) must pool. Gestores (2) cannot stand alone either,
    // so the two upper categories close together and the lower ones stay pure.
    const result = group(
      { liderados: 3, pares: 3, lideres: 2, gestores: 2 },
      OWNER_CATEGORY,
    );
    expect(summary(result)).toEqual([
      "category|Liderados|3",
      "category|Pares|3",
      "category|Líderes + Gestores|4",
    ]);
  });

  it("ignores an owner category nobody answered in, and a structural one", () => {
    const counts = { pares: 3 };
    const plain = summary(group(counts, null));
    expect(summary(group(counts, OWNER_CATEGORY))).toEqual(plain);
    expect(summary(group(counts, SELF.id))).toEqual(plain);
    expect(summary(group(counts, "not-a-category"))).toEqual(plain);
  });

  it("keeps the self bucket apart, as always", () => {
    const result = simulateGrouping({
      countsByCategoryId: { self: 1, lideres: 1, pares: 3 },
      categories: CATEGORIES,
      hasSelfAssessment: true,
      ownerAnonymousCategoryId: OWNER_CATEGORY,
    });
    expect(summary(result)).toEqual([
      "self|Autoavaliação|1",
      "category|Pares + Líderes|4",
    ]);
  });
});

/** Every composition of the grid, with the owner among the leaders. */
function compositions(max: {
  liderados: number;
  pares: number;
  lideres: number;
  gestores: number;
}): Counts[] {
  const all: Counts[] = [];
  for (let liderados = 0; liderados <= max.liderados; liderados++)
    for (let pares = 0; pares <= max.pares; pares++)
      for (let lideres = 1; lideres <= max.lideres; lideres++)
        for (let gestores = 0; gestores <= max.gestores; gestores++)
          all.push({ liderados, pares, lideres, gestores });
  return all;
}

describe("invariants over every composition (0–4 liderados, 0–4 pares, 1–3 líderes, 0–4 gestores)", () => {
  const grid = compositions({ liderados: 4, pares: 4, lideres: 3, gestores: 4 });

  it("covers 375 compositions", () => {
    expect(grid).toHaveLength(375);
  });

  it("no report below 2 respondents besides the owner", () => {
    for (const counts of grid) {
      if (total(counts) - 1 >= 2) continue;
      const result = group(counts, OWNER_CATEGORY);
      expect(result.minimumMet, JSON.stringify(counts)).toBe(false);
      expect(result.buckets, JSON.stringify(counts)).toEqual([]);
    }
  });

  it("exactly 2 besides the owner pool into one Geral with everyone", () => {
    for (const counts of grid) {
      if (total(counts) - 1 !== 2) continue;
      const result = group(counts, OWNER_CATEGORY);
      expect(result.buckets, JSON.stringify(counts)).toHaveLength(1);
      const [bucket] = result.buckets;
      expect(bucket?.kind, JSON.stringify(counts)).toBe("general");
      expect(bucket?.count, JSON.stringify(counts)).toBe(total(counts));
    }
  });

  it("from 3 besides the owner on: every answer is in exactly one group, and every group clears 3 without the owner's answer", () => {
    for (const counts of grid) {
      if (total(counts) - 1 < 3) continue;
      const label = JSON.stringify(counts);
      const result = group(counts, OWNER_CATEGORY);
      expect(result.minimumMet, label).toBe(true);

      const active = ANONYMOUS_IDS.filter((id) => (counts[id] ?? 0) > 0);
      const placed = result.buckets.flatMap(membersOf);
      expect([...placed].sort(), label).toEqual([...active].sort());

      for (const bucket of result.buckets) {
        expect(bucket.kind, label).toBe("category");
        const members = membersOf(bucket);
        const respondents = members.reduce(
          (sum, id) => sum + (counts[id] ?? 0),
          0,
        );
        expect(bucket.count, label).toBe(respondents);
        const besidesOwner =
          respondents - (members.includes(OWNER_CATEGORY) ? 1 : 0);
        expect(besidesOwner, label).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it("changes nothing when the §3.5 grouping already leaves 3 others with the owner", () => {
    for (const counts of grid) {
      const plain = group(counts, null);
      const others = othersWithOwner(plain);
      if (others === null || others < 3) continue;
      expect(group(counts, OWNER_CATEGORY), JSON.stringify(counts)).toEqual(
        plain,
      );
    }
  });
});

describe("the counts the decision was made on (CLAUDE.md §6, 14/12/2026)", () => {
  // 0–4 liderados, 0–4 pares, 1–2 líderes (the owner among them), 0–3 gestores.
  const grid = compositions({ liderados: 4, pares: 4, lideres: 2, gestores: 3 });

  function tally(ownerCategoryId: string | null) {
    const counted = { oneOther: 0, twoOthers: 0, twoOthersOutsideGeral: 0 };
    for (const counts of grid) {
      const result = group(counts, ownerCategoryId);
      const others = othersWithOwner(result);
      if (others === 1) counted.oneOther++;
      if (others === 2) {
        counted.twoOthers++;
        if (layout(result) !== "general") counted.twoOthersOutsideGeral++;
      }
    }
    return counted;
  }

  it("is a grid of 200 compositions", () => {
    expect(grid).toHaveLength(200);
  });

  it("under §3.5 alone, the owner would read one person's answers in 4 and be left with a pair in 62", () => {
    expect(tally(null)).toEqual({
      oneOther: 4,
      twoOthers: 62,
      twoOthersOutsideGeral: 62,
    });
  });

  it("with the owner's answer out of the count: never one person, a pair in 9, always as Geral", () => {
    expect(tally(OWNER_CATEGORY)).toEqual({
      oneOther: 0,
      twoOthers: 9,
      twoOthersOutsideGeral: 0,
    });
  });

  it("costs 4 reports and widens the groups of 62 compositions", () => {
    let lostReport = 0;
    let widened = 0;
    for (const counts of grid) {
      const plain = group(counts, null);
      const aware = group(counts, OWNER_CATEGORY);
      if (plain.minimumMet && !aware.minimumMet) lostReport++;
      else if (layout(plain) !== layout(aware)) widened++;
    }
    expect({ lostReport, widened }).toEqual({ lostReport: 4, widened: 62 });
  });
});

describe("planning the answers when the owner answered anonymously", () => {
  function answers(slug: string, respondents: number): PendingAnswer[] {
    return Array.from({ length: respondents }, (_, index) => ({
      snapshotQuestionId: "q1",
      snapshotSectionId: null,
      evaluatorRoleSlug: slug,
      score: 3 + (index % 3),
      comment: null,
    }));
  }

  function plan(counts: Counts) {
    return planEvaluateeResponses({
      cycleId: "c",
      evaluateeId: "e",
      pendingAnswers: [
        ...answers(PARES.slug, counts.pares ?? 0),
        ...answers(LIDERES.slug, counts.lideres ?? 0),
      ],
      completedCountsByCategoryId: counts as Record<string, number>,
      categories: CATEGORIES,
      hasSelfAssessment: false,
      ownerAnonymousCategoryId: OWNER_CATEGORY,
    });
  }

  it("owner + 1 other: nothing is written, the owner's answers included", () => {
    const result = plan({ lideres: 1, pares: 1 });
    expect(result.rows).toEqual([]);
    expect(result.omitted).toBe(2);
    expect(result.buckets).toEqual([]);
    // The verdict the worker persists (cycle_report_meta.quorum_met).
    expect(result.quorumMet).toBe(false);
  });

  it("owner + 2 others: three rows under the same slug, one bucket of 3", () => {
    const result = plan({ lideres: 1, pares: 2 });
    expect(result.rows.map((row) => row.evaluatorRole)).toEqual([
      "general",
      "general",
      "general",
    ]);
    expect(result.omitted).toBe(0);
    expect(result.buckets).toEqual([
      { slug: "general", label: "Geral (Pares + Líderes)", count: 3 },
    ]);
    expect(result.quorumMet).toBe(true);
  });

  it("owner + 3 others: the owner's row carries the group's slug, like the rest", () => {
    const result = plan({ lideres: 1, pares: 3 });
    expect(new Set(result.rows.map((row) => row.evaluatorRole))).toEqual(
      new Set([PARES.slug]),
    );
    expect(result.rows).toHaveLength(4);
    expect(result.buckets).toEqual([
      { slug: PARES.slug, label: "Pares + Líderes", count: 4 },
    ]);
  });
});
