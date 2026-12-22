import { and, asc, count, desc, eq, inArray, ne, sql } from "drizzle-orm";

import { withTenant } from "@/db";
import {
  cycleAssignments,
  cycleReportMeta,
  cycles,
  users,
} from "@/db/schema";
import { type CompanyContext } from "@/lib/auth/context";
import { isAwaitingClose } from "@/lib/cycles/awaiting-close";
import { listCyclesReleasedEarlyFor } from "@/lib/reports/early-release";
import { getReportStatus, type ReportStatus } from "@/lib/reports/status";

/**
 * Sonar — admin home queries.
 *
 * The admin/super_admin home shows two layers: the personal layer
 * (Pendentes / Concluídas / Meus relatórios — reused as-is from the
 * member dashboard at src/app/(app)/dashboard/queries.ts) and a global
 * layer with one card per active/closed cycle in the in-view company.
 *
 * `listCompanyCyclesOverview` produces the global layer. It returns
 * cycles with their evaluatees and, for each evaluatee, the count of
 * respondents who have completed plus the qualitative report status
 * derived via `getReportStatus()` from the quorum verdict the closing
 * worker persisted (cycle_report_meta.quorum_met, M0045). The completed
 * count is progress only: it includes the self-assessment and says
 * nothing about the anonymity floor. Both counts AND the enum are
 * surfaced — admins legitimately need progress visibility ("3 of 5
 * have responded for Lucia") to manage the cycle. This is information
 * admin already has implicitly via the assignment graph they
 * orchestrated; exposing the aggregate count adds no privacy
 * regression beyond what assignment knowledge already grants. Member
 * dashboard, by contrast, never exposes counts.
 *
 * Scoping: for `admin`, RLS auto-restricts to their company; the
 * explicit `eq(cycles.companyId, companyId)` is redundant but kept for
 * symmetry with super_admin. For `super_admin`, RLS admits all rows
 * and the explicit WHERE narrows to the cookie-selected company.
 */

export interface CycleEvaluateeProgress {
  evaluateeId: string;
  evaluateeName: string;
  completedCount: number;
  totalCount: number;
  status: ReportStatus;
  /** For "scheduled": when the reader, as the evaluatee, starts reading
   *  their own report (M0041). */
  releaseAt: Date | null;
  /** The reader rated this person and the result is withheld from them
   *  (M0037, docs/ANONYMITY.md §3.13): the status above says nothing. */
  withheldFromReader: boolean;
  /** Evaluator roster for this evaluatee (the assignment graph the admin
   *  authored). Names only — never a per-evaluator completion flag, so
   *  the "x de y concluíram" aggregate can't be resolved to who answered. */
  evaluators: { id: string; name: string; isSelf: boolean }[];
}

export interface CycleOverview {
  cycleId: string;
  cycleName: string;
  cycleStatus: "active" | "closed";
  responseWindowEnd: Date;
  /** Active with the response window over (src/lib/cycles/awaiting-close.ts). */
  awaitingClose: boolean;
  evaluatees: CycleEvaluateeProgress[];
}

export async function listCompanyCyclesOverview(
  ctx: CompanyContext,
  companyId: string,
): Promise<CycleOverview[]> {
  return withTenant(ctx, async (tx) => {
    // First, fetch all cycles in scope. Drafts are excluded — they
    // have no assignments yet and nothing to show in this view.
    const cycleRows = await tx
      .select({
        id: cycles.id,
        name: cycles.name,
        status: cycles.status,
        responseWindowEnd: cycles.responseWindowEnd,
        reportReleaseAt: cycles.reportReleaseAt,
        activatedAt: cycles.activatedAt,
        createdAt: cycles.createdAt,
      })
      .from(cycles)
      .where(
        and(
          eq(cycles.companyId, companyId),
          inArray(cycles.status, ["active", "closed"]),
        ),
      )
      .orderBy(
        sql`${cycles.activatedAt} DESC NULLS LAST`,
        desc(cycles.createdAt),
      );

    if (cycleRows.length === 0) return [];

    const cycleIds = cycleRows.map((c) => c.id);

    // One row per (cycle, evaluatee) with progress counts. Joins
    // users on the evaluatee side only; the evaluator roster (names for
    // the drill-down) is fetched separately in rosterRows below.
    const progressRows = await tx
      .select({
        cycleId: cycleAssignments.cycleId,
        evaluateeId: cycleAssignments.evaluateeId,
        evaluateeName: users.name,
        completedCount: count(
          sql`CASE WHEN ${cycleAssignments.isCompleted} THEN 1 END`,
        ),
        totalCount: count(cycleAssignments.id),
      })
      .from(cycleAssignments)
      .innerJoin(users, eq(users.id, cycleAssignments.evaluateeId))
      .where(inArray(cycleAssignments.cycleId, cycleIds))
      .groupBy(
        cycleAssignments.cycleId,
        cycleAssignments.evaluateeId,
        users.name,
      )
      .orderBy(asc(users.name));

    // Evaluator roster per (cycle, evaluatee). Joins users on
    // evaluator_id — surfaced deliberately for the admin drill-down
    // (cycle → avaliado → avaliadores). This is the assignment graph the
    // admin authored, NOT response content (responses is never touched
    // here), and only names are exposed — no per-evaluator status — so
    // response↔evaluator unlinkability holds. See docs/ANONYMITY.md §3.1.
    const rosterRows = await tx
      .select({
        cycleId: cycleAssignments.cycleId,
        evaluateeId: cycleAssignments.evaluateeId,
        evaluatorId: cycleAssignments.evaluatorId,
        evaluatorName: users.name,
      })
      .from(cycleAssignments)
      .innerJoin(users, eq(users.id, cycleAssignments.evaluatorId))
      .where(inArray(cycleAssignments.cycleId, cycleIds))
      .orderBy(asc(users.name));

    type Evaluator = { id: string; name: string; isSelf: boolean };
    const rosterByCycleEvaluatee = new Map<string, Map<string, Evaluator[]>>();
    for (const r of rosterRows) {
      const byEvaluatee =
        rosterByCycleEvaluatee.get(r.cycleId) ?? new Map<string, Evaluator[]>();
      const list = byEvaluatee.get(r.evaluateeId) ?? [];
      list.push({
        id: r.evaluatorId,
        name: r.evaluatorName,
        isSelf: r.evaluatorId === r.evaluateeId,
      });
      byEvaluatee.set(r.evaluateeId, list);
      rosterByCycleEvaluatee.set(r.cycleId, byEvaluatee);
    }

    // "Is there a report" is the closing grouping's verdict, read from the
    // meta rows this reader may see. An evaluatee without a visible row has
    // no report for this reader (nobody answered, or RLS withheld the row).
    const metaRows = await tx
      .select({
        cycleId: cycleReportMeta.cycleId,
        evaluateeId: cycleReportMeta.evaluateeId,
        quorumMet: cycleReportMeta.quorumMet,
      })
      .from(cycleReportMeta)
      .where(inArray(cycleReportMeta.cycleId, cycleIds));
    const quorumByKey = new Map(
      metaRows.map((r) => [`${r.cycleId} ${r.evaluateeId}`, r.quorumMet]),
    );

    // The reader's own completed evaluations of other people. Whoever the
    // reader rated has a meta row once the cycle closes, so a missing one
    // was withheld by M0037. super_admin never takes part in a cycle.
    const ratedRows =
      ctx.role === "admin"
        ? await tx
            .select({
              cycleId: cycleAssignments.cycleId,
              evaluateeId: cycleAssignments.evaluateeId,
            })
            .from(cycleAssignments)
            .where(
              and(
                inArray(cycleAssignments.cycleId, cycleIds),
                eq(cycleAssignments.evaluatorId, ctx.userId),
                ne(cycleAssignments.evaluateeId, ctx.userId),
                eq(cycleAssignments.isCompleted, true),
              ),
            )
        : [];
    const ratedKeys = new Set(
      ratedRows.map((r) => `${r.cycleId} ${r.evaluateeId}`),
    );

    // The reader's own report may have been released before the date by
    // their feedback owner (M0047). Only an admin is ever an evaluatee.
    const ownEarlyReleases =
      ctx.role === "admin"
        ? await listCyclesReleasedEarlyFor(tx, cycleIds, ctx.userId)
        : new Set<string>();

    const now = new Date();
    const byCycle = new Map<string, CycleEvaluateeProgress[]>();
    for (const row of progressRows) {
      const cycle = cycleRows.find((c) => c.id === row.cycleId);
      if (!cycle) continue;
      const completed = Number(row.completedCount);
      const total = Number(row.totalCount);
      const key = `${row.cycleId} ${row.evaluateeId}`;
      const quorumMet = quorumByKey.get(key);
      const readerIsEvaluatee = row.evaluateeId === ctx.userId;
      const list = byCycle.get(row.cycleId) ?? [];
      list.push({
        evaluateeId: row.evaluateeId,
        evaluateeName: row.evaluateeName,
        completedCount: completed,
        totalCount: total,
        // The release gates only the reader's own report (M0041, M0047).
        status: getReportStatus(
          cycle.status as "draft" | "active" | "closed",
          quorumMet ?? false,
          readerIsEvaluatee
            ? {
                releaseAt: cycle.reportReleaseAt,
                releasedEarly: ownEarlyReleases.has(cycle.id),
                now,
              }
            : undefined,
        ),
        releaseAt: cycle.reportReleaseAt,
        withheldFromReader:
          cycle.status === "closed" &&
          quorumMet === undefined &&
          ratedKeys.has(key),
        evaluators:
          rosterByCycleEvaluatee.get(row.cycleId)?.get(row.evaluateeId) ?? [],
      });
      byCycle.set(row.cycleId, list);
    }

    return cycleRows.map((c) => ({
      cycleId: c.id,
      cycleName: c.name,
      cycleStatus: c.status as "active" | "closed",
      responseWindowEnd: c.responseWindowEnd,
      awaitingClose: isAwaitingClose(c, now),
      evaluatees: byCycle.get(c.id) ?? [],
    }));
  });
}
