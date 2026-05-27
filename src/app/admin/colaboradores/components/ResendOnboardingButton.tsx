"use client";

import { resendOnboardingAction } from "../actions";

/**
 * Re-sends the onboarding link (mints a fresh token — which
 * invalidates any prior one — and e-mails it). Plain
 * `<form action={…}>`: the server action always redirects with a
 * flash, so there is no state to render here. Only shown for pending
 * members (onboarded ones get Desativar/Reativar instead); the
 * action re-checks server-side (a hidden button is not a
 * permission).
 *
 * Field name `id` matches actions.ts (same as ToggleActiveButton).
 * Styled like the other row actions (bordered, secondary).
 */
export function ResendOnboardingButton({
  memberId,
  onboardingCompleted,
}: {
  memberId: string;
  onboardingCompleted: boolean;
}) {
  if (onboardingCompleted) return null;

  return (
    <form action={resendOnboardingAction}>
      <input type="hidden" name="id" value={memberId} />
      <button
        type="submit"
        className="rounded-[var(--radius-sm)] border border-border-default px-2 py-1 text-text-secondary hover:text-text-primary"
        style={{ fontSize: "var(--text-xs)" }}
      >
        Reenviar onboarding
      </button>
    </form>
  );
}
