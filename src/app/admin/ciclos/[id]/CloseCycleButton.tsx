"use client";

import { useState, useTransition } from "react";

import { closeCycle } from "../actions";

const BUTTON_STYLE = {
  default:
    "border border-border-default text-text-primary hover:bg-surface-shallow",
  emphasized: "bg-sonar-500 text-text-on-accent hover:bg-sonar-700",
};

/**
 * "Encerrar ciclo" — closes an active cycle now (active → closed) and
 * finalizes it (drains responses + writes the report meta), so the report is
 * available immediately instead of at the next daily cron. Irreversible, so it
 * confirms first.
 *
 * `emphasized`: the primary style, for a cycle past its deadline that the
 * cron has not closed (src/lib/cycles/awaiting-close.ts).
 */
export function CloseCycleButton({
  cycleId,
  emphasized = false,
}: {
  cycleId: string;
  emphasized?: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function onClick() {
    if (
      !window.confirm(
        "Encerrar o ciclo agora? Isso é irreversível: ninguém mais consegue " +
          "responder, as respostas são finalizadas e o relatório fica disponível.",
      )
    ) {
      return;
    }
    setError(null);
    const formData = new FormData();
    formData.set("cycleId", cycleId);
    startTransition(async () => {
      const result = await closeCycle(formData);
      if (!result.ok) setError(result.error);
    });
  }

  return (
    <div
      className={`flex flex-col gap-1 ${emphasized ? "items-start" : "items-end"}`}
    >
      <button
        type="button"
        onClick={onClick}
        disabled={pending}
        className={`rounded-[var(--radius-md)] px-3 py-1.5 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50 ${
          emphasized ? BUTTON_STYLE.emphasized : BUTTON_STYLE.default
        }`}
      >
        {pending ? "Encerrando…" : "Encerrar ciclo"}
      </button>
      {error && (
        <span className="text-xs" style={{ color: "var(--color-danger)" }}>
          {error}
        </span>
      )}
    </div>
  );
}
