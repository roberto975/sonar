import Link from "next/link";
import { redirect } from "next/navigation";

import { getCompanyContext } from "@/lib/auth/context";
import {
  classifyPerceptionGap,
  type PerceptionGapVerdict,
} from "@/lib/reports/perception-gap";
import {
  getEvaluateeReport,
  type ReportFinalScore,
  type ReportView,
} from "@/lib/reports/query";

import { Radar } from "./Radar";
import { SectionBars } from "./SectionBars";
import { SectionGauges } from "./SectionGauges";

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
 * Layout when available: an overview chart (radar for 3–8 sections, bars for
 * ≥9, none for <3) + a per-section detail (SectionGauges) that expands to
 * per-question. Shuffled comments and PDF export are later slices on this same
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

  const { data, cycle, finalScore } = view;
  // The radar gets unreadable past ~8 axes (cramped labels), so many sections
  // fall back to horizontal bars, which also carry their own numbers/names.
  const sectionCount = data.radar.length;
  const useBars = sectionCount >= 9;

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

      {/* Overview chart: radar (3–8 sections) or bars (≥9). Under 3 sections a
          radar/bars is degenerate, so the per-section detail below stands alone. */}
      {useBars ? (
        <section className="flex flex-col gap-3">
          <h2 className="text-sm font-semibold text-text-primary">
            Médias por seção
          </h2>
          <SectionBars axes={data.radar} />
        </section>
      ) : (
        sectionCount >= 3 && (
          <section className="flex flex-col gap-3">
            <h2 className="text-sm font-semibold text-text-primary">
              Médias por seção
            </h2>
            <Radar axes={data.radar} />
          </section>
        )
      )}

      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-semibold text-text-primary">
          Detalhamento por seção
        </h2>
        <SectionGauges sections={data.sections} questions={data.questions} />
      </section>

      {cycle.scaleLabels && cycle.scaleLabels.length === 5 && (
        <p className="text-xs text-text-tertiary">
          Escala: 1 = {cycle.scaleLabels[0]} … 5 = {cycle.scaleLabels[4]}.
        </p>
      )}
    </div>
  );
}

/**
 * Headline: the evaluators' final score (emphasized) beside the self score,
 * with a soft perception-gap label underneath (±10 pts on 0–100 — see
 * src/lib/reports/perception-gap.ts). self is NEVER folded into the final
 * score (decision 2026-06-09). Cycles without a self-assessment (or where the
 * evaluatee never submitted theirs) render a single full-width card and no
 * comparison label (decision 2026-06-10).
 */
function HeadlineCards({ score }: { score: ReportFinalScore }) {
  const gap = classifyPerceptionGap(score);
  // No evaluators score → nothing to headline (page falls through to charts).
  if (!gap || score.evaluators === null) return null;

  const hasSelf = gap.verdict !== "no-self" && score.self !== null;

  return (
    <section className="flex flex-col gap-3">
      <div
        className={
          hasSelf ? "grid gap-3 sm:grid-cols-[3fr_2fr]" : "grid grid-cols-1"
        }
      >
        <ScoreCard label="Nota final" value={score.evaluators} emphasis />
        {hasSelf && <ScoreCard label="Autoavaliação" value={score.self!} />}
      </div>
      {hasSelf && <PerceptionGapLabel verdict={gap.verdict} />}
    </section>
  );
}

/** One headline number. `emphasis` marks the evaluators' final score — bigger
 *  type, sonar tint; the self card stays on the neutral card surface. */
function ScoreCard({
  label,
  value,
  emphasis = false,
}: {
  label: string;
  value: number;
  emphasis?: boolean;
}) {
  return (
    <div
      className="flex flex-col gap-2 rounded-[var(--radius-md)] border px-5 py-4"
      style={
        emphasis
          ? {
              background:
                "color-mix(in oklab, var(--sonar-500) 8%, transparent)",
              borderColor:
                "color-mix(in oklab, var(--sonar-500) 30%, transparent)",
            }
          : {
              background: "var(--surface-card)",
              borderColor: "var(--border-default)",
            }
      }
    >
      <span className="text-xs font-medium uppercase tracking-wide text-text-secondary">
        {label}
      </span>
      <div className="flex items-baseline gap-x-2">
        <span
          className={`font-extrabold text-text-primary ${
            emphasis ? "text-5xl" : "text-3xl"
          }`}
          style={{ letterSpacing: "-0.02em" }}
        >
          {formatScore1(value)}
        </span>
        <span className="text-base text-text-secondary">/ 100</span>
      </div>
    </div>
  );
}

/**
 * Soft, development-oriented reading of the self × evaluators gap. None of
 * the three outcomes is framed as "bad" — over- and under-rating each have
 * documented upsides (copy approved 2026-06-10; research session 2026-06-09).
 */
const PERCEPTION_GAP_COPY: Record<
  Exclude<PerceptionGapVerdict, "no-self">,
  string
> = {
  "over-rater":
    "Sua autoavaliação ficou acima da percepção dos seus avaliadores. Isso é " +
    "comum e costuma refletir autoconfiança e padrões altos sobre o próprio " +
    "papel. O convite é a curiosidade: os pontos onde o grupo enxerga " +
    "diferente de você são os melhores lugares para perguntar “o que eu não " +
    "estou vendo?”.",
  "under-rater":
    "Seus avaliadores te enxergam melhor do que você se enxerga. Isso costuma " +
    "vir junto de autocrítica e padrões pessoais exigentes — qualidades " +
    "valiosas. O convite é reconhecer as forças que o grupo já reconhece em " +
    "você.",
  aligned:
    "Sua autopercepção está próxima da percepção dos seus avaliadores — um " +
    "sinal de autoconsciência. Use o detalhamento por seção para encontrar os " +
    "pontos específicos onde ainda há diferença.",
};

function PerceptionGapLabel({ verdict }: { verdict: PerceptionGapVerdict }) {
  if (verdict === "no-self") return null;
  return (
    <p
      className="rounded-[var(--radius-md)] border px-4 py-3 text-sm text-text-secondary"
      style={{
        background: "var(--surface-card)",
        borderColor: "var(--border-subtle)",
      }}
    >
      {PERCEPTION_GAP_COPY[verdict]}
    </p>
  );
}

/** Final score, one decimal, pt-BR comma. */
function formatScore1(value: number): string {
  return value.toFixed(1).replace(".", ",");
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

function formatDate(date: Date): string {
  return new Date(date).toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}
