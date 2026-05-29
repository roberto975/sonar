/**
 * Sonar — display-name formatting helpers.
 *
 * Lives here (not inlined in callers) because the rule "greet the user
 * by their first name" applies across surfaces — email templates and the
 * dashboard — and duplicating the trim/space-index logic invites drift
 * (one place starts handling tab/em-space, another doesn't).
 */

/**
 * Extract the first whitespace-delimited token of `fullName`. If the
 * string has no whitespace, returns the trimmed input unchanged. Empty
 * input returns "" — callers that need a fallback ("Olá, colaborador.")
 * apply it themselves so the rule stays explicit at the call site.
 */
export function firstName(fullName: string): string {
  const trimmed = fullName.trim();
  const space = trimmed.indexOf(" ");
  return space === -1 ? trimmed : trimmed.slice(0, space);
}
