import { and, eq } from "drizzle-orm";

import { withTenant } from "@/db";
import { companies, cycleEvaluatees, cycles, users } from "@/db/schema";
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

/** What the early release needs to know about the evaluatee and the cycle
 *  (M0047). Server-only: it carries the evaluatee's e-mail address. */
export interface ReleaseTarget {
  cycleName: string;
  cycleStatus: string;
  reportReleaseAt: Date | null;
  companyName: string;
  evaluateeName: string;
  evaluateeEmail: string;
  evaluateeIsActive: boolean;
}

/**
 * The same ownership check as findFeedbackDuty, for the release action:
 * null unless the caller is this evaluatee's feedback owner in this cycle.
 * Every table here is readable by a member owner under RLS (the
 * cycle_evaluatees rows they own, their company, its cycles and users).
 */
export async function findReleaseTarget(
  ctx: CompanyContext,
  cycleId: string,
  evaluateeId: string,
): Promise<ReleaseTarget | null> {
  const [row] = await withTenant(ctx, (tx) =>
    tx
      .select({
        cycleName: cycles.name,
        cycleStatus: cycles.status,
        reportReleaseAt: cycles.reportReleaseAt,
        companyName: companies.name,
        evaluateeName: users.name,
        evaluateeEmail: users.email,
        evaluateeIsActive: users.isActive,
      })
      .from(cycleEvaluatees)
      .innerJoin(cycles, eq(cycles.id, cycleEvaluatees.cycleId))
      .innerJoin(companies, eq(companies.id, cycles.companyId))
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
