import { type NextRequest } from "next/server";

import { renderToBuffer } from "@react-pdf/renderer";

import { auth } from "@/auth";
import { getCompanyContext } from "@/lib/auth/context";
import { getEvaluateeReport } from "@/lib/reports/query";

import { registerPdfFonts } from "./fonts";
import { ReportPdf } from "./ReportPdf";

/**
 * Sonar — GET /relatorio/[cycleId]/pdf. PRIVACY-CRITICAL, same contract as
 * the screen report: the document is generated for the LOGGED-IN evaluatee
 * only (`evaluateeId = ctx.userId`, never from the URL) and only when the
 * cycle is closed with quorum. Content is the same post-grouping ReportView
 * the screen renders — bucket labels + counts, never evaluator names.
 *
 * Generation is server-side via @react-pdf/renderer (born-PDF document,
 * decision 2026-06-10 v2 — not a printed page). Response is an attachment;
 * no caching (the no-store default of route handlers is right for a
 * personal document).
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

  registerPdfFonts();

  const buffer = await renderToBuffer(
    ReportPdf({
      evaluateeName,
      cycle: view.cycle,
      data: view.data,
      finalScore: view.finalScore,
      buckets: view.buckets,
      generatedAt: new Date(),
    }),
  );

  // sonar-relatorio-360-{ciclo}-{primeiro nome} (naming decision 2026-06-10).
  const firstName = evaluateeName.split(/\s+/)[0] ?? "";
  const filename = `sonar-relatorio-360-${slugify(view.cycle.name)}-${slugify(firstName)}.pdf`;
  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}

/** Cycle name → safe ASCII filename chunk. */
function slugify(name: string): string {
  return (
    name
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "ciclo"
  );
}
