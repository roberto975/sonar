import { formatDateBRT } from "@/lib/dates";

import { type ReportStatus } from "./status";

/**
 * Sonar — what a feedback owner is told about WHEN the evaluatee reads
 * (M0041 date + M0047 early release). PURE. One sentence for the
 * "Devolutivas" list and for the header of the owner's page, so the two
 * cannot tell different stories.
 *
 * Without quorum there is no report to read: what reaches the evaluatee on
 * the date (or earlier, if the owner releases) is the notice that there was
 * none, and the sentence says that instead of "reads the report".
 */
export function ownerReleaseNote(input: {
  /** "a pessoa" in a list; the first name on that person's page. */
  who: string;
  /** The owner's view of the report (never gated by the release). */
  status: ReportStatus;
  /** cycles.report_release_at; null = released at close (pre-M0041). */
  releaseAt: Date | null;
  /** When the owner released early (report_releases); null = not yet. */
  earlyReleasedAt: Date | null;
  now: Date;
}): string | null {
  const { who, status, releaseAt, earlyReleasedAt, now } = input;
  if (earlyReleasedAt) {
    return `liberado por você em ${formatDateBRT(earlyReleasedAt)}`;
  }
  if (releaseAt === null) return null;

  const date = formatDateBRT(releaseAt);
  if (status === "collecting") {
    return `${who} lê o próprio relatório em ${date}`;
  }
  const hasReport = status !== "unavailable";
  if (releaseAt.getTime() <= now.getTime()) {
    return hasReport
      ? `${who} lê o próprio relatório desde ${date}`
      : `desde ${date}, ${who} sabe que não houve relatório`;
  }
  return hasReport
    ? `${who} lê o próprio relatório em ${date}, ou antes, se você liberar`
    : `${who} só fica sabendo em ${date} que não houve relatório, ou antes, se você liberar o aviso`;
}
