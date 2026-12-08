/**
 * Sonar — class-grouping rule. PRIVACY-CRITICAL.
 *
 * Implements the algorithm in `docs/ANONYMITY.md §3.5`, validated against
 * the canonical scenarios in `src/lib/anonymity/grouping.test.ts`.
 *
 * SINGLE SOURCE OF TRUTH (decision 2026-06-02): this pure function is the
 * ONE implementation of the rule. It runs in two places, both importing
 * THIS code — no re-implementation:
 *   1. The cycle-creation wizard preview (Step 5 "Respondentes" + Step 6
 *      "Revisão") — shows the admin which bucket each respondent will fall
 *      into before activation (§3.6 transparency).
 *   2. The shuffle worker at submission time (Node) — reads
 *      `pending_submissions`, applies this exact rule, writes
 *      `responses.evaluator_role` post-grouping (via `response-planning.ts`).
 *
 * Pure function: no I/O, no side effects. Caller passes counts + the
 * category metadata snapshot it already has. Unit-testable without a DB.
 *
 * THE RULE (rewritten 2026-06-05 — replaces the earlier greedy "cascade
 * into the most populous neighbor"; see `docs/ANONYMITY.md §3.5` for the
 * motivation and the model comparison that drove the switch):
 *   - `self` is structurally separate — its own bucket (count 1) when the
 *     cycle has self-assessment; never grouped, never a grouping target.
 *   - `feedback_owner` (M0043) is structurally separate too: the identified
 *     evaluation by the feedback owner, its own bucket (count 1) when they
 *     answered. Never grouped, never a grouping target, and NOT counted in
 *     the ≥2 floor below — with "owner + 1 anonymous", that one anonymous
 *     answer would stand alone (docs/ANONYMITY.md §3.16).
 *   - Because answers can only be pooled with ADJACENT hierarchy neighbors,
 *     every bucket is a CONTIGUOUS run of categories in hierarchy order. So
 *     the rule is a partition problem: sort the non-self categories by
 *     hierarchy_level and cut the line into contiguous runs where EVERY run
 *     totals ≥3 respondents. Among all such partitions, pick the most
 *     COHERENT one — the smallest possible widest run (least hierarchy span
 *     inside a bucket) — then, as tie-breaks, the most resolved (most
 *     buckets), then least total span, then leftmost cuts. A lone category
 *     with ≥3 therefore stays its own bucket; weak (1–2) categories pool
 *     with the nearest neighbors needed to clear ≥3, without dragging a
 *     self-sufficient strong category into the blend.
 *   - When the non-self total is exactly 2, no run can reach ≥3, so those
 *     answers pool into "Geral" (renders because the absolute floor is ≥2).
 *   - The absolute floor to render ANY report is ≥2 non-self respondents
 *     total (`minimumMet`); below that nothing is emitted.
 *
 * Why ≥3 (not ≥2), and why the combined label lists every pooled category:
 * see `docs/ANONYMITY.md §3.5`. The combined label ("Líderes + Gestores")
 * reveals the *composition* of a pooled score, not individual responses —
 * honesty about feedback origin, with per-response anonymity preserved by
 * the pooling (every category bucket holds ≥3 indistinguishable answers).
 */

import { FEEDBACK_OWNER_SLUG, isStructuralRole } from "./structural-roles";

export type CategoryMeta = {
  /** UUID of evaluator_role_categories.id. */
  id: string;
  /** Slug. 'self' is structurally separate and never grouped. */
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
  /** When true, a `self` bucket is shown regardless of grouping decisions.
   *  The bucket has count = 1 (auto-assignment). */
  hasSelfAssessment: boolean;
};

export type GroupingBucket =
  | { kind: "self"; label: string; count: number }
  | { kind: "owner"; label: string; count: number }
  | {
      kind: "category";
      /** Combined label: every pooled category's displayName joined by
       *  " + ", ordered by hierarchy_level ascending. Single category if
       *  nothing was pooled in. */
      label: string;
      count: number;
      /** The receiver's category id (most original respondents of the
       *  pooled group; ties → lower hierarchy_level). */
      receivingCategoryId: string;
      /** Category ids that were pooled into the receiver. Empty when the
       *  bucket is a lone category. */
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
  /** ANONYMOUS respondents: everyone but self and the feedback owner. */
  totalNonSelf: number;
  /** ≥2 non-self respondents total is the floor to release a report at
   *  all (§3.5). Below that the report is suppressed regardless of how the
   *  grouping arranges things. */
  minimumMet: boolean;
};

/** A non-self category that has at least one respondent, with its ORIGINAL
 *  respondent count. The unit the partition rule works with. */
type ActiveCategory = { meta: CategoryMeta; count: number };

/**
 * Apply the §3.5 grouping. See the module header for the rule and rationale.
 */
export function simulateGrouping(input: GroupingInput): GroupingResult {
  // Non-self categories with ≥1 respondent, sorted by hierarchy_level so the
  // line of categories is in adjacency order (buckets are contiguous runs).
  const active: ActiveCategory[] = input.categories
    .filter(
      (meta) =>
        !isStructuralRole(meta.slug) &&
        (input.countsByCategoryId[meta.id] ?? 0) > 0,
    )
    .map((meta) => ({ meta, count: input.countsByCategoryId[meta.id] ?? 0 }))
    .sort((a, b) => a.meta.hierarchyLevel - b.meta.hierarchyLevel);

  const totalNonSelf = active.reduce((sum, c) => sum + c.count, 0);

  const buckets: GroupingBucket[] = [];

  // Self is structurally separate. Count is 1 (the populate trigger emits
  // exactly one self assignment per evaluatee).
  if (input.hasSelfAssessment) {
    buckets.push({ kind: "self", label: "Autoavaliação", count: 1 });
  }

  // The feedback owner's identified evaluation (M0043): its own bucket when
  // they answered, outside the partition and the floor.
  const owner = input.categories.find((c) => c.slug === FEEDBACK_OWNER_SLUG);
  if (owner && (input.countsByCategoryId[owner.id] ?? 0) > 0) {
    buckets.push({ kind: "owner", label: owner.displayName, count: 1 });
  }

  if (totalNonSelf >= 3) {
    // A ≥3-per-run partition always exists (the whole line totals ≥3), so
    // every answer lands in a category bucket — Geral never triggers here.
    for (const run of mostCoherentPartition(active)) {
      buckets.push(categoryBucket(run));
    }
  } else if (totalNonSelf === 2) {
    // Two respondents clears the absolute floor but no run can reach ≥3, so
    // the answers pool into Geral rather than name a category.
    buckets.push(generalBucket(active));
  }

  return { buckets, totalNonSelf, minimumMet: totalNonSelf >= 2 };
}

/**
 * Partition the hierarchy-sorted categories into contiguous runs where every
 * run totals ≥3, choosing the most coherent partition: smallest widest run
 * (least hierarchy span pooled together), then most runs (resolution), then
 * least total span, then leftmost cuts (deterministic).
 *
 * `active` is small — it is the distinct evaluator-role categories with ≥1
 * respondent for ONE evaluatee (a company's catalog), so brute-forcing the
 * 2^(n-1) cut positions is cheap and keeps the rule auditable by reading.
 * Caller guarantees the total is ≥3, so at least the single whole-line run
 * is feasible and `best` is always set.
 */
function mostCoherentPartition(active: ActiveCategory[]): ActiveCategory[][] {
  const gaps = active.length - 1;
  let best: { runs: ActiveCategory[][]; maxSpan: number; totalSpan: number } | null =
    null;

  for (let cuts = 0; cuts < 1 << gaps; cuts++) {
    const runs = runsForCuts(active, cuts);
    if (!runs.every((run) => runTotal(run) >= 3)) continue;

    const spans = runs.map(runSpan);
    const maxSpan = Math.max(...spans);
    const totalSpan = spans.reduce((sum, s) => sum + s, 0);

    // Coherence first: smallest widest run. Then more runs (resolution),
    // then smaller total span. Lower `cuts` wins any remaining tie, so the
    // result is deterministic.
    if (
      best === null ||
      maxSpan < best.maxSpan ||
      (maxSpan === best.maxSpan && runs.length > best.runs.length) ||
      (maxSpan === best.maxSpan &&
        runs.length === best.runs.length &&
        totalSpan < best.totalSpan)
    ) {
      best = { runs, maxSpan, totalSpan };
    }
  }

  return best!.runs;
}

/** Split the sorted categories into contiguous runs: bit i of `cuts` set
 *  means "cut between category i and i+1". */
function runsForCuts(
  active: ActiveCategory[],
  cuts: number,
): ActiveCategory[][] {
  const runs: ActiveCategory[][] = [];
  let run: ActiveCategory[] = [];
  active.forEach((category, i) => {
    if (i > 0 && cuts & (1 << (i - 1))) {
      runs.push(run);
      run = [];
    }
    run.push(category);
  });
  runs.push(run);
  return runs;
}

function runTotal(run: ActiveCategory[]): number {
  return run.reduce((sum, c) => sum + c.count, 0);
}

/** Hierarchy span pooled inside a run: distance between its lowest and
 *  highest level. `active` is sorted, so the run is too. */
function runSpan(run: ActiveCategory[]): number {
  return (
    run[run.length - 1]!.meta.hierarchyLevel - run[0]!.meta.hierarchyLevel
  );
}

/** Build a category bucket from a run. Label lists every pooled category by
 *  hierarchy_level ascending; the receiver (whose slug the worker stamps on
 *  the pooled answers) is the member with the most ORIGINAL respondents,
 *  ties broken by lower hierarchy_level. */
function categoryBucket(run: ActiveCategory[]): GroupingBucket {
  const byLevel = [...run].sort(
    (a, b) => a.meta.hierarchyLevel - b.meta.hierarchyLevel,
  );
  const receiver = [...run].sort(
    (a, b) => b.count - a.count || a.meta.hierarchyLevel - b.meta.hierarchyLevel,
  )[0]!;
  return {
    kind: "category",
    label: byLevel.map((c) => c.meta.displayName).join(" + "),
    count: runTotal(run),
    receivingCategoryId: receiver.meta.id,
    absorbedCategoryIds: byLevel
      .filter((c) => c.meta.id !== receiver.meta.id)
      .map((c) => c.meta.id),
  };
}

/** Build the synthetic "Geral" bucket from the pooled categories (used only
 *  when the non-self total is exactly 2 — above the floor, below ≥3). */
function generalBucket(active: ActiveCategory[]): GroupingBucket {
  const byLevel = [...active].sort(
    (a, b) => a.meta.hierarchyLevel - b.meta.hierarchyLevel,
  );
  const names = byLevel.map((c) => c.meta.displayName);
  return {
    kind: "general",
    label: names.length ? `Geral (${names.join(" + ")})` : "Geral",
    count: runTotal(active),
    composedFromCategoryIds: byLevel.map((c) => c.meta.id),
  };
}
