import { and, eq, inArray } from "drizzle-orm";

import { type Tx, withTenant } from "@/db";
import { reportReleases } from "@/db/schema";
import { type CompanyContext } from "@/lib/auth/context";

/**
 * Sonar — reading the early releases (M0047, board request 21/12/2026;
 * docs/ANONYMITY.md §3.15).
 *
 * A row in report_releases means the feedback owner released that evaluatee
 * before the cycle's date. Every reader that decides "may this evaluatee
 * read yet?" asks here and hands the answer to isReportReleased (release.ts)
 * together with the date. The RLS policies on responses and
 * cycle_report_meta ask the same table, so the screen and the database
 * cannot disagree for long: if they did, the screen would promise a report
 * the database does not return.
 *
 * Reads run under the caller's RLS: an evaluatee sees the row about
 * themself, a feedback owner the rows they made, an admin their company's,
 * the crons (super_admin context) all of them. Nothing here writes: the
 * only INSERT is the owner's action.
 */

/** When `evaluateeId` was released early in `cycleId`; null when not. */
export async function findEarlyRelease(
  tx: Tx,
  cycleId: string,
  evaluateeId: string,
): Promise<Date | null> {
  const [row] = await tx
    .select({ releasedAt: reportReleases.releasedAt })
    .from(reportReleases)
    .where(
      and(
        eq(reportReleases.cycleId, cycleId),
        eq(reportReleases.evaluateeId, evaluateeId),
      ),
    )
    .limit(1);
  return row?.releasedAt ?? null;
}

/** findEarlyRelease as a yes/no, for a page that has no transaction open. */
export async function wasReleasedEarly(
  ctx: CompanyContext,
  cycleId: string,
  evaluateeId: string,
): Promise<boolean> {
  const releasedAt = await withTenant(ctx, (tx) =>
    findEarlyRelease(tx, cycleId, evaluateeId),
  );
  return releasedAt !== null;
}

/** The cycles, among `cycleIds`, where `evaluateeId` was released early. */
export async function listCyclesReleasedEarlyFor(
  tx: Tx,
  cycleIds: string[],
  evaluateeId: string,
): Promise<Set<string>> {
  if (cycleIds.length === 0) return new Set();
  const rows = await tx
    .select({ cycleId: reportReleases.cycleId })
    .from(reportReleases)
    .where(
      and(
        inArray(reportReleases.cycleId, cycleIds),
        eq(reportReleases.evaluateeId, evaluateeId),
      ),
    );
  return new Set(rows.map((row) => row.cycleId));
}
