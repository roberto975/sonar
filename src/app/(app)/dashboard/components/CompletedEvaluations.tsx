import { type CompletedEvaluation } from "../queries";

/**
 * Sonar — completed-evaluations history.
 *
 * Read-only by design (decided with Roberto, 2026-05-29): the
 * evaluator sees who they evaluated but cannot revisit the answers.
 * No link, no "Ver respostas" button — once submitted, answers belong
 * to the shuffle pipeline and the evaluator is out of the loop.
 */
interface CompletedEvaluationsProps {
  items: CompletedEvaluation[];
}

export default function CompletedEvaluations({ items }: CompletedEvaluationsProps) {
  if (items.length === 0) {
    return (
      <p className="text-sm text-text-secondary">
        Nenhuma avaliação concluída ainda.
      </p>
    );
  }
  return (
    <ul className="flex flex-col gap-3">
      {items.map((item) => (
        <li
          key={item.assignmentId}
          className="flex flex-col gap-1 border-b border-border-subtle pb-3 last:border-0 last:pb-0"
        >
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
            {item.cycleName} · concluída em {formatDate(item.completedAt)}
          </div>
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
