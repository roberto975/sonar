import { and, eq, inArray } from "drizzle-orm";
import ExcelJS from "exceljs";

import { withTenant } from "@/db";
import { cycleEvaluatees, cycleReportMeta, cycles, users } from "@/db/schema";
import { getCompanyContext } from "@/lib/auth/context";
import { formatDateBRT } from "@/lib/dates";
import { audit } from "@/lib/logger";
import { slugify } from "@/lib/reports/pdf/serve";
import { findEarlyRelease } from "@/lib/reports/early-release";
import { isReportReleased } from "@/lib/reports/release";
import {
  finalScoreExposesCoRater,
  getEvaluateesRatedBy,
} from "@/lib/reports/rater-access";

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
 *
 * One exception per reader (docs/ANONYMITY.md §3.13): when the admin was one
 * of exactly 2 non-self raters of an evaluatee, that evaluatee's scores are
 * left blank, because 2 × final score − own score = the other rater's score.
 * M0037 hides that cycle_report_meta row from the admin in RLS, so the row
 * comes back from the rated set instead of the meta query.
 */

const HIDDEN_SITUATION = "Nota oculta: você avaliou esta pessoa";

interface SheetRow {
  name: string;
  email: string;
  evaluators: number | "—";
  finalScore: number | "—";
  selfScore: number | "—";
  situation: string;
}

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
      .select({
        name: cycles.name,
        status: cycles.status,
        reportReleaseAt: cycles.reportReleaseAt,
      })
      .from(cycles)
      .where(eq(cycles.id, cycleId))
      .limit(1);
    if (!cycle) return null;

    const metaRows = await tx
      .select({
        evaluateeId: cycleReportMeta.evaluateeId,
        name: users.name,
        email: users.email,
        nonSelfRespondentCount: cycleReportMeta.nonSelfRespondentCount,
        quorumMet: cycleReportMeta.quorumMet,
        finalScore: cycleReportMeta.finalScore,
        finalScoreSelf: cycleReportMeta.finalScoreSelf,
      })
      .from(cycleReportMeta)
      .innerJoin(users, eq(users.id, cycleReportMeta.evaluateeId))
      .where(eq(cycleReportMeta.cycleId, cycleId));

    // super_admin never takes part in a cycle, so only an admin can have rated.
    const rated =
      ctx.role === "admin"
        ? await getEvaluateesRatedBy(tx, cycleId, ctx.userId)
        : new Set<string>();

    // Rated evaluatees whose meta row RLS withheld (the 2-rater case). An
    // evaluatee the admin rated always has a meta row once the cycle closes,
    // so a missing one is the M0037 exception.
    const visibleIds = new Set(metaRows.map((row) => row.evaluateeId));
    const withheldIds = [...rated].filter((id) => !visibleIds.has(id));
    const withheld = withheldIds.length
      ? await tx
          .select({ name: users.name, email: users.email })
          .from(users)
          .where(inArray(users.id, withheldIds))
      : [];

    // M0041: an admin evaluated in this cycle waits for the release like
    // everyone else (the date, or their feedback owner's early release,
    // M0047), so RLS withholds their own meta row until then. Show the row
    // with the date instead of dropping it silently.
    const ownReportWaits =
      ctx.role === "admin" &&
      !isReportReleased({
        releaseAt: cycle.reportReleaseAt,
        releasedEarly:
          (await findEarlyRelease(tx, cycleId, ctx.userId)) !== null,
        now: new Date(),
      });
    const ownRow = ownReportWaits
      ? await tx
          .select({ name: users.name, email: users.email })
          .from(cycleEvaluatees)
          .innerJoin(users, eq(users.id, cycleEvaluatees.evaluateeId))
          .where(
            and(
              eq(cycleEvaluatees.cycleId, cycleId),
              eq(cycleEvaluatees.evaluateeId, ctx.userId),
            ),
          )
      : [];

    const rows: SheetRow[] = [
      ...metaRows.map((row) => toSheetRow(row, rated.has(row.evaluateeId))),
      ...withheld.map((user) => hiddenSheetRow(user, HIDDEN_SITUATION)),
      ...ownRow.map((user) =>
        hiddenSheetRow(
          user,
          `Seu resultado: disponível em ${formatDateBRT(cycle.reportReleaseAt!)}`,
        ),
      ),
    ].sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));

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
    { key: "evaluators", width: 22 },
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
    // The count behind the anonymity quorum: the feedback owner's
    // identified evaluation is not in it.
    "Avaliadores anônimos",
    "Nota final",
    "Autoavaliação",
    "Situação",
  ]);
  header.font = { bold: true };

  for (const row of result.rows) {
    sheet.addRow([
      row.name,
      row.email,
      row.evaluators,
      row.finalScore,
      row.selfScore,
      row.situation,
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

/** numeric column → sheet cell; "—" when the score doesn't exist. */
function scoreCell(value: string | null): number | "—" {
  return value === null ? "—" : Number(value);
}

function toSheetRow(
  row: {
    name: string;
    email: string;
    nonSelfRespondentCount: number;
    quorumMet: boolean;
    finalScore: string | null;
    finalScoreSelf: string | null;
  },
  ratedByReader: boolean,
): SheetRow {
  // RLS (M0037) already withholds these rows; the app applies the same rule
  // so the sheet stays safe even if the policy is ever loosened.
  if (
    finalScoreExposesCoRater({
      ratedByReader,
      nonSelfRespondentCount: row.nonSelfRespondentCount,
    })
  ) {
    return hiddenSheetRow(row, HIDDEN_SITUATION);
  }
  // The closing grouping's verdict (M0045), never a count compared here.
  const hasQuorum = row.quorumMet;
  return {
    name: row.name,
    email: row.email,
    evaluators: row.nonSelfRespondentCount,
    finalScore: hasQuorum ? scoreCell(row.finalScore) : "—",
    selfScore: hasQuorum ? scoreCell(row.finalScoreSelf) : "—",
    situation: hasQuorum ? "Disponível" : "Sem quórum (anonimato)",
  };
}

function hiddenSheetRow(
  user: { name: string; email: string },
  situation: string,
): SheetRow {
  return {
    name: user.name,
    email: user.email,
    evaluators: "—",
    finalScore: "—",
    selfScore: "—",
    situation,
  };
}
