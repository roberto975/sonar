"use client";

import { useState, useTransition } from "react";

import { closeCycle } from "../actions";

/**
 * "Encerrar ciclo" — closes an active cycle now (active → closed) and
 * finalizes it (drains responses + writes the report meta), so the report is
 * available immediately instead of at the next daily cron. Irreversible, so it
 * confirms first.
 */
export function CloseCycleButton({ cycleId }: { cycleId: string }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function onClick() {
    if (
      !window.confirm(
        "Encerrar o ciclo agora? Isso é irreversível: a janela de resposta " +
          "fecha, as respostas são finalizadas e o relatório fica disponível.",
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
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        onClick={onClick}
        disabled={pending}
        className="rounded-[var(--radius-md)] border border-border-default px-3 py-1.5 text-sm font-medium text-text-primary hover:bg-surface-shallow disabled:cursor-not-allowed disabled:opacity-50"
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
