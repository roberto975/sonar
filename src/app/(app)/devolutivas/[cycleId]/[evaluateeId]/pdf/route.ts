import { getCompanyContext } from "@/lib/auth/context";
import { audit } from "@/lib/logger";
import { findFeedbackDuty } from "@/lib/reports/feedback-duty";
import { renderReportPdfResponse } from "@/lib/reports/pdf/serve";
import { getEvaluateeReport } from "@/lib/reports/query";

/**
 * Sonar — the feedback owner's PDF of a report
 * (`/devolutivas/[cycleId]/[evaluateeId]/pdf`, M0042; docs/ANONYMITY.md
 * §3.16). Same post-grouping document the evaluatee downloads. Only the
 * evaluatee's feedback owner gets it (404 otherwise), from the close on.
 * Every download leaves an audit line with the owner as requester.
 */
export async function GET(
  _request: Request,
  props: { params: Promise<{ cycleId: string; evaluateeId: string }> },
): Promise<Response> {
  const { cycleId, evaluateeId } = await props.params;
  const ctx = await getCompanyContext();

  const duty = await findFeedbackDuty(ctx, cycleId, evaluateeId);
  if (!duty) return new Response("Não encontrado.", { status: 404 });
  const view = await getEvaluateeReport(ctx, cycleId, evaluateeId);
  if (!view || view.status !== "available" || !view.data?.hasAnyNonSelf) {
    return new Response(
      "Relatório não disponível (ciclo em andamento ou sem o número mínimo de avaliadores para preservar o anonimato).",
      { status: 409, headers: { "Content-Type": "text/plain; charset=utf-8" } },
    );
  }

  // §3.11 external trail: who pulled which report, as feedback owner.
  audit.reportExport({
    kind: "report_pdf",
    cycleId,
    evaluateeId,
    requestedByUserId: ctx.userId,
    requestedByRole: "feedback_owner",
  });

  return renderReportPdfResponse({
    evaluateeName: duty.evaluateeName,
    evaluateeJobTitle: view.evaluateeJobTitle,
    cycle: view.cycle,
    data: view.data,
    finalScore: view.finalScore,
    buckets: view.buckets,
  });
}
