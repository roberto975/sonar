/**
 * Sonar — the evaluator roles that sit OUTSIDE the anonymous grouping.
 * PRIVACY-CRITICAL (docs/ANONYMITY.md §3.5, §3.16).
 *
 * Both are identified by construction, so they never pool with anonymous
 * answers, never receive pooled answers, and never count toward the ≥2
 * anonymous-respondent quorum:
 *   - `self`: the self-assessment (only the evaluatee can have written it);
 *   - `feedback_owner` (M0043, board item 1c): the evaluation by the person
 *     who gives the feedback conversation, shown with their name.
 *
 * They differ in one place: the owner's answers count in the evaluators'
 * means and in the final score (decision 07/12/2026); self stays its own
 * contrast series and never enters them.
 */

export const SELF_SLUG = "self";
export const FEEDBACK_OWNER_SLUG = "feedback_owner";

/** Roles that are never grouped and never count toward the quorum. */
export const STRUCTURAL_ROLE_SLUGS: readonly string[] = [
  SELF_SLUG,
  FEEDBACK_OWNER_SLUG,
];

export function isStructuralRole(slug: string): boolean {
  return STRUCTURAL_ROLE_SLUGS.includes(slug);
}
