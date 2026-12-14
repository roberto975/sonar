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
 * One reader who answered anonymously does read the report: the evaluatee's
 * FEEDBACK OWNER (M0045, decision 14/12/2026). The rule above exists
 * because of what subtraction leaves; for the owner, the closing grouping
 * already counted the floors without their own answer
 * (src/lib/anonymity/grouping.ts), so what is left after subtracting is a
 * pair at the floor, or three in a named group, as for any other reader.
 * So an admin is not "rated" for an evaluatee they are the feedback owner
 * of. Nobody else gets this: the grouping discounts one person only.
 *
 * The app applies the rule first, so the admin gets a clear message instead
 * of an empty report; RLS (M0037) holds even if a code path forgets.
 */

import { and, eq, isNull, ne, or } from "drizzle-orm";

import type { Tx } from "@/db";
import {
  cycleAssignments,
  cycleEvaluatees,
  evaluatorRoleCategories,
} from "@/db/schema";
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
 * assignments), minus those `userId` is the feedback owner of. Runs under
 * the caller's tenant context: an admin reads their own assignments like
 * any other company row.
 */
export async function getEvaluateesRatedBy(
  tx: Tx,
  cycleId: string,
  userId: string,
): Promise<Set<string>> {
  // Two evaluations are not "rated", the same two the M0045 policies skip:
  //   - the identified one under `feedback_owner` (cycles started before
  //     M0045): those answers are shown, named, in the report; nothing
  //     hidden to subtract them from;
  //   - any evaluation by the evaluatee's feedback owner: the closing
  //     grouping left that answer out of the floors.
  const rows = await tx
    .select({ evaluateeId: cycleAssignments.evaluateeId })
    .from(cycleAssignments)
    .innerJoin(
      evaluatorRoleCategories,
      eq(evaluatorRoleCategories.id, cycleAssignments.evaluatorRoleCategoryId),
    )
    .leftJoin(
      cycleEvaluatees,
      and(
        eq(cycleEvaluatees.cycleId, cycleAssignments.cycleId),
        eq(cycleEvaluatees.evaluateeId, cycleAssignments.evaluateeId),
      ),
    )
    .where(
      and(
        eq(cycleAssignments.cycleId, cycleId),
        eq(cycleAssignments.evaluatorId, userId),
        ne(cycleAssignments.evaluateeId, userId),
        eq(cycleAssignments.isCompleted, true),
        ne(evaluatorRoleCategories.slug, FEEDBACK_OWNER_SLUG),
        or(
          isNull(cycleEvaluatees.feedbackOwnerId),
          ne(cycleEvaluatees.feedbackOwnerId, userId),
        ),
      ),
    );
  return new Set(rows.map((row) => row.evaluateeId));
}
