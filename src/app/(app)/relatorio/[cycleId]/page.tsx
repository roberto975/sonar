import Link from "next/link";
import { redirect } from "next/navigation";

import { getCompanyContext } from "@/lib/auth/context";
import { formatDateBRT } from "@/lib/dates";
import { canExportPdf } from "@/lib/reports/status";
import { getEvaluateeReport, type ReportView } from "@/lib/reports/query";

import { ReportExplorer } from "./ReportExplorer";
import { HeadlineCards, Notice } from "./ReportHeadline";

/**
 * Sonar — "Meu relatório" (`/relatorio/[cycleId]`). PRIVACY-CRITICAL
 * (docs/ANONYMITY.md §3.5).
 *
 * The evaluatee's OWN 360 report. Access is hard-scoped to the logged-in
 * user: `evaluateeId = ctx.userId`, never a value from the URL — so the page
 * cannot be pointed at someone else's report (and admins, whose RLS would let
 * them read company responses, see only their own report here; admin V1 gets
 * completion status, never report content — PRODUCT §2).
 *
 * Released only when the cycle is CLOSED with quorum (getReportStatus):
 *   - collecting  → cycle still open, no report yet.
 *   - unavailable → closed without ≥2 non-self respondents. NEVER-CUT: we show
 *                   an honest message, not a thinned-out report.
 *   - available   → render. A low-reliability caveat rides along when there
 *                   were fewer than 4 non-self respondents (docs/LIMITS.md §2).
 *
 * Layout when available: headline cards (ReportHeadline, shared with the
 * print route) + the interactive explorer (composition banner, bucket filter,
 * radar/bars, section detail). "Baixar PDF" opens the print-optimized
 * `./print` route (same data, light theme, everything expanded).
 */
export default async function ReportPage(props: {
  params: Promise<{ cycleId: string }>;
}) {
  const { cycleId } = await props.params;
  const ctx = await getCompanyContext();

  const view = await getEvaluateeReport(ctx, cycleId, ctx.userId);
  // Cycle doesn't exist or isn't visible to this user — nothing to show.
  if (!view) redirect("/dashboard");

  const showPdfButton =
    canExportPdf(view.status) && view.data !== null && view.data.hasAnyNonSelf;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-6 py-10">
      <div className="flex items-center justify-between gap-3">
        <Link
          href="/dashboard"
          className="text-sm text-text-secondary hover:text-text-primary"
        >
          ← Voltar para o início
        </Link>
        {showPdfButton && (
          // Plain <a>: the target is a route handler that streams a
          // generated PDF attachment, not a page — Link prefetch would
          // trigger pointless generations.
          <a
            href={`/relatorio/${view.cycle.id}/pdf`}
            className="rounded-[var(--radius-md)] border px-3 py-1.5 text-sm font-medium text-text-primary transition-opacity hover:opacity-80"
            style={{
              background:
                "color-mix(in oklab, var(--sonar-500) 8%, transparent)",
              borderColor:
                "color-mix(in oklab, var(--sonar-500) 30%, transparent)",
            }}
          >
            Baixar PDF
          </a>
        )}
      </div>

      <header className="flex flex-col gap-1">
        <span className="text-xs font-medium uppercase tracking-wide text-text-tertiary">
          Meu relatório 360
        </span>
        <h1 className="text-2xl font-semibold text-text-primary">
          {view.cycle.name}
        </h1>
        <p className="text-sm text-text-secondary">
          Período avaliado: {formatDate(view.cycle.evaluationPeriodStart)}–
          {formatDate(view.cycle.evaluationPeriodEnd)}
          {/* The title the cycle froze at activation (M0040). */}
          {view.evaluateeJobTitle && ` · Cargo: ${view.evaluateeJobTitle}`}
        </p>
      </header>

      <ReportBody view={view} />
    </div>
  );
}

function ReportBody({ view }: { view: ReportView }) {
  if (view.status === "collecting") {
    return (
      <Notice tone="info" title="Relatório ainda não disponível">
        Este ciclo ainda está em andamento. Seu relatório fica disponível
        assim que o ciclo for encerrado.
      </Notice>
    );
  }

  if (view.status === "scheduled" && view.cycle.reportReleaseAt) {
    // M0041: closed, but the release date has not come for the evaluatee.
    return (
      <Notice
        tone="info"
        title={`Seu relatório fica disponível em ${formatDate(view.cycle.reportReleaseAt)}`}
      >
        O ciclo foi encerrado. Até essa data, a empresa prepara a devolutiva
        com base no relatório. Você recebe um e-mail quando ele for liberado.
      </Notice>
    );
  }

  if (view.status === "unavailable") {
    return (
      <Notice tone="warning" title="Relatório não disponível para este ciclo">
        O ciclo foi encerrado sem o número mínimo de respondentes necessário
        para preservar o anonimato. Por design, nenhum relatório é gerado nesse
        caso — preferimos não entregar resultados a arriscar identificar quem
        respondeu.
      </Notice>
    );
  }

  // available — but guard the brief window where a cycle is closed and the
  // closing shuffle hasn't run yet (no responses materialized).
  if (!view.data || !view.data.hasAnyNonSelf) {
    return (
      <Notice tone="info" title="Relatório sendo gerado">
        O ciclo foi encerrado e o relatório está sendo processado. Volte em
        instantes.
      </Notice>
    );
  }

  const { data, cycle, finalScore, buckets } = view;

  return (
    <div className="flex flex-col gap-6">
      {finalScore && <HeadlineCards score={finalScore} />}

      {data.lowReliability && (
        <Notice tone="warning" title="Resultado baseado em poucos respondentes">
          Este relatório reúne menos de 4 avaliadores (além de você). Leia os
          números como <strong className="text-text-primary">indicativos</strong>,
          não como uma medida precisa — com poucos respondentes, uma única
          opinião pesa muito na média.
        </Notice>
      )}

      {/* Composition banner + bucket filter + charts (radar/bars + section
          detail). Client island: the filter only re-slices post-grouping data
          and never touches the headline above. */}
      <ReportExplorer data={data} buckets={buckets} />

      {cycle.scaleLabels && cycle.scaleLabels.length === 5 && (
        <p className="text-xs text-text-tertiary">
          Escala: 1 = {cycle.scaleLabels[0]} … 5 = {cycle.scaleLabels[4]}.
        </p>
      )}
    </div>
  );
}

function formatDate(date: Date): string {
  return formatDateBRT(new Date(date));
}
