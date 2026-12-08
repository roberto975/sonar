import Link from "next/link";

import { formatDateBRT } from "@/lib/dates";

import type { FeedbackDuty } from "../queries";
import ReportStatusBadge from "./ReportStatusBadge";

/**
 * Sonar — "Devolutivas" (M0042, board item 1b): the people this user gives
 * the feedback conversation to. Shown on the member dashboard and the admin
 * home. The report opens from the close on, before the evaluatee's own
 * release date (the gap is for preparing the conversation), at
 * /devolutivas/[cycleId]/[evaluateeId].
 */
export default function FeedbackDuties({ items }: { items: FeedbackDuty[] }) {
  return (
    <ul className="flex flex-col gap-3">
      {items.map((item) => (
        <li
          key={`${item.cycleId}:${item.evaluateeId}`}
          className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-md)] border border-border-subtle bg-surface-shallow px-4 py-3"
        >
          <div className="flex min-w-0 flex-col gap-0.5">
            <span className="text-sm font-semibold text-text-primary">
              {item.evaluateeName}
              {item.jobTitle && (
                <span className="font-normal text-text-secondary">
                  {" "}
                  · {item.jobTitle}
                </span>
              )}
            </span>
            <span className="text-xs text-text-secondary">
              {item.cycleName}
              {item.releaseAt &&
                ` · a pessoa lê o próprio relatório em ${formatDateBRT(item.releaseAt)}`}
            </span>
          </div>
          <div className="flex items-center gap-3">
            <ReportStatusBadge status={item.status} />
            {item.status === "available" && (
              <Link
                href={`/devolutivas/${item.cycleId}/${item.evaluateeId}`}
                className="text-sm font-medium text-sonar-500 underline-offset-2 hover:underline"
              >
                Abrir relatório
              </Link>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}
