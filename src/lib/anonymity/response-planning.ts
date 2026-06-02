/**
 * Sonar — response planning (PURE). PRIVACY-CRITICAL (docs/ANONYMITY.md §3.5).
 *
 * The cascade-relabeling step of the daily shuffle, factored out as a pure
 * function so it is unit-testable without the DB layer (CLAUDE.md §7). Given
 * one evaluatee's buffered answers + the respondent counts per category, it
 * maps each answer's `evaluator_role` to its post-cascade pool (via the
 * single source of truth `simulateGrouping`), DROPPING answers whose category
 * the cascade omits (privacy over completeness, §3.5).
 *
 * `responses.evaluator_role` receives the RECEIVER's slug (for a pooled
 * category bucket), "general", or "self" — never the combined display label.
 */

import { simulateGrouping, type CategoryMeta } from "./grouping";

export interface PendingAnswer {
  snapshotQuestionId: string;
  evaluatorRoleSlug: string;
  score: number;
  comment: string | null;
}

export interface PlannedResponse {
  cycleId: string;
  evaluateeId: string;
  snapshotQuestionId: string;
  evaluatorRole: string;
  score: number;
  comment: string | null;
}

export function planEvaluateeResponses(input: {
  cycleId: string;
  evaluateeId: string;
  pendingAnswers: PendingAnswer[];
  completedCountsByCategoryId: Record<string, number>;
  categories: CategoryMeta[];
  hasSelfAssessment: boolean;
}): { rows: PlannedResponse[]; omitted: number } {
  const result = simulateGrouping({
    countsByCategoryId: input.completedCountsByCategoryId,
    categories: input.categories,
    hasSelfAssessment: input.hasSelfAssessment,
  });

  // Map every ORIGINAL category slug to its post-cascade evaluator_role.
  // Slugs absent from this map were omitted by the cascade → dropped.
  const slugByCategoryId = new Map(input.categories.map((c) => [c.id, c.slug]));
  const effectiveRoleBySlug = new Map<string, string>();
  for (const bucket of result.buckets) {
    if (bucket.kind === "self") {
      effectiveRoleBySlug.set("self", "self");
    } else if (bucket.kind === "category") {
      const receiverSlug = slugByCategoryId.get(bucket.receivingCategoryId);
      if (!receiverSlug) continue;
      effectiveRoleBySlug.set(receiverSlug, receiverSlug);
      for (const absorbedId of bucket.absorbedCategoryIds) {
        const slug = slugByCategoryId.get(absorbedId);
        if (slug) effectiveRoleBySlug.set(slug, receiverSlug);
      }
    } else {
      for (const id of bucket.composedFromCategoryIds) {
        const slug = slugByCategoryId.get(id);
        if (slug) effectiveRoleBySlug.set(slug, "general");
      }
    }
  }

  const rows: PlannedResponse[] = [];
  let omitted = 0;
  for (const answer of input.pendingAnswers) {
    const evaluatorRole = effectiveRoleBySlug.get(answer.evaluatorRoleSlug);
    if (!evaluatorRole) {
      omitted += 1;
      continue;
    }
    rows.push({
      cycleId: input.cycleId,
      evaluateeId: input.evaluateeId,
      snapshotQuestionId: answer.snapshotQuestionId,
      evaluatorRole,
      score: answer.score,
      comment: answer.comment,
    });
  }
  return { rows, omitted };
}
