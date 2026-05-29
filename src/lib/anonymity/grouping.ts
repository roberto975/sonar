/**
 * Sonar — class-grouping cascade simulator.
 *
 * PRIVACY-CRITICAL FILE. Implements the algorithm described in
 * `docs/ANONYMITY.md` §3.5. The same algorithm runs in two places:
 *
 *   1. Real time during cycle creation (this module). The wizard's
 *      Tela 5 ("Respondentes") + Tela 6 ("Revisão") preview which
 *      bucket each respondent's answers will fall into BEFORE the
 *      cycle is activated, so the admin can see — and adjust — when
 *      a category is going to cascade or disappear. Transparency
 *      requirement from §3.6.
 *
 *   2. Inside the shuffle worker at submission time
 *      (`src/lib/anonymity/shuffle.ts`, M0021+). The worker reads
 *      `pending_submissions`, applies this exact rule, and writes
 *      `responses.evaluator_role` already post-cascade. That code
 *      is the source of truth at report time; the preview here is
 *      a faithful re-implementation so admins are not surprised.
 *
 * Pure function: no I/O, no side effects. Caller passes counts +
 * the category metadata snapshot it already has. Unit-testable
 * without DB or fixtures.
 *
 * Why ≥3 instead of ≥2 for "show as own bucket": §3.5 — at 2
 * respondents in a category, an evaluatee that *knows* the team
 * shape can frequently de-anonymize. ≥3 closes that gap. The
 * absolute minimum to render ANY report is ≥2 non-self respondents
 * total across all categories — this module exposes `minimumMet`
 * so callers can render the "Aguardando avaliações adicionais"
 * state without re-counting.
 *
 * Why cascade into a neighbor instead of always "Geral": 1 manager
 * among 5 leaders is semantically closer to "Líderes" than to a
 * generic catch-all. The cascade minimizes both discarded answers
 * and semantic distortion. Cost is the more elaborate rule below.
 *
 * Why the bucket label INCLUDES the absorbed categories (e.g.
 * "Líderes + Gestores"): cascata pools responses into a single
 * aggregated score that cannot be untangled per-category. What the
 * combined label reveals is the *composition* of the pool, not the
 * individual responses — and honesty about feedback origin
 * ("80% from Peers + Reports" is materially different from "80%
 * from Peers") outweighs hiding the outlier's cardinality, which
 * per-response anonymity already protects via aggregation. Same
 * principle for "Geral": rendered as "Geral (Pares + Líderes)"
 * listing the categories that fell into it. See ANONYMITY.md §3.5
 * (amended 2026-05-28; the prior rule hid absorbed categories).
 */

export type CategoryMeta = {
  /** UUID of evaluator_role_categories.id. */
  id: string;
  /** Slug. 'self' is structurally separate and never cascades. */
  slug: string;
  /** Display label shown in the report and the wizard preview. */
  displayName: string;
  /** PRODUCT.md §1 hierarchy level — lower = closer to the work. */
  hierarchyLevel: number;
};

export type GroupingInput = {
  /** Non-self respondent counts keyed by category id. Categories
   *  not in the map are treated as zero. */
  countsByCategoryId: Record<string, number>;
  categories: CategoryMeta[];
  /** When true, a `self` bucket is shown regardless of cascade
   *  decisions. The bucket has count = 1 (auto-assignment). */
  hasSelfAssessment: boolean;
};

export type GroupingBucket =
  | { kind: "self"; label: string; count: number }
  | {
      kind: "category";
      /** Combined label: receiver displayName + absorbed displayNames
       *  joined by " + " and ordered by hierarchy_level ascending.
       *  Single category if nothing was absorbed. */
      label: string;
      count: number;
      /** The receiver's category id (highest count of the merged
       *  group; ties → lower hierarchy_level wins). */
      receivingCategoryId: string;
      /** Category ids that cascaded into the receiver. Empty when
       *  the bucket is the original strong category with no merges. */
      absorbedCategoryIds: string[];
    }
  | {
      kind: "general";
      /** Combined label "Geral (X + Y + ...)" listing every category
       *  whose responses landed in Geral, ordered by hierarchy_level
       *  ascending. */
      label: string;
      count: number;
      /** Category ids whose responses contributed to Geral. */
      composedFromCategoryIds: string[];
    };

export type GroupingResult = {
  buckets: GroupingBucket[];
  totalNonSelf: number;
  /** ≥2 non-self respondents total is the floor to release a report
   *  at all (§3.5). Below that the report is suppressed regardless
   *  of how the cascade arranges things. */
  minimumMet: boolean;
};

/**
 * Tag used internally to track buckets through the cascade. We work
 * over a flat list of nodes so chained cascades (a→b→c) fall out of
 * the loop naturally instead of needing recursion.
 */
type Node = {
  categoryId: string;
  meta: CategoryMeta;
  count: number;
  /** Categories that merged into this node so far. Surfaced in the
   *  result alongside the receiver to render combined labels like
   *  "Líderes + Gestores" (§3.5 amendment 2026-05-28). */
  absorbed: string[];
};

/**
 * Apply the §3.5 cascade. See module header for the rationale; the
 * inline comments below trace the algorithm step by step against
 * the canonical scenarios α–ζ in `docs/ANONYMITY.md` §3.5.
 */
export function simulateGrouping(input: GroupingInput): GroupingResult {
  const nodes: Node[] = [];
  const metaById = new Map<string, CategoryMeta>();
  for (const meta of input.categories) {
    metaById.set(meta.id, meta);
    const count = input.countsByCategoryId[meta.id] ?? 0;
    if (count > 0 && meta.slug !== "self") {
      nodes.push({ categoryId: meta.id, meta, count, absorbed: [] });
    }
  }

  const totalNonSelf = nodes.reduce((sum, n) => sum + n.count, 0);

  const buckets: GroupingBucket[] = [];

  // Self is structurally separate. Always rendered when the cycle
  // has has_self_assessment=true. Count is 1 because the trigger
  // emits exactly one self assignment per evaluatee.
  if (input.hasSelfAssessment) {
    buckets.push({ kind: "self", label: "Autoavaliação", count: 1 });
  }

  // Strong buckets: ≥3 respondents. They are valid receivers but
  // never themselves cascade.
  const strong = nodes.filter((n) => n.count >= 3);
  // Weak buckets: 1 or 2 respondents. They must cascade into a
  // neighbor or end up in 'general'.
  let weak = nodes.filter((n) => n.count > 0 && n.count < 3);

  // The receiver pool: strong + the weak ones still waiting (they
  // can absorb each other in chains).
  const remaining: Node[] = [...strong, ...weak];

  // Process weak nodes one at a time. We pick the weak node with
  // the SMALLEST count first (ties broken by higher hierarchy_level
  // — the most "outlier" one) so the smallest island absorbs
  // first and chains have a chance to form by the time we reach
  // the middle of the list.
  weak = weak.sort(
    (a, b) => a.count - b.count || b.meta.hierarchyLevel - a.meta.hierarchyLevel,
  );

  /** Look up the immediate hierarchy neighbors of `node` among the
   *  remaining receivers, excluding `node` itself and any 'self'
   *  category. "Neighbor" = closest level strictly above + closest
   *  level strictly below that actually have respondents. */
  function neighborsOf(node: Node): Node[] {
    const pool = remaining.filter(
      (n) =>
        n.categoryId !== node.categoryId &&
        n.meta.slug !== "self" &&
        n.count > 0,
    );
    if (pool.length === 0) return [];
    const below = pool
      .filter((n) => n.meta.hierarchyLevel < node.meta.hierarchyLevel)
      .sort(
        (a, b) =>
          b.meta.hierarchyLevel - a.meta.hierarchyLevel || a.count - b.count,
      )[0];
    const above = pool
      .filter((n) => n.meta.hierarchyLevel > node.meta.hierarchyLevel)
      .sort(
        (a, b) =>
          a.meta.hierarchyLevel - b.meta.hierarchyLevel || a.count - b.count,
      )[0];
    const sameLevel = pool.filter(
      (n) => n.meta.hierarchyLevel === node.meta.hierarchyLevel,
    );
    return [...sameLevel, below, above].filter((n): n is Node => Boolean(n));
  }

  // Tracks every Node whose responses ended up in Geral (either
  // because it had no neighbor to cascade into, or because it stayed
  // weak even after absorbing chained nodes). Each Node carries its
  // own `absorbed` list, so the full composition of Geral is the
  // union of `[node, ...node.absorbed]` across this array.
  const generalContributions: Node[] = [];

  for (const node of weak) {
    // The node may have already been absorbed by a previous
    // iteration's cascade target. Remove-from-remaining is how we
    // mark "consumed": each iteration looks at `remaining` to make
    // its decision.
    const stillThere = remaining.find(
      (n) => n.categoryId === node.categoryId,
    );
    if (!stillThere) continue;

    const candidates = neighborsOf(stillThere);
    if (candidates.length === 0) {
      // No neighbors at all → goes to Geral. Removed from remaining.
      generalContributions.push(stillThere);
      const idx = remaining.indexOf(stillThere);
      if (idx >= 0) remaining.splice(idx, 1);
      continue;
    }

    // §3.5: pick the neighbor with the MOST respondents. Tie →
    // lower hierarchy_level (more "common" wins as receiver).
    const target = candidates.sort(
      (a, b) => b.count - a.count || a.meta.hierarchyLevel - b.meta.hierarchyLevel,
    )[0]!;

    target.count += stillThere.count;
    target.absorbed.push(stillThere.categoryId);
    // Carry forward stillThere's own absorbed chain so the receiver
    // ends up with the full composition for label rendering.
    for (const inheritedId of stillThere.absorbed) {
      if (!target.absorbed.includes(inheritedId)) {
        target.absorbed.push(inheritedId);
      }
    }
    // When the receiver itself was weak and now crosses 3, the
    // next iteration sees it as a strong receiver — no extra
    // bookkeeping needed.

    const idx = remaining.indexOf(stillThere);
    if (idx >= 0) remaining.splice(idx, 1);
  }

  // What remains is the final bucket layout. A bucket is rendered
  // as its own category if count ≥ 3 (after absorption); below that
  // it cascades to Geral. This second pass guarantees we never
  // expose a <3 bucket — chain cascades that end stranded land in
  // Geral, matching the §3.5 result.
  for (const node of remaining) {
    if (node.count >= 3) {
      buckets.push({
        kind: "category",
        label: buildCombinedLabel(node, metaById),
        count: node.count,
        receivingCategoryId: node.categoryId,
        absorbedCategoryIds: [...node.absorbed],
      });
    } else {
      generalContributions.push(node);
    }
  }

  const generalCount = generalContributions.reduce(
    (sum, n) => sum + n.count,
    0,
  );

  // Geral renders only when ≥2 (else the answers are silently
  // dropped at report time — privacy > completude).
  if (generalCount >= 2) {
    const composedIds = collectComposedIds(generalContributions);
    const composedNames = composedIds
      .map((id) => metaById.get(id))
      .filter((m): m is CategoryMeta => Boolean(m))
      .sort((a, b) => a.hierarchyLevel - b.hierarchyLevel)
      .map((m) => m.displayName);
    const composedPart = composedNames.join(" + ");
    buckets.push({
      kind: "general",
      label: composedPart ? `Geral (${composedPart})` : "Geral",
      count: generalCount,
      composedFromCategoryIds: composedIds,
    });
  }

  return {
    buckets,
    totalNonSelf,
    minimumMet: totalNonSelf >= 2,
  };
}

/**
 * Build "Receiver + Absorbed1 + Absorbed2" ordered by hierarchy_level
 * ascending (the "most common" category appears first), per §3.5
 * amendment 2026-05-28. Falls back to the receiver's displayName
 * alone when nothing was absorbed.
 */
function buildCombinedLabel(
  node: Node,
  metaById: Map<string, CategoryMeta>,
): string {
  if (node.absorbed.length === 0) return node.meta.displayName;
  const parts = [
    node.meta,
    ...node.absorbed
      .map((id) => metaById.get(id))
      .filter((m): m is CategoryMeta => Boolean(m)),
  ]
    .sort((a, b) => a.hierarchyLevel - b.hierarchyLevel)
    .map((m) => m.displayName);
  return parts.join(" + ");
}

/**
 * Collect every category id that contributed to Geral, including
 * categories that were absorbed into a chain that itself ended up
 * stranded. Deduplicates while preserving insertion order.
 */
function collectComposedIds(contributions: Node[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const node of contributions) {
    if (!seen.has(node.categoryId)) {
      seen.add(node.categoryId);
      out.push(node.categoryId);
    }
    for (const id of node.absorbed) {
      if (!seen.has(id)) {
        seen.add(id);
        out.push(id);
      }
    }
  }
  return out;
}
