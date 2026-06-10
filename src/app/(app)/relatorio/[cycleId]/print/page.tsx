import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { getCompanyContext } from "@/lib/auth/context";
import { getEvaluateeReport } from "@/lib/reports/query";

import { Radar } from "../Radar";
import { HeadlineCards } from "../ReportHeadline";
import { CompositionBanner, MarkerLegend } from "../ReportParts";
import { SectionBars } from "../SectionBars";
import { SectionGauges } from "../SectionGauges";
import { PrintChrome } from "./PrintChrome";

/**
 * Sonar — printable report (`/relatorio/[cycleId]/print`). PRIVACY-CRITICAL,
 * same contract as the screen report: access hard-scoped to the logged-in
 * evaluatee (`evaluateeId = ctx.userId`, never from the URL), released only
 * when the cycle is closed with quorum. The PDF shows the SAME data the
 * screen shows — bucket labels + counts, NEVER evaluator names (decision
 * 2026-06-10, model "a": names would leak who responded and narrow
 * stylometric attribution of comments; docs/ANONYMITY.md §3.5).
 *
 * Differences from the screen route, all print-driven:
 *   - light theme forced (PrintChrome) — the PDF is white paper;
 *   - no bucket filter — paper is static; the "Todos os avaliadores" view;
 *   - every section pre-expanded (SectionGauges forceOpen) with per-question
 *     detail and comments;
 *   - brand header (Sonar mark + wordmark) and a generation footer.
 *
 * "Baixar PDF" = this route + the browser's print-to-PDF (decision G0,
 * 2026-06-10): zero new dependencies, full visual fidelity (the charts are
 * the same SVG), no serverless size/time limits. A direct-download variant
 * (headless Chromium rendering THIS route) can be added later without
 * rework.
 */
export default async function PrintReportPage(props: {
  params: Promise<{ cycleId: string }>;
}) {
  const { cycleId } = await props.params;
  const ctx = await getCompanyContext();
  const session = await auth();

  const view = await getEvaluateeReport(ctx, cycleId, ctx.userId);
  // Anything short of a fully available report falls back to the screen
  // route, which renders the right status message.
  if (!view || view.status !== "available" || !view.data?.hasAnyNonSelf) {
    redirect(`/relatorio/${cycleId}`);
  }

  const { data, cycle, finalScore, buckets } = view;
  const evaluateeName =
    session?.user?.name?.trim() || session?.user?.email || "";
  const hasSelf = data.sections.some((s) => s.self !== null);
  const sectionCount = data.radar.length;
  const useBars = sectionCount >= 9;
  const generatedAt = formatLongDate(new Date());

  return (
    <div className="min-h-full">
      <PrintChrome backHref={`/relatorio/${cycleId}`} />

      <main className="mx-auto flex w-full max-w-[760px] flex-col gap-6 px-8 py-10">
        {/* Brand header — the showcase nav mark, static (no link, no
            animation needed on paper). */}
        <header className="print-avoid-break flex items-center justify-between gap-4 border-b border-border-subtle pb-4">
          <div className="flex items-center gap-3 text-text-primary">
            <SonarMark />
            <span className="text-xl font-semibold tracking-tight">Sonar</span>
          </div>
          <span className="text-xs font-medium uppercase tracking-wide text-text-tertiary">
            Relatório de avaliação 360
          </span>
        </header>

        {/* Identification block: evaluatee + cycle. */}
        <section className="print-avoid-break flex flex-col gap-1">
          <h1 className="text-2xl font-semibold text-text-primary">
            {evaluateeName}
          </h1>
          <p className="text-sm text-text-secondary">
            Ciclo <strong className="text-text-primary">{cycle.name}</strong>
            {" · "}Período avaliado: {formatDate(cycle.evaluationPeriodStart)}–
            {formatDate(cycle.evaluationPeriodEnd)}
          </p>
          {buckets.length > 0 && (
            <div className="mt-2">
              <CompositionBanner buckets={buckets} hasSelf={hasSelf} />
            </div>
          )}
        </section>

        {finalScore && (
          <div className="print-avoid-break">
            <HeadlineCards score={finalScore} />
          </div>
        )}

        {data.lowReliability && (
          <p
            className="print-avoid-break rounded-[var(--radius-md)] border px-4 py-3 text-sm text-text-secondary"
            style={{
              background:
                "color-mix(in oklab, var(--color-warning) 10%, transparent)",
              borderColor:
                "color-mix(in oklab, var(--color-warning) 28%, transparent)",
            }}
          >
            <strong className="text-text-primary">
              Resultado baseado em poucos respondentes.
            </strong>{" "}
            Este relatório reúne menos de 4 avaliadores (além de você) — leia
            os números como indicativos, não como uma medida precisa.
          </p>
        )}

        {sectionCount >= 3 && (
          <section className="print-avoid-break flex flex-col gap-3">
            <h2 className="text-sm font-semibold text-text-primary">
              Médias por seção
            </h2>
            {useBars ? (
              <SectionBars axes={data.radar} />
            ) : (
              <Radar axes={data.radar} />
            )}
          </section>
        )}

        <section className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-1">
            <h2 className="text-sm font-semibold text-text-primary">
              Detalhamento por seção
            </h2>
            <MarkerLegend evaluatorsLabel="Avaliadores" hasSelf={hasSelf} />
          </div>
          <SectionGauges
            sections={data.sections}
            questions={data.questions}
            forceOpen
          />
        </section>

        {cycle.scaleLabels && cycle.scaleLabels.length === 5 && (
          <p className="text-xs text-text-tertiary">
            Escala: 1 = {cycle.scaleLabels[0]} … 5 = {cycle.scaleLabels[4]}.
          </p>
        )}

        <footer className="mt-2 flex items-center justify-between gap-4 border-t border-border-subtle pt-4 text-xs text-text-tertiary">
          <span>
            Gerado pelo Sonar — avaliação 360 com anonimato auditável.
          </span>
          <span>{generatedAt}</span>
        </footer>
      </main>
    </div>
  );
}

/** The showcase nav mark (TopbarBrand geometry), static for paper. */
function SonarMark() {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className="h-7 w-7"
      style={{ color: "var(--sonar-500)" }}
    >
      <circle cx="16" cy="16" r="13" stroke="currentColor" strokeWidth="1" opacity="0.25" />
      <circle cx="16" cy="16" r="9" stroke="currentColor" strokeWidth="1.25" opacity="0.5" />
      <circle cx="16" cy="16" r="5" stroke="currentColor" strokeWidth="1.5" opacity="0.85" />
      <circle cx="16" cy="16" r="2.2" fill="currentColor" />
    </svg>
  );
}

function formatDate(date: Date): string {
  return new Date(date).toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function formatLongDate(date: Date): string {
  return date.toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  });
}
