"use client";

import { grantAdminAction } from "../actions";

/**
 * "Tornar admin": promotes an active member to admin of their company.
 * Rendered only for the super_admin (List.tsx); the action refuses anyone
 * else, whatever the page shows.
 *
 * The confirmation says what the role reads, because that is the weight of
 * the click, and that this screen does not undo it. Plain `<form action>`:
 * the action always redirects with a flash (same pattern as
 * ToggleActiveButton).
 */
export function GrantAdminButton({
  memberId,
  memberName,
}: {
  memberId: string;
  memberName: string;
}) {
  const confirmMessage =
    `Tornar ${memberName} administrador(a) desta empresa?\n\n` +
    "Um administrador cria ciclos, cadastra pessoas e lê os relatórios da " +
    "empresa, menos os de quem ele próprio avaliou. Esta tela não desfaz a " +
    "mudança.";

  return (
    <form
      action={grantAdminAction}
      onSubmit={(e) => {
        if (!window.confirm(confirmMessage)) e.preventDefault();
      }}
    >
      <input type="hidden" name="id" value={memberId} />
      <button
        type="submit"
        title="Tornar administrador da empresa"
        className="whitespace-nowrap rounded-[var(--radius-sm)] border border-border-default px-2 py-1 text-xs text-text-secondary transition-colors hover:text-text-primary"
      >
        Tornar admin
      </button>
    </form>
  );
}
