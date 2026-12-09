import type { DraftState } from "./schema";

/**
 * Sonar — the draft's evaluators against the participating categories
 * (wizard Tela 3 and Tela 5). PURE.
 *
 * Tela 5 assigns each evaluator under a category chosen in Tela 3. If the
 * admin goes back and unchecks a category that already has evaluators,
 * those entries must leave the draft with it: Tela 5 only draws
 * participating categories, so they would stay in the draft with no row to
 * remove them from, and every later save of Tela 5 would be refused
 * ("Categoria fora das participantes"), with no way out on that screen
 * (review of 09/12/2026). Saving Tela 3 therefore prunes them, and the
 * screen says how many before the admin saves.
 */

export type RespondentsByEvaluatee = NonNullable<
  DraftState["respondentsByEvaluatee"]
>;

/** How many evaluators the draft assigns under each category, over all
 *  evaluatees. Categories with none are absent. */
export function countRespondentsByCategory(
  respondents: RespondentsByEvaluatee,
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const entries of Object.values(respondents)) {
    for (const entry of entries) {
      counts.set(entry.categoryId, (counts.get(entry.categoryId) ?? 0) + 1);
    }
  }
  return counts;
}

/**
 * The draft's evaluators without the ones assigned under a category that
 * is no longer participating, and how many were dropped. Every evaluatee
 * keeps its key, even with an empty list, so Tela 5 still shows the card.
 */
export function pruneRespondents(
  respondents: RespondentsByEvaluatee,
  participatingCategoryIds: Iterable<string>,
): { respondents: RespondentsByEvaluatee; removed: number } {
  const participating = new Set(participatingCategoryIds);
  const kept: RespondentsByEvaluatee = {};
  let removed = 0;
  for (const [evaluateeId, entries] of Object.entries(respondents)) {
    const keptEntries = entries.filter((entry) =>
      participating.has(entry.categoryId),
    );
    removed += entries.length - keptEntries.length;
    kept[evaluateeId] = keptEntries;
  }
  return { respondents: kept, removed };
}
