"use client";

import { useState } from "react";

import { type MyReport } from "../queries";
import ReportStatusBadge from "./ReportStatusBadge";

/**
 * Sonar — "Meus relatórios" cards.
 *
 * One card per cycle the user is included in as evaluatee. Status is a
 * pre-derived enum (see getReportStatus) — this component never sees raw
 * response counts. Shows the first card by default and reveals the rest
 * behind "Mostrar mais" (the list grows as the user is evaluated in more
 * cycles). "Abrir relatório" links to /relatorio/[cycleId] only when the
 * status is available (cycle closed with quorum).
 */
export default function MyReports({ items }: { items: MyReport[] }) {
  const [showAll, setShowAll] = useState(false);

  if (items.length === 0) {
    return (
      <p className="text-sm text-text-secondary">
        Você ainda não foi incluído como avaliado em nenhum ciclo.
      </p>
    );
  }

  const visible = showAll ? items : items.slice(0, 1);

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {visible.map((item) => {
          const canOpen = item.status === "available";
          return (
            <div
              key={item.cycleId}
              className="flex flex-col gap-3 rounded-[var(--radius-md)] border border-border-subtle bg-surface-shallow p-4"
            >
              <div className="flex flex-col gap-2">
                <span className="text-sm font-semibold text-text-primary">
                  {item.cycleName}
                </span>
                <ReportStatusBadge
                  status={item.status}
                  releaseAt={item.releaseAt}
                />
              </div>
              {canOpen && (
                <a
                  href={`/relatorio/${item.cycleId}`}
                  className="self-start text-sm font-medium text-sonar-500 underline-offset-2 hover:underline"
                >
                  Abrir relatório
                </a>
              )}
            </div>
          );
        })}
      </div>
      {!showAll && items.length > 1 && (
        <button
          type="button"
          onClick={() => setShowAll(true)}
          className="self-start text-sm font-medium text-sonar-500 underline-offset-2 hover:underline"
        >
          Mostrar mais ({items.length - 1})
        </button>
      )}
    </div>
  );
}
