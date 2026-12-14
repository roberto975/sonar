/**
 * Sonar — the feedback-owner rules of the wizard (M0042; rewritten for the
 * decision of 14/12/2026, docs/ANONYMITY.md §3.13 and §3.16). PURE.
 *
 * Every evaluatee gets exactly one feedback owner, chosen in Tela 5: the
 * person who reads the report from the close on and gives the feedback
 * conversation. The owner is never the evaluatee.
 *
 * Since 14/12/2026 the owner MAY be one of the evaluatee's evaluators,
 * anonymous like everyone else (until then they evaluated in an identified
 * evaluation of their own, M0043, and were kept out of this list). Someone
 * who reads a report holding their own answers can subtract them, so the
 * closing grouping does not count the owner's own answer toward the floors
 * (src/lib/anonymity/grouping.ts). For the wizard that means one thing: an
 * evaluatee whose owner evaluates needs one more evaluator, or the report
 * can never exist.
 *
 * Shared by the Tela 5 save, the Tela 6 review and the activation.
 */

export type RespondentsByEvaluatee = Record<
  string,
  { evaluatorId: string; categoryId?: string }[]
>;

/** Evaluators an evaluatee needs for a report to be possible at all: the
 *  report floor is 2 anonymous respondents besides the owner. */
const BASE_MINIMUM_EVALUATORS = 2;

export function minimumEvaluators(ownerEvaluates: boolean): number {
  return BASE_MINIMUM_EVALUATORS + (ownerEvaluates ? 1 : 0);
}

/**
 * The category the feedback owner evaluates under, when they are one of the
 * evaluators; null otherwise. The grouping preview needs it (it is the
 * `ownerAnonymousCategoryId` of simulateGrouping).
 */
export function ownerCategoryId(
  entries: { evaluatorId: string; categoryId?: string }[],
  ownerId: string | null | undefined,
): string | null {
  if (!ownerId) return null;
  return entries.find((entry) => entry.evaluatorId === ownerId)?.categoryId ?? null;
}

function ownerEvaluates(
  entries: { evaluatorId: string }[],
  ownerId: string | null | undefined,
): boolean {
  return Boolean(ownerId) && entries.some((entry) => entry.evaluatorId === ownerId);
}

export function feedbackOwnerProblem(
  evaluateeIds: string[],
  ownersByEvaluatee: Record<string, string>,
): string | null {
  for (const evaluateeId of evaluateeIds) {
    const ownerId = ownersByEvaluatee[evaluateeId];
    if (!ownerId) {
      return "Escolha o responsável pelo feedback de cada avaliado.";
    }
    if (ownerId === evaluateeId) {
      return "O responsável pelo feedback não pode ser o próprio avaliado.";
    }
  }
  return null;
}

/**
 * Whether some evaluatee has too few evaluators for a report to be
 * possible: 2, or 3 when their feedback owner is one of them (the owner's
 * own answer does not count toward the floor).
 */
export function staffingProblem(
  evaluateeIds: string[],
  respondentsByEvaluatee: RespondentsByEvaluatee,
  ownersByEvaluatee: Record<string, string>,
): string | null {
  let withoutOwner = false;
  let withOwner = false;
  for (const evaluateeId of evaluateeIds) {
    const entries = respondentsByEvaluatee[evaluateeId] ?? [];
    const evaluates = ownerEvaluates(entries, ownersByEvaluatee[evaluateeId]);
    if (entries.length >= minimumEvaluators(evaluates)) continue;
    if (evaluates && entries.length >= BASE_MINIMUM_EVALUATORS) withOwner = true;
    else withoutOwner = true;
  }
  if (withoutOwner) {
    return "Cada avaliado precisa de pelo menos dois avaliadores.";
  }
  if (withOwner) {
    return "Quando o responsável pelo feedback também avalia, o avaliado precisa de pelo menos três avaliadores: a resposta do responsável não conta para o mínimo do relatório.";
  }
  return null;
}

/** How many evaluatees are below the minimum of `staffingProblem`. */
export function understaffedEvaluatees(
  evaluateeIds: string[],
  respondentsByEvaluatee: RespondentsByEvaluatee,
  ownersByEvaluatee: Record<string, string>,
): string[] {
  return evaluateeIds.filter((evaluateeId) => {
    const entries = respondentsByEvaluatee[evaluateeId] ?? [];
    const evaluates = ownerEvaluates(entries, ownersByEvaluatee[evaluateeId]);
    return entries.length < minimumEvaluators(evaluates);
  });
}

/**
 * The default owner for an evaluatee: their direct leader (M0040), when the
 * leader is an active person of the company. Otherwise none, and the admin
 * picks. The leader being one of the evaluators is no obstacle anymore.
 */
export function defaultFeedbackOwner(input: {
  evaluateeId: string;
  directLeaderId: string | null;
  eligibleUserIds: Set<string>;
}): string | null {
  const leader = input.directLeaderId;
  if (!leader || leader === input.evaluateeId) return null;
  return input.eligibleUserIds.has(leader) ? leader : null;
}
