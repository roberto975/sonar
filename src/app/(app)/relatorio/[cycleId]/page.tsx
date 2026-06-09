import Link from "next/link";
import { redirect } from "next/navigation";

import { getCompanyContext } from "@/lib/auth/context";
import { getEvaluateeReport, type ReportView } from "@/lib/reports/query";

import { Radar } from "./Radar";
import { SectionBars } from "./SectionBars";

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
 * This slice renders the gates + header + per-section summary (overall vs
 * self). The radar, per-section/per-question detail, shuffled comments, and
 * PDF export are subsequent Sprint 4 slices that build on this same
 * `getEvaluateeReport` data.
 */
export default async function ReportPage(props: {
  params: Promise<{ cycleId: string }>;
}) {
  const { cycleId } = await props.params;
  const ctx = await getCompanyContext();

  const view = await getEvaluateeReport(ctx, cycleId, ctx.userId);
  // Cycle doesn't exist or isn't visible to this user — nothing to show.
  if (!view) redirect("/dashboard");

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-6 py-10">
      <Link
        href="/dashboard"
        className="text-sm text-text-secondary hover:text-text-primary"
      >
        ← Voltar para o início
      </Link>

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

  const { data, cycle } = view;
  // The radar gets unreadable past ~8 axes (cramped labels), so many sections
  // fall back to horizontal bars, which also carry their own numbers/names.
  const sectionCount = data.radar.length;
  const useBars = sectionCount >= 9;

  return (
    <div className="flex flex-col gap-6">
      {data.lowReliability && (
        <Notice tone="warning" title="Resultado baseado em poucos respondentes">
          Este relatório reúne menos de 4 avaliadores (além de você). Leia os
          números como <strong className="text-text-primary">indicativos</strong>,
          não como uma medida precisa — com poucos respondentes, uma única
          opinião pesa muito na média.
        </Notice>
      )}

      {useBars ? (
        <section className="flex flex-col gap-3">
          <h2 className="text-sm font-semibold text-text-primary">
            Médias por seção
          </h2>
          <SectionBars axes={data.radar} />
        </section>
      ) : (
        <>
          {sectionCount >= 3 && (
            <section className="flex flex-col gap-3">
              <h2 className="text-sm font-semibold text-text-primary">
                Médias por seção
              </h2>
              <Radar axes={data.radar} />
            </section>
          )}

          <section className="flex flex-col gap-3">
            <h2 className="text-sm font-semibold text-text-primary">
              Visão por seção
            </h2>
            <ul className="flex flex-col gap-2">
              {data.sections.map((section) => (
                <li
                  key={section.sectionId}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-md)] border border-border-subtle bg-surface-card px-4 py-3"
                >
                  <span className="text-sm text-text-primary">
                    {section.name}
                  </span>
                  <div className="flex items-center gap-5 text-sm">
                    <Metric
                      label="Avaliadores"
                      value={formatScore(section.overall?.mean)}
                    />
                    <Metric label="Você" value={formatScore(section.self)} />
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}

      {cycle.scaleLabels && cycle.scaleLabels.length === 5 && (
        <p className="text-xs text-text-tertiary">
          Escala: 1 = {cycle.scaleLabels[0]} … 5 = {cycle.scaleLabels[4]}.
        </p>
      )}
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <span className="flex items-baseline gap-1.5">
      <span className="text-xs text-text-secondary">{label}</span>
      <span className="font-semibold text-text-primary">{value}</span>
    </span>
  );
}

function Notice({
  tone,
  title,
  children,
}: {
  tone: "info" | "warning";
  title: string;
  children: React.ReactNode;
}) {
  const token = tone === "warning" ? "var(--color-warning)" : "var(--color-info)";
  return (
    <div
      role={tone === "warning" ? "alert" : undefined}
      className="flex flex-col gap-1 rounded-[var(--radius-md)] border px-4 py-3"
      style={{
        background: `color-mix(in oklab, ${token} 10%, transparent)`,
        borderColor: `color-mix(in oklab, ${token} 28%, transparent)`,
      }}
    >
      <span className="text-sm font-semibold text-text-primary">{title}</span>
      <span className="text-sm text-text-secondary">{children}</span>
    </div>
  );
}

/** One decimal, pt-BR comma. "—" when there's no value. */
function formatScore(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  return value.toFixed(1).replace(".", ",");
}

function formatDate(date: Date): string {
  return new Date(date).toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}
