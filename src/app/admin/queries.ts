import { and, asc, count, desc, eq, inArray, sql } from "drizzle-orm";

import { withTenant } from "@/db";
import { cycleAssignments, cycles, users } from "@/db/schema";
import { type CompanyContext } from "@/lib/auth/context";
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
 * derived via `getReportStatus()`. Both counts AND the enum are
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
}

export interface CycleOverview {
  cycleId: string;
  cycleName: string;
  cycleStatus: "active" | "closed";
  responseWindowEnd: Date;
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
    // users on the evaluatee side only — never on evaluator_id (the
    // admin view does not need or want a respondent identity column
    // surfacing here, even though admin sees the assignment graph
    // elsewhere; minimizing surfaces is cheap and habit-forming).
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

    const byCycle = new Map<string, CycleEvaluateeProgress[]>();
    for (const row of progressRows) {
      const cycle = cycleRows.find((c) => c.id === row.cycleId);
      if (!cycle) continue;
      const completed = Number(row.completedCount);
      const total = Number(row.totalCount);
      const list = byCycle.get(row.cycleId) ?? [];
      list.push({
        evaluateeId: row.evaluateeId,
        evaluateeName: row.evaluateeName,
        completedCount: completed,
        totalCount: total,
        status: getReportStatus(
          cycle.status as "draft" | "active" | "closed",
          completed,
          total,
        ),
      });
      byCycle.set(row.cycleId, list);
    }

    return cycleRows.map((c) => ({
      cycleId: c.id,
      cycleName: c.name,
      cycleStatus: c.status as "active" | "closed",
      responseWindowEnd: c.responseWindowEnd,
      evaluatees: byCycle.get(c.id) ?? [],
    }));
  });
}
