/**
 * Sonar — what an admin may read about someone they rated. PRIVACY-CRITICAL
 * (docs/ANONYMITY.md §3.13; migration M0037 enforces the same rule in RLS).
 *
 * Admins take part in cycles as raters (M0030) and read their company's
 * reports (M0033). An admin who rated a colleague knows their own answers, so
 * the colleague's report would let them subtract themselves from the
 * aggregates:
 *   - Report (page/PDF): closed to the admin at any rater count. With exactly
 *     2 non-self raters the remainder is the other rater's answers, comments
 *     included, and the admin knows who that rater is (admins read
 *     cycle_assignments).
 *   - Final score (grade sheet): kept with 3+ raters, where subtraction only
 *     yields the mean of the others; hidden with exactly 2, where
 *     2 × final score − own score = the other rater's score.
 *
 * "Rated" = a COMPLETED assignment with the reader as evaluator and someone
 * else as evaluatee: the self-assessment never blocks, and an unanswered
 * assignment put nothing into the data.
 *
 * The app applies the rule first, so the admin gets a clear message instead
 * of an empty report; RLS (M0037) holds even if a code path forgets.
 */

import { and, eq, ne } from "drizzle-orm";

import type { Tx } from "@/db";
import { cycleAssignments, evaluatorRoleCategories } from "@/db/schema";
import { FEEDBACK_OWNER_SLUG } from "@/lib/anonymity/structural-roles";

/** The rater count at which subtracting one's own score leaves exactly one
 *  other person's score. */
const SINGLE_CO_RATER_COUNT = 2;

/**
 * PURE. Whether showing this evaluatee's final score to the reader would
 * expose the score of the one other non-self rater.
 */
export function finalScoreExposesCoRater(input: {
  ratedByReader: boolean;
  nonSelfRespondentCount: number;
}): boolean {
  return (
    input.ratedByReader &&
    input.nonSelfRespondentCount === SINGLE_CO_RATER_COUNT
  );
}

/**
 * The evaluatees `userId` rated in `cycleId` (completed, non-self
 * assignments). Runs under the caller's tenant context: an admin reads their
 * own assignments like any other company row.
 */
export async function getEvaluateesRatedBy(
  tx: Tx,
  cycleId: string,
  userId: string,
): Promise<Set<string>> {
  // The feedback owner's identified evaluation (M0043) is not "rated":
  // those answers are shown, named, in the report; nothing hidden to
  // subtract them from. Same rule as the M0043 policies.
  const rows = await tx
    .select({ evaluateeId: cycleAssignments.evaluateeId })
    .from(cycleAssignments)
    .innerJoin(
      evaluatorRoleCategories,
      eq(evaluatorRoleCategories.id, cycleAssignments.evaluatorRoleCategoryId),
    )
    .where(
      and(
        eq(cycleAssignments.cycleId, cycleId),
        eq(cycleAssignments.evaluatorId, userId),
        ne(cycleAssignments.evaluateeId, userId),
        eq(cycleAssignments.isCompleted, true),
        ne(evaluatorRoleCategories.slug, FEEDBACK_OWNER_SLUG),
      ),
    );
  return new Set(rows.map((row) => row.evaluateeId));
}
