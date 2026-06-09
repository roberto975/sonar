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
 * Per (closed) evaluatee it applies the §3.5 grouping (via
 * `planEvaluateeResponses` → the single source of truth `simulateGrouping`),
 * shuffles ALL rows globally so insertion order carries no who-submitted-what
 * signal, batch-inserts, and clears the processed buffer rows. `responses`
 * store NO evaluator_id — only the pooled role + a DATE (no time).
 *
 * Counts feeding the grouping come from `cycle_assignments` (is_completed) —
 * one row per respondent — NOT from `pending_submissions` (which has no
 * evaluator_id and N rows per respondent). The two never join. Because the
 * cycle is closed, is_completed is final, so these counts no longer move.
 *
 * Runs inside a system super_admin transaction (the only role that may read
 * `pending_submissions`); the caller is src/app/api/cron/daily/route.ts, which
 * closes due cycles (cycle_run_daily) BEFORE calling this so a cycle that
 * closes today is finalized in the same run. A cycle closed manually by an
 * admin is finalized by the next cron run (or directly, when the close action
 * calls this worker — Sprint 4 deliverable #8).
 */

import { and, eq, inArray, sql } from "drizzle-orm";

import { type Tx } from "@/db";
import {
  cycleAssignments,
  cycles,
  evaluatorRoleCategories,
  pendingSubmissions,
  responses,
} from "@/db/schema";

import { type CategoryMeta } from "./grouping";
import {
  planEvaluateeResponses,
  type PlannedResponse,
} from "./response-planning";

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
}

/**
 * Drain `pending_submissions` → `responses` for every buffered (cycle,
 * evaluatee) whose cycle has CLOSED. Reads the buffer once (capturing ids for
 * a race-safe delete), plans each evaluatee's rows over the final respondent
 * counts, shuffles GLOBALLY, batch-inserts, then deletes exactly the rows it
 * read. The caller provides a super_admin transaction and has already closed
 * due cycles. Active cycles' buffers are left entirely untouched.
 */
export async function runClosingShuffle(tx: Tx): Promise<ShuffleResult> {
  // Only closed cycles. The join also carries company_id so we don't re-query
  // cycles per group below. Active-cycle answers stay in the buffer.
  const buffered = await tx
    .select({
      id: pendingSubmissions.id,
      cycleId: pendingSubmissions.cycleId,
      companyId: cycles.companyId,
      evaluateeId: pendingSubmissions.evaluateeId,
      snapshotQuestionId: pendingSubmissions.snapshotQuestionId,
      evaluatorRoleSlug: pendingSubmissions.evaluatorRoleSlug,
      score: pendingSubmissions.score,
      comment: pendingSubmissions.comment,
    })
    .from(pendingSubmissions)
    .innerJoin(cycles, eq(cycles.id, pendingSubmissions.cycleId))
    .where(eq(cycles.status, "closed"));

  if (buffered.length === 0) {
    return { shuffled: 0, omitted: 0, evaluatees: 0 };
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

  // Per-run cache (cycles in one run usually share a handful of companies).
  const categoriesByCompany = new Map<string, CategoryMeta[]>();

  const allRows: PlannedResponse[] = [];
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

    const selfCategory = categories.find((c) => c.slug === "self");
    const hasSelfAssessment = selfCategory
      ? (completedCountsByCategoryId[selfCategory.id] ?? 0) > 0
      : false;

    const { rows, omitted } = planEvaluateeResponses({
      cycleId,
      evaluateeId,
      pendingAnswers: group.map((r) => ({
        snapshotQuestionId: r.snapshotQuestionId,
        evaluatorRoleSlug: r.evaluatorRoleSlug,
        score: r.score,
        comment: r.comment,
      })),
      completedCountsByCategoryId,
      categories,
      hasSelfAssessment,
    });
    allRows.push(...rows);
    totalOmitted += omitted;
  }

  // Global shuffle across ALL evaluatees/respondents — breaks any
  // insertion-order link between a written row and the submission it came from.
  shuffleInPlace(allRows);

  if (allRows.length > 0) {
    await tx.insert(responses).values(allRows);
  }

  // Race-safe: delete exactly the rows we read (not a blanket DELETE), so a
  // submission that landed mid-run survives for the next run.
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
  };
}
