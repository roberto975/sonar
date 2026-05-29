import { type MyReport } from "../queries";
import ReportStatusBadge from "./ReportStatusBadge";

/**
 * Sonar — "Meus relatórios" cards.
 *
 * One card per cycle the user is included in as evaluatee. Status is
 * a pre-derived enum (see `getReportStatus`) — this component does
 * NOT see raw response counts. The only number it could leak is the
 * card-list length, which is just "how many cycles have I been part
 * of," not response-side info.
 *
 * "Abrir relatório" links to `/relatorio/[cycleId]` (Sprint 3) and
 * only renders when the status is `partial` or `available`. For
 * `collecting`/`unavailable` no link appears — the badge is the whole
 * UI.
 */
interface MyReportsProps {
  items: MyReport[];
}

export default function MyReports({ items }: MyReportsProps) {
  if (items.length === 0) {
    return (
      <p className="text-sm text-text-secondary">
        Você ainda não foi incluído como avaliado em nenhum ciclo.
      </p>
    );
  }
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      {items.map((item) => {
        const canOpen = item.status === "partial" || item.status === "available";
        return (
          <div
            key={item.cycleId}
            className="flex flex-col gap-3 rounded-[var(--radius-md)] border border-border-subtle bg-surface-shallow p-4"
          >
            <div className="flex flex-col gap-2">
              <span className="text-sm font-semibold text-text-primary">
                {item.cycleName}
              </span>
              <ReportStatusBadge status={item.status} />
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
  );
}
