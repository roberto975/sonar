import { type NextRequest } from "next/server";

import { auth } from "@/auth";
import { getCompanyContext } from "@/lib/auth/context";
import { audit } from "@/lib/logger";
import { renderReportPdfResponse } from "@/lib/reports/pdf/serve";
import { getEvaluateeReport } from "@/lib/reports/query";

/**
 * Sonar — GET /relatorio/[cycleId]/pdf. PRIVACY-CRITICAL, same contract as
 * the screen report: the document is generated for the LOGGED-IN evaluatee
 * only (`evaluateeId = ctx.userId`, never from the URL) and only when the
 * cycle is closed with quorum. Content is the same post-grouping ReportView
 * the screen renders — bucket labels + counts, never evaluator names.
 *
 * Generation (born-PDF via @react-pdf/renderer) lives in
 * src/lib/reports/pdf — shared with the admin per-evaluatee route
 * (/admin/ciclos/[id]/relatorio/[evaluateeId]/pdf), which carries its own
 * guard.
 */
export async function GET(
  request: NextRequest,
  props: { params: Promise<{ cycleId: string }> },
) {
  const { cycleId } = await props.params;

  // The proxy already gates /relatorio/* pages, but a route handler must
  // hold its own line (CLAUDE.md §7): no session → 401, no redirect dance.
  let ctx;
  try {
    ctx = await getCompanyContext();
  } catch {
    return new Response("Unauthorized", { status: 401 });
  }

  const view = await getEvaluateeReport(ctx, cycleId, ctx.userId);
  if (!view || view.status !== "available" || !view.data?.hasAnyNonSelf) {
    // Nothing exportable — send the caller to the screen route, which
    // explains the actual state (collecting / unavailable / processing).
    return Response.redirect(
      new URL(`/relatorio/${cycleId}`, request.nextUrl.origin),
      303,
    );
  }

  const session = await auth();
  const evaluateeName =
    session?.user?.name?.trim() || session?.user?.email || "Avaliado(a)";

  // §3.11 external trail: who pulled which report artifact.
  audit.reportExport({
    kind: "report_pdf",
    cycleId,
    evaluateeId: ctx.userId,
    requestedByUserId: ctx.userId,
    requestedByRole: ctx.role,
  });

  return renderReportPdfResponse({
    evaluateeName,
    evaluateeJobTitle: view.evaluateeJobTitle,
    cycle: view.cycle,
    data: view.data,
    finalScore: view.finalScore,
    buckets: view.buckets,
  });
}
