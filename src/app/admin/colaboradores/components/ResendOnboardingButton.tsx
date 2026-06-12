"use client";

import { useFormStatus } from "react-dom";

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
 * The submit button disables itself while the action runs
 * (useFormStatus — smoke-test finding 2026-06-12): the e-mail
 * pipeline takes ~0.5–2s and a double click would mint two tokens
 * back-to-back, the first dying instantly and confusing whoever
 * clicks the older e-mail.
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
      <SubmitButton />
    </form>
  );
}

/** useFormStatus only sees the enclosing <form> from a child component. */
function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      aria-busy={pending}
      className="rounded-[var(--radius-sm)] border border-border-default px-2 py-1 text-xs text-text-secondary transition-opacity hover:text-text-primary disabled:cursor-progress disabled:opacity-60"
    >
      {pending ? "Enviando…" : "Reenviar onboarding"}
    </button>
  );
}
