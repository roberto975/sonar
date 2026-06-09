/**
 * Sonar — grouping → report-bucket bridge (PURE). PRIVACY-RELEVANT
 * (docs/ANONYMITY.md §3.5).
 *
 * `responses.evaluator_role` stores the post-grouping RECEIVER slug (or
 * "general"/"self"), never the composition label. To label a pooled bucket
 * "Líderes + Gestores" at read time, the query layer re-runs `simulateGrouping`
 * over the final respondent counts (which, since grouping is finalized once at
 * close, match the stored slugs) and feeds the result here. This turns it into
 * the `BucketMeta[]` the aggregation consumes: receiver slug → label →
 * display position.
 *
 * Kept out of query.ts (which imports the DB layer) so it stays pure and
 * unit-testable without a database — see buckets.test.ts.
 */

import { type GroupingResult } from "@/lib/anonymity/grouping";

import { type BucketMeta } from "./aggregate";

/**
 * Non-self `BucketMeta[]` from a grouping result. `position` is the lowest
 * hierarchy_level pooled into the bucket, so buckets sort the way the
 * hierarchy reads (closest-to-the-work first). Self is skipped (the
 * aggregation handles it structurally); "general" keeps its slug to match
 * what the worker stamps for the exactly-2 floor case. An unknown category id
 * falls back to the id as slug and an infinite position (sorted last) rather
 * than vanishing.
 */
export function bucketMetasFromGrouping(
  grouping: GroupingResult,
  categoriesById: Map<string, { slug: string; hierarchyLevel: number }>,
): BucketMeta[] {
  const levelOf = (id: string) =>
    categoriesById.get(id)?.hierarchyLevel ?? Number.POSITIVE_INFINITY;

  const metas: BucketMeta[] = [];
  for (const bucket of grouping.buckets) {
    if (bucket.kind === "self") continue;
    if (bucket.kind === "category") {
      const ids = [bucket.receivingCategoryId, ...bucket.absorbedCategoryIds];
      metas.push({
        slug:
          categoriesById.get(bucket.receivingCategoryId)?.slug ??
          bucket.receivingCategoryId,
        label: bucket.label,
        position: Math.min(...ids.map(levelOf)),
      });
    } else {
      metas.push({
        slug: "general",
        label: bucket.label,
        position: Math.min(...bucket.composedFromCategoryIds.map(levelOf)),
      });
    }
  }
  return metas;
}
