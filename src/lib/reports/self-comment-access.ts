/**
 * Sonar — who reads the self-assessment's comments. PRIVACY-RELEVANT
 * (docs/ANONYMITY.md §3.14, M0038).
 *
 * The self-assessment is identified by nature: its only possible author is
 * the evaluatee. Since M0038 its screen says so, and the comments go into
 * the report for every reader (evaluatee, feedback owner, administration).
 *
 * Cycles created before M0038 (`cycles.self_assessment_disclosed = false`)
 * were answered under the anonymity notice. Their self comments reach only
 * the evaluatee: showing them to anyone else would break the notice people
 * wrote under. Self SCORES are not affected: they were always part of the
 * report.
 *
 * Enforced in the application (src/lib/reports/query.ts), not in RLS: a
 * policy filters rows, and hiding a column of the self row while keeping its
 * score is a column rule. Every report reader goes through
 * getEvaluateeReport, so the rule lives on that single path.
 */
export function selfCommentsVisible(input: {
  /** cycles.self_assessment_disclosed (M0038). */
  disclosed: boolean;
  /** The reader is the evaluatee of this report. */
  readerIsEvaluatee: boolean;
}): boolean {
  return input.disclosed || input.readerIsEvaluatee;
}
