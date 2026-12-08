/**
 * Sonar — the feedback-owner rules of the wizard (M0042, board item 1b;
 * docs/ANONYMITY.md §3.16). PURE.
 *
 * Every evaluatee gets exactly one feedback owner, chosen in Tela 5: the
 * person who reads the report from the close on and gives the feedback
 * conversation. The owner is never the evaluatee and never one of the
 * evaluatee's ANONYMOUS evaluators: reading a report that holds your own
 * anonymous answers lets you subtract them (§3.13). The owner does
 * evaluate the person, under their own identified category, which the
 * activation creates (M0043). The database enforces the same (CHECK +
 * triggers); these checks give the admin a clear message first. Shared by
 * the Tela 5 save and the activation.
 */

export type RespondentsByEvaluatee = Record<
  string,
  { evaluatorId: string }[]
>;

export function feedbackOwnerProblem(
  evaluateeIds: string[],
  respondentsByEvaluatee: RespondentsByEvaluatee,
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
    const evaluators = respondentsByEvaluatee[evaluateeId] ?? [];
    if (evaluators.some((entry) => entry.evaluatorId === ownerId)) {
      return "O responsável pelo feedback já avalia a pessoa de forma identificada e não pode estar entre os avaliadores anônimos: tire-o dos avaliadores ou escolha outro responsável.";
    }
  }
  return null;
}

/**
 * The default owner for an evaluatee: their direct leader (M0040), when
 * the leader can be one — an active person of the company who is not
 * already evaluating them. Otherwise none, and the admin picks.
 */
export function defaultFeedbackOwner(input: {
  evaluateeId: string;
  directLeaderId: string | null;
  eligibleUserIds: Set<string>;
  evaluatorIds: Set<string>;
}): string | null {
  const leader = input.directLeaderId;
  if (!leader || leader === input.evaluateeId) return null;
  if (!input.eligibleUserIds.has(leader) || input.evaluatorIds.has(leader)) {
    return null;
  }
  return leader;
}
