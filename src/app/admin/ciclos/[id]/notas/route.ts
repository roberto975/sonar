import { eq } from "drizzle-orm";
import ExcelJS from "exceljs";

import { withTenant } from "@/db";
import { cycleReportMeta, cycles, users } from "@/db/schema";
import { getCompanyContext } from "@/lib/auth/context";
import { audit } from "@/lib/logger";
import { slugify } from "@/lib/reports/pdf/serve";

/**
 * Sonar — GET /admin/ciclos/[id]/notas: the cycle's final scores as an
 * .xlsx download (PRODUCT decision 2026-06-10, enabled by M0033).
 *
 * One row per evaluatee with a cycle_report_meta row: name, e-mail,
 * non-self evaluator count, weighted final score (0–100), self score,
 * and availability (the anonymity quorum still applies — a no-quorum
 * evaluatee shows no scores here either, same rule as the report).
 *
 * The sheet leads with the administrative-use caveat (docs/LIMITS.md §1):
 * the export is exactly the artifact that invites score-based decisions,
 * so the warning travels INSIDE the file, not just on a page somewhere.
 */
export async function GET(
  _request: Request,
  props: { params: Promise<{ id: string }> },
) {
  const { id: cycleId } = await props.params;

  let ctx;
  try {
    ctx = await getCompanyContext();
  } catch {
    return new Response("Unauthorized", { status: 401 });
  }
  if (ctx.role !== "admin" && ctx.role !== "super_admin") {
    return new Response("Forbidden", { status: 403 });
  }

  const result = await withTenant(ctx, async (tx) => {
    const [cycle] = await tx
      .select({ name: cycles.name, status: cycles.status })
      .from(cycles)
      .where(eq(cycles.id, cycleId))
      .limit(1);
    if (!cycle) return null;

    const rows = await tx
      .select({
        name: users.name,
        email: users.email,
        nonSelfRespondentCount: cycleReportMeta.nonSelfRespondentCount,
        finalScore: cycleReportMeta.finalScore,
        finalScoreSelf: cycleReportMeta.finalScoreSelf,
      })
      .from(cycleReportMeta)
      .innerJoin(users, eq(users.id, cycleReportMeta.evaluateeId))
      .where(eq(cycleReportMeta.cycleId, cycleId))
      .orderBy(users.name);

    return { cycle, rows };
  });

  if (!result) {
    return new Response("Ciclo não encontrado.", { status: 404 });
  }
  if (result.cycle.status !== "closed") {
    return new Response(
      "As notas só existem após o encerramento do ciclo.",
      { status: 409, headers: { "Content-Type": "text/plain; charset=utf-8" } },
    );
  }

  // §3.11 external trail: the cycle-wide scores sheet left the building.
  audit.reportExport({
    kind: "final_scores_xlsx",
    cycleId,
    requestedByUserId: ctx.userId,
    requestedByRole: ctx.role,
  });

  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Sonar";
  const sheet = workbook.addWorksheet("Notas finais");

  sheet.columns = [
    { key: "name", width: 32 },
    { key: "email", width: 34 },
    { key: "evaluators", width: 14 },
    { key: "finalScore", width: 12 },
    { key: "selfScore", width: 14 },
    { key: "situation", width: 22 },
  ];

  const title = sheet.addRow([`Sonar — Notas finais · ${result.cycle.name}`]);
  title.font = { bold: true, size: 14 };
  sheet.mergeCells(1, 1, 1, 6);

  const caveat = sheet.addRow([
    "Resultados destinados a desenvolvimento. Usar notas de 360 para decisões administrativas (promoção, remuneração, desligamento) degrada a qualidade das respostas — ver /docs/uso-administrativo.",
  ]);
  caveat.font = { italic: true, size: 9, color: { argb: "FF5A6573" } };
  sheet.mergeCells(2, 1, 2, 6);
  sheet.addRow([]);

  const header = sheet.addRow([
    "Avaliado(a)",
    "E-mail",
    "Avaliadores",
    "Nota final",
    "Autoavaliação",
    "Situação",
  ]);
  header.font = { bold: true };

  for (const row of result.rows) {
    const hasQuorum = row.nonSelfRespondentCount >= 2;
    sheet.addRow([
      row.name,
      row.email,
      row.nonSelfRespondentCount,
      hasQuorum && row.finalScore !== null ? Number(row.finalScore) : "—",
      hasQuorum && row.finalScoreSelf !== null
        ? Number(row.finalScoreSelf)
        : "—",
      hasQuorum ? "Disponível" : "Sem quórum (anonimato)",
    ]);
  }

  const buffer = await workbook.xlsx.writeBuffer();
  const filename = `sonar-notas-${slugify(result.cycle.name)}.xlsx`;
  return new Response(new Uint8Array(buffer as ArrayBuffer), {
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}
