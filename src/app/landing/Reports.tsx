import { Radar } from "@/app/(app)/relatorio/[cycleId]/Radar";
import type { RadarAxis } from "@/lib/reports/aggregate";

import { LikertDemo } from "./LikertDemo";
import { Reveal } from "./Reveal";
import { SectionShell } from "./SectionShell";

/**
 * "Relatórios" — shows the REAL report components with illustrative
 * data: the section radar (with the self-assessment dashed overlay),
 * the Likert response control, and the automatic headline cards
 * (final score / self / perception label). No screenshots, no
 * mock-ups: what renders here is the same code the report renders,
 * which is the most honest demo an open-source product can give.
 */
const DEMO_AXES: RadarAxis[] = [
  { sectionId: "demo-1", name: "Comunicação", overall: 4.2, self: 3.5 },
  { sectionId: "demo-2", name: "Colaboração", overall: 4.5, self: 4.0 },
  { sectionId: "demo-3", name: "Liderança", overall: 3.8, self: 4.4 },
  { sectionId: "demo-4", name: "Entrega", overall: 4.0, self: 4.0 },
  { sectionId: "demo-5", name: "Desenvolvimento", overall: 3.4, self: 3.0 },
];

export function Reports() {
  return (
    <SectionShell
      id="relatorios"
      title="Relatórios"
      lead="O avaliado recebe um relatório que compara como o time o enxerga com como ele se enxerga — sempre agregado, nunca rastreável a um respondente."
    >
      {/* 2×2 grid: the radar owns the left COLUMN (both rows); the two
          right cards take one row each and stretch (grid default), so
          the top card's top edge and the bottom card's bottom edge
          align with the radar card (Roberto, 2026-06-12). The 1fr rows
          split any extra height the tall radar forces. */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 lg:grid-rows-[1fr_1fr]">
        <Reveal className="lg:row-span-2">
          <article className="glass-card flex h-full flex-col gap-4 p-7">
            <header className="flex flex-col gap-1">
              <h3 className="h4 text-text-primary">Radar por seção</h3>
              <p className="text-sm text-text-secondary">
                Linha cheia: a média dos avaliadores. Linha tracejada: a
                autoavaliação. Passe o mouse sobre cada eixo.
              </p>
            </header>
            <div className="flex flex-1 items-center">
              <Radar axes={DEMO_AXES} />
            </div>
            <p className="text-xs text-text-tertiary">Dados ilustrativos.</p>
          </article>
        </Reveal>

        <Reveal delay={120} className="h-full">
          <article className="glass-card flex h-full flex-col gap-4 p-7">
            <header className="flex flex-col gap-1">
              <h3 className="h4 text-text-primary">Escalas sob medida</h3>
              <p className="text-sm text-text-secondary">
                Cada ciclo escolhe a escala de resposta. Experimente:
              </p>
            </header>
            <LikertDemo />
          </article>
        </Reveal>

        <Reveal delay={240} className="h-full">
          <article className="glass-card flex h-full flex-col gap-4 p-7">
            <header className="flex flex-col gap-1">
              <h3 className="h4 text-text-primary">Leituras automáticas</h3>
              <p className="text-sm text-text-secondary">
                Nota final, contraste com a autoavaliação e o rótulo de
                autopercepção saem prontos, sem planilha.
              </p>
            </header>
            <div className="flex flex-wrap gap-3">
              <DemoStat label="Nota final" value="78" hint="de 0 a 100" />
              <DemoStat label="Autoavaliação" value="76" hint="de 0 a 100" />
            </div>
            <span
              className="self-start rounded-full px-3 py-1 text-xs font-medium"
              style={{
                background:
                  "color-mix(in oklab, var(--color-success) 14%, transparent)",
                color: "var(--color-success)",
              }}
            >
              Autopercepção alinhada
            </span>
          </article>
        </Reveal>
      </div>
    </SectionShell>
  );
}

function DemoStat({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint: string;
}) {
  return (
    <div className="flex flex-col gap-0.5 rounded-[var(--radius-md)] border border-border-subtle bg-surface-card px-4 py-3">
      <span className="text-xs text-text-tertiary">{label}</span>
      <span className="text-2xl font-semibold text-text-primary">{value}</span>
      <span className="text-xs text-text-tertiary">{hint}</span>
    </div>
  );
}
