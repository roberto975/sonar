import Link from "next/link";

import { type PendingEvaluation } from "../queries";

/**
 * Sonar — pending-evaluations list.
 *
 * The CTA links to `/avaliar/[assignmentId]` — a route that does not
 * exist yet (Sprint 3 builds it). Until then a click yields a 404.
 * Deliberate: the dashboard is being shipped before the response
 * wizard so the post-activation email flow has a real landing page,
 * and the link's href stays correct (no rewiring later).
 *
 * Self-rows are flagged with a "Sua autoavaliação" pill so the user
 * understands why they're being asked to evaluate themselves. The
 * `populate_cycle_self_assignments` trigger creates these on cycle
 * activation when `has_self_assessment=true`.
 */
interface PendingEvaluationsProps {
  items: PendingEvaluation[];
}

export default function PendingEvaluations({ items }: PendingEvaluationsProps) {
  if (items.length === 0) {
    return (
      <div className="text-sm text-text-secondary">
        <p>Você não tem avaliações pendentes.</p>
        <p className="mt-1 text-text-tertiary">
          Quando você for incluído em um ciclo ativo, ele aparece aqui.
        </p>
      </div>
    );
  }
  return (
    <ul className="flex flex-col gap-3">
      {items.map((item) => (
        <li
          key={item.assignmentId}
          className="flex flex-col gap-2 border-b border-border-subtle pb-3 last:border-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex flex-col">
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium text-text-primary">
                {item.isSelf ? "Sua autoavaliação" : item.evaluateeName}
              </span>
              {item.isSelf && (
                <span className="rounded-[var(--radius-sm)] bg-surface-shallow px-2 py-0.5 text-xs text-text-tertiary">
                  self
                </span>
              )}
            </div>
            <div className="text-xs text-text-tertiary">
              {item.cycleName} · até {formatDate(item.responseWindowEnd)}
            </div>
          </div>
          <Link
            href={`/avaliar/${item.assignmentId}`}
            className="self-start rounded-[var(--radius-md)] bg-sonar-500 px-3 py-1.5 text-sm font-medium text-white hover:opacity-90 sm:self-auto"
          >
            Responder
          </Link>
        </li>
      ))}
    </ul>
  );
}

function formatDate(d: Date): string {
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}
