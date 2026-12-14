/**
 * Sonar — the declaration that opens every evaluation (board request
 * 14/12/2026). PURE.
 *
 * Before the questions, the respondent sees who they evaluate, the job
 * title, the evaluated period and the cycle's purpose, and ticks this
 * sentence. The tick lives in the screen only: it is not stored, not sent
 * to the server and not logged, so it adds nothing that ties a person to an
 * evaluation (docs/ANONYMITY.md §3.9: no state before the final submit).
 *
 * Cycles started before the purpose became required may have none; their
 * declaration covers the period only, so nobody declares having read a text
 * that is not on the screen.
 */
export function introDeclaration(hasPurpose: boolean): string {
  return hasPurpose
    ? "Declaro que li e entendi o período avaliado e o propósito desta avaliação."
    : "Declaro que li e entendi o período avaliado desta avaliação.";
}
