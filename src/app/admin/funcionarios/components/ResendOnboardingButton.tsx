"use client";

/**
 * Stub. Re-sending the onboarding link needs the e-mail pipeline
 * (Resend) + create_onboarding_token, both M0012 (Sprint 1 day 2).
 * Until then this is a disabled affordance so the row's action set
 * is complete and the intent is visible. Only shown for pending
 * members (the onboarded ones get Desativar/Reativar instead).
 *
 * `memberId` is accepted now so wiring it in M0012 is a one-line
 * change (no signature churn at the call site).
 */
export function ResendOnboardingButton({
  onboardingCompleted,
}: {
  memberId: string;
  onboardingCompleted: boolean;
}) {
  if (onboardingCompleted) return null;

  return (
    <button
      type="button"
      disabled
      title="Disponível na próxima atualização — o link de onboarding será reenviado por e-mail (M0012)."
      className="cursor-not-allowed rounded-[var(--radius-sm)] border border-border-default px-2 py-1 text-text-tertiary"
      style={{ fontSize: "var(--text-xs)" }}
    >
      Reenviar onboarding
    </button>
  );
}
