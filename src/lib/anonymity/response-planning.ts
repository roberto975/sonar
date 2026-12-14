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
 * category bucket), "general", "self" or "feedback_owner" (M0043) — never
 * the combined display label.
 *
 * Besides the rows, it returns the NON-self bucket composition
 * (`ReportBucketMeta[]`) so the worker can persist it to
 * `cycle_report_meta.buckets`: the report must tell the evaluatee WHO fed the
 * pooled numbers ("Pares + Líderes + Gestores (5)") even when no category
 * stands alone — composition is honest metadata, never attribution
 * (docs/ANONYMITY.md §3.5 "transparência de composição"; decision 2026-06-10).
 */

import { simulateGrouping, type CategoryMeta } from "./grouping";
import { FEEDBACK_OWNER_SLUG, SELF_SLUG } from "./structural-roles";

/**
 * One buffered row. Two shapes (M0046; pending_submissions.ts):
 *   - a question answer: `snapshotQuestionId` + `score` (+ optional comment);
 *   - a section comment: `snapshotSectionId` + `comment`, no score.
 * Planning treats both alike: the post-grouping role depends only on the
 * role slug, so a respondent's section comments land in the same bucket as
 * their scores, and are dropped with them when that bucket does not exist.
 */
export interface PendingAnswer {
  snapshotQuestionId: string | null;
  snapshotSectionId: string | null;
  evaluatorRoleSlug: string;
  score: number | null;
  comment: string | null;
}

export interface PlannedResponse {
  cycleId: string;
  evaluateeId: string;
  snapshotQuestionId: string | null;
  snapshotSectionId: string | null;
  evaluatorRole: string;
  score: number | null;
  comment: string | null;
}

/** A planned row that is a question answer: it has a question and a score.
 *  The other shape, a section comment, has neither and never enters a mean
 *  or the final score. */
export function isQuestionAnswer(
  row: PlannedResponse,
): row is PlannedResponse & { snapshotQuestionId: string; score: number } {
  return row.snapshotQuestionId !== null && row.score !== null;
}

/**
 * One NON-self bucket as the report displays it. `slug` matches what the rows
 * carry in `responses.evaluator_role` (receiver slug or "general"); `label` is
 * the combined display name; `count` is RESPONDENTS pooled in (never response
 * rows). Array order = display order (hierarchy-ascending, as produced by
 * simulateGrouping). Persisted as JSONB on cycle_report_meta.
 */
export interface ReportBucketMeta {
  slug: string;
  label: string;
  count: number;
}

export function planEvaluateeResponses(input: {
  cycleId: string;
  evaluateeId: string;
  pendingAnswers: PendingAnswer[];
  completedCountsByCategoryId: Record<string, number>;
  categories: CategoryMeta[];
  hasSelfAssessment: boolean;
  /** The feedback owner's name, for their identified bucket label (M0043). */
  feedbackOwnerName?: string | null;
  /** The anonymous category the feedback owner answered under, when they
   *  did (GroupingInput.ownerAnonymousCategoryId): their own answer does
   *  not count toward the floors of the group it falls in. It only moves
   *  the floors. The owner's rows are planned like everyone else's and
   *  carry the same slug as the rest of their group. */
  ownerAnonymousCategoryId?: string | null;
}): {
  rows: PlannedResponse[];
  omitted: number;
  buckets: ReportBucketMeta[];
  /** The grouping's verdict: this evaluatee has a report (§3.5 floor,
   *  counted without the owner's own anonymous answer). The worker persists
   *  it to cycle_report_meta.quorum_met (M0045); readers never recompute it. */
  quorumMet: boolean;
} {
  const result = simulateGrouping({
    countsByCategoryId: input.completedCountsByCategoryId,
    categories: input.categories,
    hasSelfAssessment: input.hasSelfAssessment,
    ownerAnonymousCategoryId: input.ownerAnonymousCategoryId,
  });

  // Map every ORIGINAL category slug to its post-cascade evaluator_role.
  // Slugs absent from this map were omitted by the cascade → dropped.
  // In the same pass, collect the non-self bucket composition the report
  // shows (slug here = the same value the planned rows carry).
  const slugByCategoryId = new Map(input.categories.map((c) => [c.id, c.slug]));
  const effectiveRoleBySlug = new Map<string, string>();
  const buckets: ReportBucketMeta[] = [];
  for (const bucket of result.buckets) {
    if (bucket.kind === "self") {
      effectiveRoleBySlug.set(SELF_SLUG, SELF_SLUG);
    } else if (bucket.kind === "owner") {
      // Identified (M0043): shown with the owner's name, kept apart from
      // the anonymous buckets.
      effectiveRoleBySlug.set(FEEDBACK_OWNER_SLUG, FEEDBACK_OWNER_SLUG);
      buckets.push({
        slug: FEEDBACK_OWNER_SLUG,
        label: input.feedbackOwnerName
          ? `${bucket.label}: ${input.feedbackOwnerName}`
          : bucket.label,
        count: bucket.count,
      });
    } else if (bucket.kind === "category") {
      const receiverSlug = slugByCategoryId.get(bucket.receivingCategoryId);
      if (!receiverSlug) continue;
      effectiveRoleBySlug.set(receiverSlug, receiverSlug);
      for (const absorbedId of bucket.absorbedCategoryIds) {
        const slug = slugByCategoryId.get(absorbedId);
        if (slug) effectiveRoleBySlug.set(slug, receiverSlug);
      }
      buckets.push({
        slug: receiverSlug,
        label: bucket.label,
        count: bucket.count,
      });
    } else {
      for (const id of bucket.composedFromCategoryIds) {
        const slug = slugByCategoryId.get(id);
        if (slug) effectiveRoleBySlug.set(slug, "general");
      }
      buckets.push({
        slug: "general",
        label: bucket.label,
        count: bucket.count,
      });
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
      snapshotSectionId: answer.snapshotSectionId,
      evaluatorRole,
      score: answer.score,
      comment: answer.comment,
    });
  }
  return { rows, omitted, buckets, quorumMet: result.minimumMet };
}
