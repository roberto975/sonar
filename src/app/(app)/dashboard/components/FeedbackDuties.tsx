import Link from "next/link";

import { ownerReleaseNote } from "@/lib/reports/release-copy";

import type { FeedbackDuty } from "../queries";
import ReportStatusBadge from "./ReportStatusBadge";

/**
 * Sonar — "Devolutivas" (M0042, board item 1b): the people this user gives
 * the feedback conversation to. Shown on the member dashboard and the admin
 * home. The report opens from the close on, before the evaluatee's own
 * release date (the gap is for preparing the conversation), at
 * /devolutivas/[cycleId]/[evaluateeId].
 *
 * That page is also where the owner releases the person before the date
 * (M0047), so every closed cycle links to it, with or without a report:
 * without quorum what the owner releases is the notice that there is none.
 */
export default function FeedbackDuties({ items }: { items: FeedbackDuty[] }) {
  const now = new Date();
  return (
    <ul className="flex flex-col gap-3">
      {items.map((item) => (
        <DutyRow
          key={`${item.cycleId}:${item.evaluateeId}`}
          item={item}
          now={now}
        />
      ))}
    </ul>
  );
}

function DutyRow({ item, now }: { item: FeedbackDuty; now: Date }) {
  const releaseNote = ownerReleaseNote({
    who: "a pessoa",
    status: item.status,
    releaseAt: item.releaseAt,
    earlyReleasedAt: item.earlyReleasedAt,
    now,
  });
  // "collecting" has no page worth opening yet: the cycle is still open.
  const closed = item.status === "available" || item.status === "unavailable";

  return (
    <li className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-md)] border border-border-subtle bg-surface-shallow px-4 py-3">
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
          {releaseNote && ` · ${releaseNote}`}
        </span>
      </div>
      <div className="flex items-center gap-3">
        <ReportStatusBadge status={item.status} />
        {closed && (
          <Link
            href={`/devolutivas/${item.cycleId}/${item.evaluateeId}`}
            className="text-sm font-medium text-sonar-500 underline-offset-2 hover:underline"
          >
            {item.status === "available" ? "Abrir relatório" : "Abrir devolutiva"}
          </Link>
        )}
      </div>
    </li>
  );
}
