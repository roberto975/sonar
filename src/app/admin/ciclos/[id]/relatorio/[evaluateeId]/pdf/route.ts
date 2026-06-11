import { eq } from "drizzle-orm";

import { withTenant } from "@/db";
import { users } from "@/db/schema";
import { getCompanyContext } from "@/lib/auth/context";
import { audit } from "@/lib/logger";
import { renderReportPdfResponse } from "@/lib/reports/pdf/serve";
import { getEvaluateeReport } from "@/lib/reports/query";

/**
 * Sonar — GET /admin/ciclos/[id]/relatorio/[evaluateeId]/pdf.
 *
 * The admin download of one evaluatee's report PDF (PRODUCT decision
 * 2026-06-10, enabled by M0033 — see the migration header for why this
 * reversed the earlier "completion status only" stance). The document is
 * IDENTICAL to the one the evaluatee downloads: post-grouping aggregates,
 * bucket labels + counts, never evaluator names — evaluator anonymity does
 * not depend on who reads the report.
 *
 * Scope guards, in layers: role gate here (admin/super_admin only); the
 * evaluatee lookup runs under the caller's tenant context, so a foreign
 * evaluateeId resolves to nothing (RLS) → 404; every report read inside
 * getEvaluateeReport is RLS-scoped the same way.
 */
export async function GET(
  _request: Request,
  props: { params: Promise<{ id: string; evaluateeId: string }> },
) {
  const { id: cycleId, evaluateeId } = await props.params;

  let ctx;
  try {
    ctx = await getCompanyContext();
  } catch {
    return new Response("Unauthorized", { status: 401 });
  }
  if (ctx.role !== "admin" && ctx.role !== "super_admin") {
    return new Response("Forbidden", { status: 403 });
  }

  const [evaluatee] = await withTenant(ctx, (tx) =>
    tx
      .select({ name: users.name, email: users.email })
      .from(users)
      .where(eq(users.id, evaluateeId))
      .limit(1),
  );
  if (!evaluatee) {
    return new Response("Avaliado não encontrado.", { status: 404 });
  }

  const view = await getEvaluateeReport(ctx, cycleId, evaluateeId);
  if (!view) {
    return new Response("Ciclo não encontrado.", { status: 404 });
  }
  if (view.status !== "available" || !view.data?.hasAnyNonSelf) {
    return new Response(
      "Relatório não disponível para este avaliado (ciclo em andamento ou sem o quórum mínimo de 2 avaliadores).",
      { status: 409, headers: { "Content-Type": "text/plain; charset=utf-8" } },
    );
  }

  // §3.11 external trail: an ADMIN pulled an evaluatee's report — the
  // legitimate-access line an auditor asks about first (M0033 decision).
  audit.reportExport({
    kind: "report_pdf",
    cycleId,
    evaluateeId,
    requestedByUserId: ctx.userId,
    requestedByRole: ctx.role,
  });

  return renderReportPdfResponse({
    evaluateeName: evaluatee.name?.trim() || evaluatee.email,
    cycle: view.cycle,
    data: view.data,
    finalScore: view.finalScore,
    buckets: view.buckets,
  });
}
