/**
 * Sonar — class-grouping cascade. PRIVACY-CRITICAL.
 *
 * Implements the algorithm in `docs/ANONYMITY.md §3.5`, validated against
 * the canonical scenarios α–ζ in `src/lib/anonymity/grouping.test.ts`.
 *
 * SINGLE SOURCE OF TRUTH (decision 2026-06-02): this pure function is the
 * ONE implementation of the cascade. It runs in two places, both importing
 * THIS code — no re-implementation:
 *   1. The cycle-creation wizard preview (Step 5 "Respondentes" + Step 6
 *      "Revisão") — shows the admin which bucket each respondent will fall
 *      into before activation (§3.6 transparency).
 *   2. The shuffle worker at submission time (Node, upcoming phase) — reads
 *      `pending_submissions`, applies this exact rule, writes
 *      `responses.evaluator_role` post-cascade.
 * (The previous SQL re-implementation `compute_cascade_for_evaluatee`
 * diverged from this and from the spec; it is being retired so the preview,
 * the worker, and the report can never disagree again.)
 *
 * Pure function: no I/O, no side effects. Caller passes counts + the
 * category metadata snapshot it already has. Unit-testable without a DB.
 *
 * The §3.5 rule, restated:
 *   - `self` is structurally separate — its own bucket (count 1) when the
 *     cycle has self-assessment; never cascades, never a cascade target.
 *   - A non-self category with ≥3 respondents is its own bucket.
 *   - A category with 1–2 respondents (weak) cascades into its most
 *     populous ADJACENT hierarchy neighbor (closest level above / below /
 *     same; never a non-adjacent category). Weak categories are processed
 *     HIGHEST count first (tie → lowest hierarchy_level). The receiver may
 *     itself still be weak and cascade onward (chain) until it reaches ≥3,
 *     at which point it is final. A weak category with no adjacent neighbor
 *     falls into "Geral".
 *   - "Geral" renders only if its pooled total is ≥2; otherwise those
 *     answers are silently dropped (privacy > completeness).
 *   - The absolute floor to render ANY report is ≥2 non-self respondents
 *     total (`minimumMet`).
 *
 * Why ≥3 (not ≥2), why cascade-into-neighbor, and why the combined label
 * lists absorbed categories: see `docs/ANONYMITY.md §3.5` (amended
 * 2026-05-28). The combined label ("Líderes + Gestores") reveals the
 * *composition* of a pooled score, not individual responses — honesty
 * about feedback origin, with per-response anonymity preserved by the
 * pooling itself.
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
  /** Non-self respondent counts keyed by category id. Categories not in
   *  the map are treated as zero. */
  countsByCategoryId: Record<string, number>;
  categories: CategoryMeta[];
  /** When true, a `self` bucket is shown regardless of cascade decisions.
   *  The bucket has count = 1 (auto-assignment). */
  hasSelfAssessment: boolean;
};

export type GroupingBucket =
  | { kind: "self"; label: string; count: number }
  | {
      kind: "category";
      /** Combined label: every pooled category's displayName joined by
       *  " + ", ordered by hierarchy_level ascending. Single category if
       *  nothing was absorbed. */
      label: string;
      count: number;
      /** The receiver's category id (most original respondents of the
       *  merged group; ties → lower hierarchy_level). */
      receivingCategoryId: string;
      /** Category ids that cascaded into the receiver. Empty when the
       *  bucket is a lone category with no merges. */
      absorbedCategoryIds: string[];
    }
  | {
      kind: "general";
      /** Combined label "Geral (X + Y + ...)" listing every category whose
       *  responses landed in Geral, ordered by hierarchy_level ascending. */
      label: string;
      count: number;
      /** Category ids whose responses contributed to Geral. */
      composedFromCategoryIds: string[];
    };

export type GroupingResult = {
  buckets: GroupingBucket[];
  totalNonSelf: number;
  /** ≥2 non-self respondents total is the floor to release a report at
   *  all (§3.5). Below that the report is suppressed regardless of how the
   *  cascade arranges things. */
  minimumMet: boolean;
};

/** A category merged into a pool, with its ORIGINAL respondent count
 *  (used to pick the receiver + render the combined label). */
type Member = { id: string; count: number };

/** A live pool during the cascade. `meta` is the current holder, whose
 *  hierarchy_level drives adjacency; `members` is everything pooled here. */
type Node = {
  meta: CategoryMeta;
  count: number;
  members: Member[];
};

/**
 * Apply the §3.5 cascade. See module header for the rationale; the inline
 * comments trace the algorithm against the canonical scenarios α–ζ.
 */
export function simulateGrouping(input: GroupingInput): GroupingResult {
  const metaById = new Map<string, CategoryMeta>();
  for (const meta of input.categories) metaById.set(meta.id, meta);

  // Live pools, one per non-self category with at least one respondent.
  let active: Node[] = [];
  for (const meta of input.categories) {
    const count = input.countsByCategoryId[meta.id] ?? 0;
    if (count > 0 && meta.slug !== "self") {
      active.push({ meta, count, members: [{ id: meta.id, count }] });
    }
  }

  const totalNonSelf = active.reduce((sum, n) => sum + n.count, 0);

  const buckets: GroupingBucket[] = [];

  // Self is structurally separate. Count is 1 (the populate trigger emits
  // exactly one self assignment per evaluatee).
  if (input.hasSelfAssessment) {
    buckets.push({ kind: "self", label: "Autoavaliação", count: 1 });
  }

  // Pools whose responses end up in the synthetic "Geral" bucket.
  const generalNodes: Node[] = [];

  // Process weak pools (count < 3) one at a time, HIGHEST count first (tie →
  // lowest hierarchy_level). Each iteration removes exactly one node from
  // `active` (merged into a neighbor, or moved to Geral), so the loop
  // terminates. What remains in `active` afterwards is all ≥3.
  for (;;) {
    const node = active
      .filter((n) => n.count < 3)
      .sort(
        (a, b) =>
          b.count - a.count || a.meta.hierarchyLevel - b.meta.hierarchyLevel,
      )[0];
    if (!node) break; // only strong (≥3) pools remain

    const neighbors = adjacentOf(node, active);
    if (neighbors.length === 0) {
      // No adjacent neighbor to absorb into → Geral.
      active = active.filter((n) => n !== node);
      generalNodes.push(node);
      continue;
    }

    // Most populous adjacent neighbor (tie → lowest level) receives it. The
    // receiver may still be weak and cascade onward next iteration (chain),
    // or it may cross ≥3 and become final.
    const target = neighbors.sort(
      (a, b) =>
        b.count - a.count || a.meta.hierarchyLevel - b.meta.hierarchyLevel,
    )[0]!;
    target.count += node.count;
    target.members.push(...node.members);
    active = active.filter((n) => n !== node);
  }

  // Surviving pools are all ≥3 → their own category buckets.
  for (const node of active) {
    buckets.push(categoryBucket(node, metaById));
  }

  // Geral only renders when its pooled total is ≥2 (else dropped).
  const generalCount = generalNodes.reduce((sum, n) => sum + n.count, 0);
  if (generalCount >= 2) {
    buckets.push(generalBucket(generalNodes, metaById));
  }

  return { buckets, totalNonSelf, minimumMet: totalNonSelf >= 2 };
}

/**
 * Immediate hierarchy neighbors of `node` among the still-active pools:
 * every same-level pool + the single closest level below + the single
 * closest level above. `self` is never in `active`, so it is excluded by
 * construction (exempt as a target, §3.5).
 */
function adjacentOf(node: Node, active: Node[]): Node[] {
  const others = active.filter((n) => n !== node);
  const sameLevel = others.filter(
    (n) => n.meta.hierarchyLevel === node.meta.hierarchyLevel,
  );
  const below = others
    .filter((n) => n.meta.hierarchyLevel < node.meta.hierarchyLevel)
    .sort((a, b) => b.meta.hierarchyLevel - a.meta.hierarchyLevel)[0];
  const above = others
    .filter((n) => n.meta.hierarchyLevel > node.meta.hierarchyLevel)
    .sort((a, b) => a.meta.hierarchyLevel - b.meta.hierarchyLevel)[0];
  return [...sameLevel, below, above].filter((n): n is Node => Boolean(n));
}

/** Order a set of category ids by hierarchy_level ascending (the "most
 *  common" category first), deduplicated. */
function orderedMetas(
  ids: string[],
  metaById: Map<string, CategoryMeta>,
): CategoryMeta[] {
  return [...new Set(ids)]
    .map((id) => metaById.get(id))
    .filter((m): m is CategoryMeta => Boolean(m))
    .sort((a, b) => a.hierarchyLevel - b.hierarchyLevel);
}

function categoryBucket(
  node: Node,
  metaById: Map<string, CategoryMeta>,
): GroupingBucket {
  const ids = node.members.map((m) => m.id);
  const label = orderedMetas(ids, metaById)
    .map((m) => m.displayName)
    .join(" + ");
  // Receiver = member with the most ORIGINAL respondents (tie → lowest
  // hierarchy_level). Drives `receivingCategoryId`; the label stays
  // level-ordered regardless.
  const receiver = [...node.members].sort(
    (a, b) =>
      b.count - a.count ||
      (metaById.get(a.id)?.hierarchyLevel ?? 0) -
        (metaById.get(b.id)?.hierarchyLevel ?? 0),
  )[0]!;
  return {
    kind: "category",
    label,
    count: node.count,
    receivingCategoryId: receiver.id,
    absorbedCategoryIds: ids.filter((id) => id !== receiver.id),
  };
}

function generalBucket(
  generalNodes: Node[],
  metaById: Map<string, CategoryMeta>,
): GroupingBucket {
  const ids = generalNodes.flatMap((n) => n.members.map((m) => m.id));
  const orderedIds = orderedMetas(ids, metaById).map((m) => m.id);
  const names = orderedMetas(ids, metaById).map((m) => m.displayName);
  return {
    kind: "general",
    label: names.length ? `Geral (${names.join(" + ")})` : "Geral",
    count: generalNodes.reduce((sum, n) => sum + n.count, 0),
    composedFromCategoryIds: orderedIds,
  };
}
