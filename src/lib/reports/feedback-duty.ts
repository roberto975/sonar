import { and, eq } from "drizzle-orm";

import { withTenant } from "@/db";
import { cycleEvaluatees, cycles, users } from "@/db/schema";
import { type CompanyContext } from "@/lib/auth/context";

/**
 * Sonar — is the caller the feedback owner of this evaluatee in this cycle?
 * (M0042, docs/ANONYMITY.md §3.16).
 *
 * The /devolutivas pages and PDF check this first and answer 404 otherwise.
 * RLS is the real gate for the report rows (a member reads them only as
 * owner); this check keeps an admin, who reads the whole company, from
 * using the owner's pages for someone they do not own, and gives the page
 * the evaluatee's name and frozen title.
 */
export interface FeedbackDutyHeader {
  cycleName: string;
  evaluateeName: string;
  jobTitle: string | null;
}

export async function findFeedbackDuty(
  ctx: CompanyContext,
  cycleId: string,
  evaluateeId: string,
): Promise<FeedbackDutyHeader | null> {
  const [row] = await withTenant(ctx, (tx) =>
    tx
      .select({
        cycleName: cycles.name,
        evaluateeName: users.name,
        jobTitle: cycleEvaluatees.jobTitle,
      })
      .from(cycleEvaluatees)
      .innerJoin(cycles, eq(cycles.id, cycleEvaluatees.cycleId))
      .innerJoin(users, eq(users.id, cycleEvaluatees.evaluateeId))
      .where(
        and(
          eq(cycleEvaluatees.cycleId, cycleId),
          eq(cycleEvaluatees.evaluateeId, evaluateeId),
          eq(cycleEvaluatees.feedbackOwnerId, ctx.userId),
        ),
      )
      .limit(1),
  );
  return row ?? null;
}
