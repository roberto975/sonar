import { eq } from "drizzle-orm";

import { withTenant } from "@/db";
import { users } from "@/db/schema";
import { getCompanyContext } from "@/lib/auth/context";
import { formatDateBRT } from "@/lib/dates";
import { audit } from "@/lib/logger";
import { renderReportPdfResponse } from "@/lib/reports/pdf/serve";
import { getEvaluateeReport } from "@/lib/reports/query";
import { getEvaluateesRatedBy } from "@/lib/reports/rater-access";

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
 *
 * An admin who rated this evaluatee in the cycle gets 403: knowing their own
 * answers, they could subtract them from the report (docs/ANONYMITY.md
 * §3.13). M0037 hides the same rows in RLS; the check here turns what would
 * be an empty report into a clear message.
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

  const { evaluatee, ratedByReader } = await withTenant(ctx, async (tx) => {
    const [user] = await tx
      .select({ name: users.name, email: users.email })
      .from(users)
      .where(eq(users.id, evaluateeId))
      .limit(1);
    // super_admin never takes part in a cycle, so only an admin can have rated.
    const rated =
      ctx.role === "admin" &&
      (await getEvaluateesRatedBy(tx, cycleId, ctx.userId)).has(evaluateeId);
    return { evaluatee: user, ratedByReader: rated };
  });
  if (!evaluatee) {
    return new Response("Avaliado não encontrado.", { status: 404 });
  }
  if (ratedByReader) {
    return new Response(
      "Você avaliou esta pessoa neste ciclo. Para proteger o anonimato dos outros avaliadores, o relatório dela não fica disponível para você.",
      { status: 403, headers: { "Content-Type": "text/plain; charset=utf-8" } },
    );
  }

  const view = await getEvaluateeReport(ctx, cycleId, evaluateeId);
  if (!view) {
    return new Response("Ciclo não encontrado.", { status: 404 });
  }
  if (view.status === "scheduled" && view.cycle.reportReleaseAt) {
    // M0041: the admin's OWN report, before the release date. Admins are
    // evaluated too and wait like everyone else (RLS hides the rows).
    return new Response(
      `Seu relatório fica disponível em ${formatDateBRT(view.cycle.reportReleaseAt)}. Até lá, ele não fica disponível nem para administradores.`,
      { status: 403, headers: { "Content-Type": "text/plain; charset=utf-8" } },
    );
  }
  if (view.status !== "available" || !view.data?.hasAnyNonSelf) {
    return new Response(
      "Relatório não disponível para este avaliado (ciclo em andamento ou sem o número mínimo de avaliadores para preservar o anonimato).",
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
    evaluateeJobTitle: view.evaluateeJobTitle,
    cycle: view.cycle,
    data: view.data,
    finalScore: view.finalScore,
    buckets: view.buckets,
  });
}
