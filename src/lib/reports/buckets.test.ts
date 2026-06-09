import { describe, expect, it } from "vitest";

import { simulateGrouping, type CategoryMeta } from "@/lib/anonymity/grouping";

import { bucketMetasFromGrouping } from "./buckets";

/**
 * Tests the grouping → BucketMeta bridge. Drives it with REAL simulateGrouping
 * output so the slug/label/position mapping is exercised end-to-end against the
 * §3.5 rule — the same recomputation the query layer does at read time.
 */

const PEER: CategoryMeta = { id: "peer", slug: "peer", displayName: "Pares", hierarchyLevel: 20 };
const LEADER: CategoryMeta = { id: "leader", slug: "leader", displayName: "Líderes", hierarchyLevel: 30 };
const MANAGER: CategoryMeta = { id: "manager", slug: "manager", displayName: "Gestores", hierarchyLevel: 40 };
const SELF: CategoryMeta = { id: "self", slug: "self", displayName: "Autoavaliação", hierarchyLevel: 0 };
const ALL = [SELF, PEER, LEADER, MANAGER];

const byId = new Map(
  ALL.map((c) => [c.id, { slug: c.slug, hierarchyLevel: c.hierarchyLevel }]),
);

function metasFor(
  counts: Record<string, number>,
  hasSelfAssessment: boolean,
) {
  return bucketMetasFromGrouping(
    simulateGrouping({ countsByCategoryId: counts, categories: ALL, hasSelfAssessment }),
    byId,
  );
}

describe("bucketMetasFromGrouping", () => {
  it("maps standalone + pooled buckets to receiver slug, composition label, hierarchy position", () => {
    // peer(3) pure; leader(3)+manager(1) pool, receiver = leader.
    expect(metasFor({ peer: 3, leader: 3, manager: 1, self: 1 }, true)).toEqual([
      { slug: "peer", label: "Pares", position: 20 },
      { slug: "leader", label: "Líderes + Gestores", position: 30 },
    ]);
  });

  it("skips the self bucket (handled structurally by the aggregation)", () => {
    expect(metasFor({ peer: 3, self: 1 }, true)).toEqual([
      { slug: "peer", label: "Pares", position: 20 },
    ]);
  });

  it("uses the lowest pooled hierarchy level as position, even when the receiver is higher", () => {
    // 1 peer missing → peer(2) can't stand alone; whole line pools, receiver
    // is leader (most populous) but peer(20) is in the bucket → position 20.
    expect(metasFor({ peer: 2, leader: 3, manager: 1 }, false)).toEqual([
      { slug: "leader", label: "Pares + Líderes + Gestores", position: 20 },
    ]);
  });

  it("maps the synthetic Geral bucket to the 'general' slug", () => {
    // total non-self = 2, no ≥3 run → Geral.
    expect(metasFor({ peer: 1, leader: 1 }, false)).toEqual([
      { slug: "general", label: "Geral (Pares + Líderes)", position: 20 },
    ]);
  });

  it("returns no buckets when there are no non-self respondents", () => {
    expect(metasFor({ self: 1 }, true)).toEqual([]);
  });
});
