/**
 * Sonar — closing shuffle worker. PRIVACY-CRITICAL (docs/ANONYMITY.md §3.3,
 * §3.5, §3.9, §3.10).
 *
 * Drains `pending_submissions` into the immutable `responses` table — but ONLY
 * for cycles that have already CLOSED. This is the heart of decision
 * 2026-06-09 (Option 3): grouping (§3.5) is applied EXACTLY ONCE per
 * evaluatee, over the FINAL set of respondents, never incrementally as answers
 * trickle in. That makes the stored grouping a clean function of "who actually
 * responded by the deadline" — no answer stamped on partial counts, no
 * early-then-superseded slug, and crucially no read-time bucket can fall below
 * the §3.5 anonymity floor of ≥3 (the failure the incremental design allowed:
 * a category crossing 2→3 mid-window left an immutable count-1 bucket).
 *
 * The cost is deliberate: while a cycle is active its answers sit untouched in
 * `pending_submissions` and there is NO report — neither on screen nor PDF —
 * until the cycle closes (getReportStatus only releases on `closed`). The old
 * "partial report during the window" idea is dropped: a partial view could
 * only ever show provisional grouping, which is exactly what we are
 * eliminating.
 *
 * Per (closed) evaluatee it (1) applies the §3.5 grouping (via
 * `planEvaluateeResponses` → the single source of truth `simulateGrouping`)
 * and batch-inserts shuffled `responses` (NO evaluator_id, DATE only) — the
 * question answers and, since M0046, the section comments, which go through
 * the very same plan, shuffle and insert — and
 * (2) writes a `cycle_report_meta` row: the non-self respondent count, the
 * grouping's verdict on whether there is a report at all (quorum_met,
 * M0045) and the weighted final score (computeFinalScores). Step 2 exists
 * because a member CANNOT read those at report time — member RLS on
 * `cycle_assignments` is
 * evaluator-scoped, and the section weights live on the assignment-side
 * snapshot template. The privileged worker computes them once, here, and
 * persists ONLY the aggregates (no per-evaluator data, nothing about who
 * responded). See docs/ANONYMITY.md §3.5 + cycle_report_meta.ts.
 *
 * Counts feeding the grouping + the meta come from `cycle_assignments`
 * (is_completed) — one row per respondent — NOT from `pending_submissions`
 * (which has no evaluator_id and N rows per respondent). The two never join.
 * Because the cycle is closed, is_completed is final, so these counts no longer
 * move.
 *
 * Runs inside a system super_admin transaction (the only role that may read
 * `pending_submissions` and write `cycle_report_meta`); the caller is
 * src/app/api/cron/daily/route.ts, which closes due cycles (cycle_run_daily)
 * BEFORE calling this so a cycle that closes today is finalized in the same
 * run. A cycle closed manually by an admin is finalized by the next cron run
 * (or directly, when the close action calls this worker — Sprint 4 #8).
 */

import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";

import { type Tx } from "@/db";
import {
  cycleAssignments,
  cycleEvaluatees,
  cycleReportMeta,
  cycleSnapshotQuestions,
  cycleSnapshotTemplateSections,
  cycles,
  evaluatorRoleCategories,
  pendingSubmissions,
  responses,
  users,
} from "@/db/schema";
import { computeFinalScores } from "@/lib/reports/final-score";

import { holdShuffleLock } from "./closing-lock";
import { type CategoryMeta } from "./grouping";
import {
  isQuestionAnswer,
  planEvaluateeResponses,
  type PlannedResponse,
  type ReportBucketMeta,
} from "./response-planning";
import { isStructuralRole, SELF_SLUG } from "./structural-roles";


/**
 * Fisher-Yates in place. Math.random is intentional here — this is a server
 * route, not a Workflow script, and the shuffle only needs to break
 * insertion-order correlation, not be cryptographically strong.
 */
function shuffleInPlace<T>(items: T[]): void {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = items[i]!;
    items[i] = items[j]!;
    items[j] = tmp;
  }
}

export interface ShuffleResult {
  shuffled: number;
  omitted: number;
  evaluatees: number;
  metaWritten: number;
}

type MetaRow = {
  cycleId: string;
  evaluateeId: string;
  nonSelfRespondentCount: number;
  quorumMet: boolean;
  finalScore: string | null;
  finalScoreSelf: string | null;
  buckets: ReportBucketMeta[];
};

/** numeric → 2-decimal string for the DB, or null. */
function toNumericString(value: number | null): string | null {
  return value === null ? null : value.toFixed(2);
}

/**
 * The evaluatee's feedback owner, as the grouping needs them: the name (the
 * label of the identified bucket, in cycles started before M0045) and the
 * category of their COMPLETED evaluation of this person, when there is one
 * (M0045: their own anonymous answer does not count toward the floors of
 * its group; grouping.ts).
 *
 * Read from cycle_evaluatees and cycle_assignments, the identity side. The
 * buffer is not touched: no answer is tied to the owner here. The grouping
 * only learns which category holds one answer that the report's reader
 * already knows. One person has at most one assignment per evaluatee in a
 * cycle (unique constraint), so the join yields at most one row.
 */
async function loadFeedbackOwner(
  tx: Tx,
  cycleId: string,
  evaluateeId: string,
): Promise<{ name: string; answeredInCategoryId: string | null } | null> {
  const [owner] = await tx
    .select({
      name: users.name,
      answeredInCategoryId: cycleAssignments.evaluatorRoleCategoryId,
    })
    .from(cycleEvaluatees)
    .innerJoin(users, eq(users.id, cycleEvaluatees.feedbackOwnerId))
    .leftJoin(
      cycleAssignments,
      and(
        eq(cycleAssignments.cycleId, cycleEvaluatees.cycleId),
        eq(cycleAssignments.evaluateeId, cycleEvaluatees.evaluateeId),
        eq(cycleAssignments.evaluatorId, cycleEvaluatees.feedbackOwnerId),
        eq(cycleAssignments.isCompleted, true),
      ),
    )
    .where(
      and(
        eq(cycleEvaluatees.cycleId, cycleId),
        eq(cycleEvaluatees.evaluateeId, evaluateeId),
      ),
    )
    .limit(1);
  return owner ?? null;
}

/**
 * Drain `pending_submissions` → `responses` for every buffered (cycle,
 * evaluatee) whose cycle has CLOSED, and write each one's `cycle_report_meta`.
 * Reads the buffer once (capturing ids for a race-safe delete), plans each
 * evaluatee's rows over the final respondent counts, shuffles GLOBALLY,
 * batch-inserts, upserts the per-evaluatee meta, then deletes exactly the rows
 * it read. The caller provides a super_admin transaction and has already
 * closed due cycles. Active cycles' buffers are left entirely untouched.
 */
export async function runClosingShuffle(tx: Tx): Promise<ShuffleResult> {
  // Before the buffer is read: wait for submissions in flight and for any
  // other drain (closing-lock.ts). Without it a late commit was left behind
  // for a later run, alone, and two drains could write the same rows twice.
  await holdShuffleLock(tx);

  // Only closed cycles. The join also carries company_id so we don't re-query
  // cycles per group below. Active-cycle answers stay in the buffer.
  const buffered = await tx
    .select({
      id: pendingSubmissions.id,
      cycleId: pendingSubmissions.cycleId,
      companyId: cycles.companyId,
      evaluateeId: pendingSubmissions.evaluateeId,
      snapshotQuestionId: pendingSubmissions.snapshotQuestionId,
      snapshotSectionId: pendingSubmissions.snapshotSectionId,
      evaluatorRoleSlug: pendingSubmissions.evaluatorRoleSlug,
      score: pendingSubmissions.score,
      comment: pendingSubmissions.comment,
    })
    .from(pendingSubmissions)
    .innerJoin(cycles, eq(cycles.id, pendingSubmissions.cycleId))
    .where(eq(cycles.status, "closed"));

  if (buffered.length === 0) {
    return { shuffled: 0, omitted: 0, evaluatees: 0, metaWritten: 0 };
  }

  // Group buffered answers by (cycle, evaluatee). Both ids are fixed-length
  // UUIDs, so the space-joined key is unambiguous.
  const groups = new Map<string, typeof buffered>();
  for (const row of buffered) {
    const key = `${row.cycleId} ${row.evaluateeId}`;
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }

  // Per-run caches. Cycles in one run usually share a handful of companies; an
  // evaluatee's section weights are keyed by their snapshot template.
  const categoriesByCompany = new Map<string, CategoryMeta[]>();
  const questionSectionByCycle = new Map<string, Map<string, string>>();
  const weightsByTemplate = new Map<string, Map<string, number>>();

  const allRows: PlannedResponse[] = [];
  const metaRows: MetaRow[] = [];
  let totalOmitted = 0;

  for (const group of groups.values()) {
    const { cycleId, evaluateeId, companyId } = group[0]!;

    let categories = categoriesByCompany.get(companyId);
    if (!categories) {
      // ALL company categories (not just active): a category deactivated
      // between submit and shuffle must still resolve its buffered answers.
      categories = await tx
        .select({
          id: evaluatorRoleCategories.id,
          slug: evaluatorRoleCategories.slug,
          displayName: evaluatorRoleCategories.displayName,
          hierarchyLevel: evaluatorRoleCategories.hierarchyLevel,
        })
        .from(evaluatorRoleCategories)
        .where(eq(evaluatorRoleCategories.companyId, companyId));
      categoriesByCompany.set(companyId, categories);
    }

    // Respondent counts = completed assignments per category (one row per
    // respondent), NOT pending rows. Final, because the cycle is closed.
    const countRows = await tx
      .select({
        categoryId: cycleAssignments.evaluatorRoleCategoryId,
        n: sql<number>`count(*)::int`,
      })
      .from(cycleAssignments)
      .where(
        and(
          eq(cycleAssignments.cycleId, cycleId),
          eq(cycleAssignments.evaluateeId, evaluateeId),
          eq(cycleAssignments.isCompleted, true),
        ),
      )
      .groupBy(cycleAssignments.evaluatorRoleCategoryId);

    const completedCountsByCategoryId: Record<string, number> = {};
    for (const row of countRows) {
      completedCountsByCategoryId[row.categoryId] = Number(row.n);
    }

    const selfCategory = categories.find((c) => c.slug === SELF_SLUG);
    const hasSelfAssessment = selfCategory
      ? (completedCountsByCategoryId[selfCategory.id] ?? 0) > 0
      : false;

    const owner = await loadFeedbackOwner(tx, cycleId, evaluateeId);

    const { rows, omitted, buckets, quorumMet } = planEvaluateeResponses({
      cycleId,
      evaluateeId,
      pendingAnswers: group.map((r) => ({
        snapshotQuestionId: r.snapshotQuestionId,
        snapshotSectionId: r.snapshotSectionId,
        evaluatorRoleSlug: r.evaluatorRoleSlug,
        score: r.score,
        comment: r.comment,
      })),
      completedCountsByCategoryId,
      categories,
      hasSelfAssessment,
      feedbackOwnerName: owner?.name ?? null,
      ownerAnonymousCategoryId: owner?.answeredInCategoryId ?? null,
    });
    allRows.push(...rows);
    totalOmitted += omitted;

    // --- cycle_report_meta: the aggregates the member can't derive (RLS) ---

    // ANONYMOUS respondents: neither self nor the identified
    // `feedback_owner` evaluation of older cycles (M0043); an owner who
    // answered anonymously is one of them. The low-reliability caveat adds
    // the identified evaluation back at read time, because its scores feed
    // the means (src/lib/reports/aggregate.ts). This count is NOT the
    // quorum: that is `quorumMet`, the grouping's verdict above (M0045).
    const nonSelfRespondentCount = categories
      .filter((c) => !isStructuralRole(c.slug))
      .reduce((sum, c) => sum + (completedCountsByCategoryId[c.id] ?? 0), 0);

    // question → section (per cycle) and section → weight (per the evaluatee's
    // frozen snapshot template) feed the weighted final score.
    let questionToSection = questionSectionByCycle.get(cycleId);
    if (!questionToSection) {
      const qRows = await tx
        .select({
          id: cycleSnapshotQuestions.id,
          sectionId: cycleSnapshotQuestions.snapshotSectionId,
        })
        .from(cycleSnapshotQuestions)
        .where(eq(cycleSnapshotQuestions.cycleId, cycleId));
      questionToSection = new Map(qRows.map((r) => [r.id, r.sectionId]));
      questionSectionByCycle.set(cycleId, questionToSection);
    }

    const [templateRow] = await tx
      .select({ snapshotTemplateId: cycleAssignments.snapshotTemplateId })
      .from(cycleAssignments)
      .where(
        and(
          eq(cycleAssignments.cycleId, cycleId),
          eq(cycleAssignments.evaluateeId, evaluateeId),
          isNotNull(cycleAssignments.snapshotTemplateId),
        ),
      )
      .limit(1);
    const snapshotTemplateId = templateRow?.snapshotTemplateId ?? null;

    let weightBySectionId = new Map<string, number>();
    if (snapshotTemplateId) {
      let cached = weightsByTemplate.get(snapshotTemplateId);
      if (!cached) {
        const wRows = await tx
          .select({
            sectionId: cycleSnapshotTemplateSections.snapshotSectionId,
            weight: cycleSnapshotTemplateSections.weight,
          })
          .from(cycleSnapshotTemplateSections)
          .where(
            eq(
              cycleSnapshotTemplateSections.snapshotTemplateId,
              snapshotTemplateId,
            ),
          );
        cached = new Map(wRows.map((r) => [r.sectionId, r.weight]));
        weightsByTemplate.set(snapshotTemplateId, cached);
      }
      weightBySectionId = cached;
    }

    // Compute over the PLANNED rows (post-grouping, post-drop) so the headline
    // score matches the per-section/question means the report renders. Only
    // question answers carry a score; section comments (M0046) are text.
    const finalScores = computeFinalScores({
      rows: rows.filter(isQuestionAnswer),
      sectionByQuestionId: questionToSection,
      weightBySectionId,
    });

    metaRows.push({
      cycleId,
      evaluateeId,
      nonSelfRespondentCount,
      quorumMet,
      finalScore: toNumericString(finalScores.evaluators),
      finalScoreSelf: toNumericString(finalScores.self),
      // Composition the report displays ("Pares + Líderes + Gestores (5)") —
      // §3.5 transparency; the member can't rebuild it under RLS.
      buckets,
    });
  }

  // Global shuffle across ALL evaluatees/respondents — breaks any
  // insertion-order link between a written row and the submission it came from.
  shuffleInPlace(allRows);

  if (allRows.length > 0) {
    await tx.insert(responses).values(allRows);
  }

  // Upsert the per-evaluatee meta (regenerable; re-runs overwrite).
  if (metaRows.length > 0) {
    await tx
      .insert(cycleReportMeta)
      .values(metaRows)
      .onConflictDoUpdate({
        target: [cycleReportMeta.cycleId, cycleReportMeta.evaluateeId],
        set: {
          nonSelfRespondentCount: sql`excluded.non_self_respondent_count`,
          quorumMet: sql`excluded.quorum_met`,
          finalScore: sql`excluded.final_score`,
          finalScoreSelf: sql`excluded.final_score_self`,
          buckets: sql`excluded.buckets`,
          computedAt: sql`now()`,
        },
      });
  }

  // Delete exactly the rows we read, not a blanket DELETE. The lock taken
  // at the top means no submission lands mid-run; deleting by id keeps that
  // from being the only thing between a late row and its loss.
  await tx.delete(pendingSubmissions).where(
    inArray(
      pendingSubmissions.id,
      buffered.map((r) => r.id),
    ),
  );

  return {
    shuffled: allRows.length,
    omitted: totalOmitted,
    evaluatees: groups.size,
    metaWritten: metaRows.length,
  };
}
