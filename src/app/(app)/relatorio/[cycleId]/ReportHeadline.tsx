import {
  classifyPerceptionGap,
  type PerceptionGapVerdict,
} from "@/lib/reports/perception-gap";
import { type ReportFinalScore } from "@/lib/reports/query";

/**
 * Sonar — the final result cards (screen report): the evaluators' final
 * score (emphasized) beside the self score, with a soft perception-gap label
 * underneath (±10 pts on 0–100 — see src/lib/reports/perception-gap.ts).
 * Since 07/12/2026 (item 8a) they close the report, smaller, after the
 * highlights and the detail (DevelopmentReport): the report leads with
 * development, not a grade. self is NEVER folded into the final
 * score (decision 2026-06-09). Cycles without a self-assessment (or where
 * the evaluatee never submitted theirs) render a single full-width card and
 * no comparison label (decision 2026-06-10). Server-safe: no hooks, no
 * handlers.
 */
export function HeadlineCards({ score }: { score: ReportFinalScore }) {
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
      className="flex flex-col gap-1 rounded-[var(--radius-md)] border px-4 py-3"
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
            emphasis ? "text-3xl" : "text-2xl"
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

/** Info/warning notice card (availability states, low-reliability caveat). */
export function Notice({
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
