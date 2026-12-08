/**
 * Sonar — wizard suggestions from the org chart (board item 7; direct
 * leaders come from users.direct_leader_id, M0040). PURE.
 *
 * Tela 5 pre-fills each evaluatee's direct reports as "Liderados" the first
 * time it shows that evaluatee, and warns, without blocking, when a direct
 * report is left out or when "Liderados" is not a participating category.
 * The leader is suggested as feedback owner elsewhere (feedback-owner.ts).
 * Everything here is a suggestion: the admin's saved choices always win.
 */

export const SUBORDINATE_SLUG = "subordinate";

export interface OrgChartUser {
  id: string;
  directLeaderId: string | null;
}

/** The people whose direct leader is `personId`, in the given (active)
 *  user list. Never the person themself. */
export function directReports(personId: string, users: OrgChartUser[]): string[] {
  return users
    .filter((u) => u.directLeaderId === personId && u.id !== personId)
    .map((u) => u.id);
}

/**
 * Evaluators to pre-fill for an evaluatee the admin has not saved yet:
 * every direct report, as "Liderados". Leaves out whoever is (or will be
 * suggested as) the feedback owner — the evaluatee's own leader and the
 * saved owner — because the owner never evaluates anonymously (M0042).
 * Empty when "Liderados" is not a participating category.
 */
export function suggestedSubordinateEntries(input: {
  evaluateeId: string;
  users: OrgChartUser[];
  subordinateCategoryId: string | null;
  excludedIds: (string | null | undefined)[];
}): { evaluatorId: string; categoryId: string }[] {
  if (!input.subordinateCategoryId) return [];
  const excluded = new Set(input.excludedIds.filter(Boolean));
  return directReports(input.evaluateeId, input.users)
    .filter((id) => !excluded.has(id))
    .map((evaluatorId) => ({
      evaluatorId,
      categoryId: input.subordinateCategoryId!,
    }));
}

/** Direct reports of the evaluatee who are not among their evaluators (in
 *  any category) and are not their feedback owner. */
export function missingDirectReports(input: {
  evaluateeId: string;
  users: OrgChartUser[];
  evaluatorIds: string[];
  ownerId: string | null | undefined;
}): string[] {
  const present = new Set(input.evaluatorIds);
  return directReports(input.evaluateeId, input.users).filter(
    (id) => !present.has(id) && id !== input.ownerId,
  );
}
