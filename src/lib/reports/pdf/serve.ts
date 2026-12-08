import { renderToBuffer } from "@react-pdf/renderer";

import { type ReportBucketMeta } from "@/lib/anonymity/response-planning";
import { type ReportData } from "@/lib/reports/aggregate";
import {
  type ReportCycleMeta,
  type ReportFinalScore,
} from "@/lib/reports/query";

import { registerPdfFonts } from "./fonts";
import { ReportPdf } from "./ReportPdf";

/**
 * Shared serving layer for the report PDF — used by the evaluatee route
 * (/relatorio/[cycleId]/pdf) and the admin per-evaluatee route
 * (/admin/ciclos/[id]/relatorio/[evaluateeId]/pdf). Both render the SAME
 * post-grouping document; only the access guard differs (and lives in each
 * route). Filename: sonar-relatorio-360-{ciclo}-{primeiro-nome}.pdf
 * (naming decision 2026-06-10).
 */
export async function renderReportPdfResponse(input: {
  evaluateeName: string;
  evaluateeJobTitle: string | null;
  cycle: ReportCycleMeta;
  data: ReportData;
  finalScore: ReportFinalScore | null;
  buckets: ReportBucketMeta[];
}): Promise<Response> {
  registerPdfFonts();

  const buffer = await renderToBuffer(
    ReportPdf({ ...input, generatedAt: new Date() }),
  );

  const firstName = input.evaluateeName.split(/\s+/)[0] ?? "";
  const filename = `sonar-relatorio-360-${slugify(input.cycle.name)}-${slugify(firstName)}.pdf`;

  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}

/** Name → safe ASCII filename chunk (strip combining accents U+0300–U+036F). */
export function slugify(name: string): string {
  return (
    name
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "x"
  );
}
