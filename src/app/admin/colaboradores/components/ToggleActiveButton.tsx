"use client";

import { toggleMemberActive } from "../actions";

/**
 * Desativar / Reativar. Plain `<form action={toggleMemberActive}>`:
 * the action always redirects (flash via querystring), so there is
 * no state to render here. Only shown for onboarded members — a
 * pending member has no real password, so "active" would be a dead
 * state; its slot is "Reenviar onboarding" instead. This is UI
 * convenience only; the action re-checks server-side (DOM/curl can
 * bypass a hidden button).
 *
 * window.confirm is the Sprint 1 confirmation (custom modal is a
 * Sprint 4 polish item). The native form action is cancelled if the
 * user declines — in React 19 `preventDefault()` in onSubmit stops
 * the action from running.
 *
 * Field name is `id` (matches actions.ts). Reactivation can trip the
 * max_users cap (M0001 trigger) — the confirm copy says so honestly.
 */
export function ToggleActiveButton({
  memberId,
  isActive,
  onboardingCompleted,
}: {
  memberId: string;
  isActive: boolean;
  onboardingCompleted: boolean;
}) {
  if (!onboardingCompleted) return null;

  const label = isActive ? "Desativar" : "Reativar";
  const confirmMessage = isActive
    ? "Tem certeza que deseja desativar este funcionário? Ele perderá acesso ao sistema."
    : "Tem certeza que deseja reativar este funcionário? Ele voltará a ter acesso. Esta ação pode ser bloqueada se a empresa atingiu o limite contratado.";

  const token = isActive ? "var(--color-danger)" : "var(--color-success)";

  return (
    <form
      action={toggleMemberActive}
      onSubmit={(e) => {
        if (!window.confirm(confirmMessage)) e.preventDefault();
      }}
    >
      <input type="hidden" name="id" value={memberId} />
      <button
        type="submit"
        className="rounded-[var(--radius-sm)] border px-2 py-1"
        style={{
          fontSize: "var(--text-xs)",
          color: token,
          borderColor: `color-mix(in oklab, ${token} 35%, transparent)`,
          background: `color-mix(in oklab, ${token} 10%, transparent)`,
        }}
      >
        {label}
      </button>
    </form>
  );
}
