/**
 * Sonar — wizard suggestions from the org chart (board item 7; direct
 * leaders come from users.direct_leader_id, M0040). PURE.
 *
 * The first time Tela 5 shows an evaluatee, it pre-fills their direct
 * reports as "Liderados" and their direct leader as "Líderes" (14/12/2026:
 * the leader used to evaluate through an identified evaluation the
 * activation created by itself; now they evaluate only if listed, so the
 * suggestion keeps them from being forgotten). It warns, without blocking,
 * when a direct report or the leader is left out, or when one of the two
 * categories is not participating. The leader is also suggested as feedback
 * owner (feedback-owner.ts). Everything here is a suggestion: the admin's
 * saved choices always win.
 */

export const SUBORDINATE_SLUG = "subordinate";
export const LEADER_SLUG = "leader";

export interface OrgChartUser {
  id: string;
  directLeaderId: string | null;
}

type SuggestedEntry = { evaluatorId: string; categoryId: string };

/** The people whose direct leader is `personId`, in the given (active)
 *  user list. Never the person themself. */
export function directReports(personId: string, users: OrgChartUser[]): string[] {
  return users
    .filter((u) => u.directLeaderId === personId && u.id !== personId)
    .map((u) => u.id);
}

/** The evaluatee's direct leader, when they are in the given (active) user
 *  list and are not the person themself. */
export function directLeader(
  evaluateeId: string,
  users: OrgChartUser[],
): string | null {
  const leaderId =
    users.find((u) => u.id === evaluateeId)?.directLeaderId ?? null;
  if (!leaderId || leaderId === evaluateeId) return null;
  return users.some((u) => u.id === leaderId) ? leaderId : null;
}

/**
 * Evaluators to pre-fill for an evaluatee the admin has not saved yet:
 * every direct report, as "Liderados". Empty when "Liderados" is not a
 * participating category.
 */
export function suggestedSubordinateEntries(input: {
  evaluateeId: string;
  users: OrgChartUser[];
  subordinateCategoryId: string | null;
}): SuggestedEntry[] {
  if (!input.subordinateCategoryId) return [];
  return directReports(input.evaluateeId, input.users).map((evaluatorId) => ({
    evaluatorId,
    categoryId: input.subordinateCategoryId!,
  }));
}

/**
 * The direct leader as an evaluator under "Líderes", for an evaluatee the
 * admin has not saved yet. Empty when there is no leader in the list or
 * "Líderes" is not a participating category.
 */
export function suggestedLeaderEntries(input: {
  evaluateeId: string;
  users: OrgChartUser[];
  leaderCategoryId: string | null;
}): SuggestedEntry[] {
  if (!input.leaderCategoryId) return [];
  const leaderId = directLeader(input.evaluateeId, input.users);
  return leaderId
    ? [{ evaluatorId: leaderId, categoryId: input.leaderCategoryId }]
    : [];
}

/** Direct reports of the evaluatee who are not among their evaluators (in
 *  any category). */
export function missingDirectReports(input: {
  evaluateeId: string;
  users: OrgChartUser[];
  evaluatorIds: string[];
}): string[] {
  const present = new Set(input.evaluatorIds);
  return directReports(input.evaluateeId, input.users).filter(
    (id) => !present.has(id),
  );
}

/** The evaluatee's direct leader, when they are not among the evaluators
 *  (in any category); null when there is no leader or they do evaluate. */
export function missingDirectLeader(input: {
  evaluateeId: string;
  users: OrgChartUser[];
  evaluatorIds: string[];
}): string | null {
  const leaderId = directLeader(input.evaluateeId, input.users);
  if (!leaderId || input.evaluatorIds.includes(leaderId)) return null;
  return leaderId;
}
