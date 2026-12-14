import { describe, expect, it } from "vitest";

import {
  simulateGrouping,
  type CategoryMeta,
  type GroupingResult,
} from "./grouping";
import {
  planEvaluateeResponses,
  type PendingAnswer,
} from "./response-planning";

/**
 * Sonar — grouping-finalization tests. PRIVACY-CRITICAL (docs/ANONYMITY.md
 * §3.5, §3.9-§3.10).
 *
 * These pin decision 2026-06-09 (Option 3): the §3.5 grouping is applied
 * EXACTLY ONCE per evaluatee, at cycle close, over the FINAL set of
 * respondents. The motivating bug ("scenario B") was the OLD incremental
 * design — the shuffle ran daily and stamped `responses.evaluator_role` on
 * whatever counts existed that day, immutably. Because completed counts only
 * grow, a category crossing 2→3 mid-window left an immutable count-1 bucket in
 * the final report → a read-time breach of the ≥3 anonymity floor.
 *
 * The contract these tests defend, in priority order:
 *   1. ANONYMITY FIRST — no non-self bucket is ever exposed below the §3.5
 *      floor (category buckets ≥3; the synthetic "Geral" only at the absolute
 *      floor of 2). The survey must NOT depend on everyone responding: when a
 *      planned respondent is missing, the rest re-pool so no one is exposed.
 *   2. COHERENCE SECOND — among anonymity-safe partitions, the most coherent
 *      (tightest hierarchy span) wins.
 *
 * Counting note: each respondent here answers exactly ONE question, so the
 * number of rows carrying a given post-grouping slug equals the number of
 * respondents pooled into that bucket — which is what the floor is about.
 */

const PEER: CategoryMeta = { id: "peer", slug: "peer", displayName: "Pares", hierarchyLevel: 20 };
const LEADER: CategoryMeta = { id: "leader", slug: "leader", displayName: "Líderes", hierarchyLevel: 30 };
const MANAGER: CategoryMeta = { id: "manager", slug: "manager", displayName: "Gestores", hierarchyLevel: 40 };
const PANEL = [PEER, LEADER, MANAGER];

/** `n` respondents of one category, each answering a single (unique) question. */
function answers(slug: string, n: number): PendingAnswer[] {
  return Array.from({ length: n }, (_, i) => ({
    snapshotQuestionId: `${slug}-${i}`,
    snapshotSectionId: null,
    evaluatorRoleSlug: slug,
    score: 3,
    comment: null,
  }));
}

/** Respondents pooled into each final slug (1 answer per respondent). */
function respondentsPerSlug(
  rows: { evaluatorRole: string }[],
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const row of rows) out[row.evaluatorRole] = (out[row.evaluatorRole] ?? 0) + 1;
  return out;
}

/** ANONYMITY-FIRST invariant: every emitted non-self bucket honors the floor —
 *  category buckets ≥3, the synthetic "Geral" ≥2 (the absolute floor). */
function assertAnonymitySafe(result: GroupingResult): void {
  for (const bucket of result.buckets) {
    if (bucket.kind === "self") continue;
    if (bucket.kind === "general") expect(bucket.count).toBeGreaterThanOrEqual(2);
    else expect(bucket.count).toBeGreaterThanOrEqual(3);
  }
}

describe("grouping finalized once at close — reproduces scenario B", () => {
  it("OLD incremental application leaks a count-1 bucket; ONE pass at close does not", () => {
    // Panel: 3 peers + 3 leaders. They trickle in across two daily shuffle
    // runs, the way the OLD design processed them.

    // Run 1 (day 1): 2 peers + 3 leaders have completed so far. peer(2) can't
    // stand alone, so it pools with leaders → receiver "leader".
    const run1 = planEvaluateeResponses({
      cycleId: "c",
      evaluateeId: "e",
      completedCountsByCategoryId: { peer: 2, leader: 3 },
      categories: PANEL,
      hasSelfAssessment: false,
      pendingAnswers: [...answers("peer", 2), ...answers("leader", 3)],
    });
    // Run 2 (day 2): the 3rd peer completes. Cumulative peer(3) now stands
    // alone → this one answer is stamped "peer".
    const run2 = planEvaluateeResponses({
      cycleId: "c",
      evaluateeId: "e",
      completedCountsByCategoryId: { peer: 3, leader: 3 },
      categories: PANEL,
      hasSelfAssessment: false,
      pendingAnswers: answers("peer", 1),
    });

    // The immutable `responses` table would accumulate both runs:
    const oldStored = [...run1.rows, ...run2.rows];
    const oldBuckets = respondentsPerSlug(oldStored);
    // THE BUG: a "peer" bucket backed by a single respondent — below the ≥3
    // floor, exposing that lone peer in the final report.
    expect(oldBuckets.peer).toBe(1);

    // THE FIX: finalize once, at close, over the final counts {peer:3,leader:3}.
    const finalized = planEvaluateeResponses({
      cycleId: "c",
      evaluateeId: "e",
      completedCountsByCategoryId: { peer: 3, leader: 3 },
      categories: PANEL,
      hasSelfAssessment: false,
      pendingAnswers: [...answers("peer", 3), ...answers("leader", 3)],
    });
    const newBuckets = respondentsPerSlug(finalized.rows);
    expect(newBuckets).toEqual({ peer: 3, leader: 3 });
    // Every final bucket honors the floor.
    for (const count of Object.values(newBuckets)) {
      expect(count).toBeGreaterThanOrEqual(3);
    }
  });
});

describe("grouping finalized once at close — a missing respondent re-pools", () => {
  it("3 peers + 3 leaders + 1 manager, but 1 peer never responds → all pool, nobody exposed", () => {
    // Final responders: 2 peers, 3 leaders, 1 manager. peer(2) and manager(1)
    // can't stand alone, and no contiguous run except the whole line clears
    // ≥3 → single pooled bucket.
    const counts = { peer: 2, leader: 3, manager: 1 };
    const result = simulateGrouping({
      countsByCategoryId: counts,
      categories: PANEL,
      hasSelfAssessment: false,
    });

    // ANONYMITY FIRST: nobody below the floor; no standalone "Pares" of 2.
    assertAnonymitySafe(result);
    expect(result.buckets).toHaveLength(1);
    expect(result.buckets.some((b) => b.kind === "category" && b.label === "Pares")).toBe(false);

    const bucket = result.buckets[0]!;
    expect(bucket.kind).toBe("category");
    expect(bucket.label).toBe("Pares + Líderes + Gestores");
    expect(bucket.count).toBe(6);

    // No answer is dropped (total 6 ≥ floor), and every answer lands in the
    // single pooled bucket (receiver = the most-populous category, leader).
    const { rows, omitted } = planEvaluateeResponses({
      cycleId: "c",
      evaluateeId: "e",
      completedCountsByCategoryId: counts,
      categories: PANEL,
      hasSelfAssessment: false,
      pendingAnswers: [
        ...answers("peer", 2),
        ...answers("leader", 3),
        ...answers("manager", 1),
      ],
    });
    expect(omitted).toBe(0);
    expect(rows).toHaveLength(6);
    expect(respondentsPerSlug(rows)).toEqual({ leader: 6 });
  });

  it("same panel, everyone responds → peers stand alone, manager pools up (coherence)", () => {
    // Contrast: with all 7 (3 peers, 3 leaders, 1 manager), peer(3) is
    // self-sufficient and stays pure; manager(1) pools with leaders.
    const result = simulateGrouping({
      countsByCategoryId: { peer: 3, leader: 3, manager: 1 },
      categories: PANEL,
      hasSelfAssessment: false,
    });
    assertAnonymitySafe(result);
    expect(
      result.buckets.map((b) => (b.kind === "category" ? { label: b.label, count: b.count } : b)),
    ).toEqual([
      { label: "Pares", count: 3 },
      { label: "Líderes + Gestores", count: 4 },
    ]);
  });
});

describe("grouping finalized once at close — anonymity floor", () => {
  it("a panel that clears the floor but forms no ≥3 run pools into Geral (≥2)", () => {
    // peer(1) + leader(1): total 2, above the absolute floor but no ≥3 run.
    const result = simulateGrouping({
      countsByCategoryId: { peer: 1, leader: 1 },
      categories: PANEL,
      hasSelfAssessment: false,
    });
    assertAnonymitySafe(result);
    expect(result.buckets).toHaveLength(1);
    expect(result.buckets[0]!.kind).toBe("general");
    expect(result.buckets[0]!.count).toBe(2);
  });

  it("a genuinely lone respondent at close is dropped — anonymity over completeness", () => {
    // At close this is the FINAL count, so the single peer cannot be
    // anonymized and is omitted (no report below 2 non-self).
    const { rows, omitted } = planEvaluateeResponses({
      cycleId: "c",
      evaluateeId: "e",
      completedCountsByCategoryId: { peer: 1 },
      categories: PANEL,
      hasSelfAssessment: false,
      pendingAnswers: answers("peer", 1),
    });
    expect(rows).toHaveLength(0);
    expect(omitted).toBe(1);
  });
});

describe("bucket composition returned for cycle_report_meta (decision 2026-06-10)", () => {
  it("2026-06-10 smoke-test scenario: 2 peers + 2 leaders + 1 manager → one labeled pool", () => {
    // The report previously showed NOTHING about who fed the numbers; the
    // evaluatee must see "Pares + Líderes + Gestores (5)" even though no
    // category stands alone. slug = receiver (tie 2×2 → lower hierarchy =
    // peer), matching what the planned rows carry.
    const { rows, buckets } = planEvaluateeResponses({
      cycleId: "c",
      evaluateeId: "e",
      completedCountsByCategoryId: { peer: 2, leader: 2, manager: 1 },
      categories: PANEL,
      hasSelfAssessment: true,
      pendingAnswers: [
        ...answers("peer", 2),
        ...answers("leader", 2),
        ...answers("manager", 1),
        ...answers("self", 1),
      ],
    });
    expect(buckets).toEqual([
      { slug: "peer", label: "Pares + Líderes + Gestores", count: 5 },
    ]);
    // self never appears in the composition (structural, the evaluatee knows
    // their own answer) and the slug matches the stored rows.
    expect(respondentsPerSlug(rows)).toEqual({ peer: 5, self: 1 });
  });

  it("standalone + pooled buckets come back in hierarchy order with combined labels", () => {
    const { buckets } = planEvaluateeResponses({
      cycleId: "c",
      evaluateeId: "e",
      completedCountsByCategoryId: { peer: 3, leader: 3, manager: 1 },
      categories: PANEL,
      hasSelfAssessment: false,
      pendingAnswers: [
        ...answers("peer", 3),
        ...answers("leader", 3),
        ...answers("manager", 1),
      ],
    });
    expect(buckets).toEqual([
      { slug: "peer", label: "Pares", count: 3 },
      { slug: "leader", label: "Líderes + Gestores", count: 4 },
    ]);
  });

  it("the synthetic Geral pool carries slug 'general' and its composition label", () => {
    const { buckets } = planEvaluateeResponses({
      cycleId: "c",
      evaluateeId: "e",
      completedCountsByCategoryId: { peer: 1, leader: 1 },
      categories: PANEL,
      hasSelfAssessment: false,
      pendingAnswers: [...answers("peer", 1), ...answers("leader", 1)],
    });
    expect(buckets).toHaveLength(1);
    expect(buckets[0]!.slug).toBe("general");
    expect(buckets[0]!.count).toBe(2);
  });

  it("below the absolute floor nothing is emitted — no buckets either", () => {
    const { buckets } = planEvaluateeResponses({
      cycleId: "c",
      evaluateeId: "e",
      completedCountsByCategoryId: { peer: 1 },
      categories: PANEL,
      hasSelfAssessment: false,
      pendingAnswers: answers("peer", 1),
    });
    expect(buckets).toEqual([]);
  });
});
