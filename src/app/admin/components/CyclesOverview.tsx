"use client";

import Link from "next/link";

import ReportStatusBadge from "@/app/(app)/dashboard/components/ReportStatusBadge";
import { Disclosure } from "@/components/ui/ExpandableSection";
import { formatDateBRT } from "@/lib/dates";

import { type CycleOverview } from "../queries";

/**
 * Sonar — global cycles overview (admin home), drill-down.
 *
 * Cycle → avaliados → avaliadores. Each cycle is collapsed; expanding it
 * lists its evaluatees, and expanding an evaluatee lists its evaluator
 * roster (names only, self labeled). The "x de y avaliadores concluíram"
 * aggregate is the only progress signal — no per-evaluator status — so
 * admins can chase laggards without learning who answered what (see
 * queries.ts + docs/ANONYMITY.md §3.1). Members never see these numbers.
 */
export default function CyclesOverview({
  cycles,
}: {
  cycles: CycleOverview[];
}) {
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
    <div className="flex flex-col gap-3">
      {cycles.map((cycle) => (
        <Disclosure
          key={cycle.cycleId}
          summary={
            <span className="flex flex-col">
              <span className="text-sm font-semibold text-text-primary">
                {cycle.cycleName}
              </span>
              <span className="text-xs text-text-tertiary">
                {cycleStatusLine(cycle)}
                {" · "}
                {cycle.evaluatees.length}{" "}
                {cycle.evaluatees.length === 1 ? "avaliado" : "avaliados"}
              </span>
            </span>
          }
        >
          <Link
            href={`/admin/ciclos/${cycle.cycleId}`}
            className="text-sm font-medium text-sonar-500 underline-offset-2 hover:underline"
          >
            Ver detalhes do ciclo
          </Link>
          {cycle.evaluatees.length === 0 ? (
            <p className="mt-3 text-xs text-text-tertiary">
              Sem assignments registrados.
            </p>
          ) : (
            <div className="mt-3 flex flex-col gap-2">
              {cycle.evaluatees.map((e) => (
                <Disclosure
                  key={e.evaluateeId}
                  summary={
                    <span className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                      <span className="text-sm text-text-primary">
                        {e.evaluateeName}
                      </span>
                      <span className="flex items-center gap-2">
                        <span className="text-xs text-text-tertiary">
                          {e.completedCount} de {e.totalCount}{" "}
                          {e.totalCount === 1 ? "avaliador" : "avaliadores"}{" "}
                          concluiu{e.completedCount === 1 ? "" : "ram"}
                        </span>
                        {e.withheldFromReader ? (
                          // M0037: the reader rated this person, so the
                          // result is not shown to them.
                          <span className="text-xs text-text-tertiary">
                            Você avaliou
                          </span>
                        ) : (
                          <ReportStatusBadge
                            status={e.status}
                            releaseAt={e.releaseAt}
                          />
                        )}
                      </span>
                    </span>
                  }
                >
                  {e.evaluators.length === 0 ? (
                    <p className="text-xs text-text-tertiary">
                      Sem avaliadores.
                    </p>
                  ) : (
                    <ul className="flex flex-col gap-1">
                      {e.evaluators.map((ev) => (
                        <li
                          key={ev.id}
                          className="text-sm text-text-secondary"
                        >
                          {ev.name}
                          {ev.isSelf && (
                            <span className="ml-1 text-xs text-text-tertiary">
                              (autoavaliação)
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </Disclosure>
              ))}
            </div>
          )}
        </Disclosure>
      ))}
    </div>
  );
}

const formatDate = formatDateBRT;

function cycleStatusLine(cycle: CycleOverview): string {
  const deadline = formatDate(cycle.responseWindowEnd);
  if (cycle.awaitingClose) {
    return `Prazo encerrado em ${deadline} · aguardando encerramento`;
  }
  return cycle.cycleStatus === "active"
    ? `Em andamento · prazo até ${deadline}`
    : `Encerrado em ${deadline}`;
}
