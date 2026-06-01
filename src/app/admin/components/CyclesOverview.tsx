import Link from "next/link";

import ReportStatusBadge from "@/app/(app)/dashboard/components/ReportStatusBadge";

import { type CycleOverview } from "../queries";

/**
 * Sonar — global cycles overview (admin home).
 *
 * One card per active/closed cycle in the in-view company. Each card
 * lists every evaluatee in the cycle with their current report status
 * plus a raw "X / Y respondentes" — admins legitimately need this
 * progress signal to chase down respondents and decide when to close
 * a cycle. The members' own dashboard never exposes these numbers.
 *
 * The card title links to `/admin/ciclos/[id]` so the admin can drill
 * into the cycle detail. The per-evaluatee row is currently
 * non-interactive — `/relatorio/[cycleId]?evaluatee=...` is Sprint 3.
 */
interface CyclesOverviewProps {
  cycles: CycleOverview[];
}

export default function CyclesOverview({ cycles }: CyclesOverviewProps) {
  if (cycles.length === 0) {
    return (
      <div className="text-sm text-text-secondary">
        <p>Nenhum ciclo ativo ou encerrado.</p>
        <p className="mt-1 text-text-tertiary">
          Quando você criar e ativar um ciclo, ele aparece aqui com o progresso
          de cada avaliado.
        </p>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      {cycles.map((cycle) => (
        <article
          key={cycle.cycleId}
          className="rounded-[var(--radius-md)] border border-border-subtle bg-surface-shallow p-4"
        >
          <header className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-col">
              <Link
                href={`/admin/ciclos/${cycle.cycleId}`}
                className="text-sm font-semibold text-sonar-500 underline-offset-2 hover:underline"
              >
                {cycle.cycleName}
              </Link>
              <span className="text-xs text-text-tertiary">
                {cycle.cycleStatus === "active"
                  ? `Em andamento · prazo até ${formatDate(cycle.responseWindowEnd)}`
                  : `Encerrado em ${formatDate(cycle.responseWindowEnd)}`}
              </span>
            </div>
            <span className="text-xs text-text-tertiary">
              {cycle.evaluatees.length}{" "}
              {cycle.evaluatees.length === 1 ? "avaliado" : "avaliados"}
            </span>
          </header>
          {cycle.evaluatees.length === 0 ? (
            <p className="mt-3 text-xs text-text-tertiary">
              Sem assignments registrados.
            </p>
          ) : (
            <ul className="mt-3 flex flex-col divide-y divide-border-subtle">
              {cycle.evaluatees.map((e) => (
                <li
                  key={e.evaluateeId}
                  className="flex flex-col gap-2 py-2 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex flex-col">
                    <span className="text-sm text-text-primary">
                      {e.evaluateeName}
                    </span>
                    <span className="text-xs text-text-tertiary">
                      {e.completedCount} de {e.totalCount}{" "}
                      {e.totalCount === 1 ? "respondente" : "respondentes"}{" "}
                      concluiu
                      {e.completedCount === 1 ? "" : "ram"}
                    </span>
                  </div>
                  <ReportStatusBadge status={e.status} />
                </li>
              ))}
            </ul>
          )}
        </article>
      ))}
    </div>
  );
}

function formatDate(d: Date): string {
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}
