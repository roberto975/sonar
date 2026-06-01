"use client";

import { Disclosure } from "@/components/ui/ExpandableSection";

import { type CompletedEvaluation } from "../queries";

/**
 * Sonar — completed-evaluations history, grouped by cycle.
 *
 * Read-only by design (decided with Roberto, 2026-05-29): the evaluator
 * sees who they evaluated but never the answers. Grouped by cycle
 * (newest first) and collapsed per cycle so a 40-person company — where
 * one person may have 15+ evaluations — doesn't render a wall of rows.
 * Expanding a cycle shows the people you evaluated in it.
 */
export default function CompletedEvaluations({
  items,
}: {
  items: CompletedEvaluation[];
}) {
  if (items.length === 0) {
    return (
      <p className="text-sm text-text-secondary">
        Nenhuma avaliação concluída ainda.
      </p>
    );
  }

  const groups = groupByCycle(items);

  return (
    <div className="flex flex-col gap-3">
      {groups.map((group) => (
        <Disclosure
          key={group.cycleId}
          summary={
            <span className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium text-text-primary">
                {group.cycleName}
              </span>
              <span className="text-xs text-text-tertiary">
                {group.items.length}{" "}
                {group.items.length === 1 ? "avaliação" : "avaliações"}
              </span>
            </span>
          }
        >
          <ul className="flex flex-col gap-2">
            {group.items.map((item) => (
              <li
                key={item.assignmentId}
                className="flex flex-wrap items-center gap-x-2 text-sm"
              >
                <span className="text-text-primary">
                  {item.isSelf ? "Sua autoavaliação" : item.evaluateeName}
                </span>
                <span className="text-xs text-text-tertiary">
                  concluída em {formatDate(item.completedAt)}
                </span>
              </li>
            ))}
          </ul>
        </Disclosure>
      ))}
    </div>
  );
}

interface CycleGroup {
  cycleId: string;
  cycleName: string;
  cycleCreatedAt: Date;
  items: CompletedEvaluation[];
}

/** Group completed evaluations by cycle, newest cycle (by creation
 *  date) first. Items within a group keep the query's completedAt-desc
 *  order. */
function groupByCycle(items: CompletedEvaluation[]): CycleGroup[] {
  const map = new Map<string, CycleGroup>();
  for (const item of items) {
    const group = map.get(item.cycleId) ?? {
      cycleId: item.cycleId,
      cycleName: item.cycleName,
      cycleCreatedAt: item.cycleCreatedAt,
      items: [],
    };
    group.items.push(item);
    map.set(item.cycleId, group);
  }
  return [...map.values()].sort(
    (a, b) => b.cycleCreatedAt.getTime() - a.cycleCreatedAt.getTime(),
  );
}

function formatDate(d: Date): string {
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}
