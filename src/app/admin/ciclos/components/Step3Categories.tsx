"use client";

import { useState, useTransition } from "react";

import { updateCycleStep3 } from "../actions";
import type { AvailableCategoryRow } from "../queries";

/**
 * Tela 3 — categorias participantes. Toggle por categoria ativa do
 * tenant (exclui slug='self', que é estrutural ao
 * `has_self_assessment` toggle da Tela 1). Apenas as marcadas
 * aparecem como opção na Tela 5 (Avaliadores).
 */
export function Step3Categories({
  cycleId,
  initial,
  availableCategories,
  onAdvance,
  onBack,
}: {
  cycleId: string;
  initial: string[];
  availableCategories: AvailableCategoryRow[];
  onAdvance: (nextStep: number) => void;
  onBack: () => void;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(initial),
  );

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function onSave() {
    if (selected.size === 0) {
      setError("Selecione pelo menos uma categoria.");
      return;
    }
    setError(null);
    const form = new FormData();
    form.set("cycleId", cycleId);
    form.set("participatingCategoryIds", JSON.stringify([...selected]));
    startTransition(async () => {
      const result = await updateCycleStep3(form);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      onAdvance(result.nextStep ?? 4);
    });
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold text-text-primary">
          Categorias participantes
        </h2>
        <p className="text-sm text-text-secondary">
          Quais categorias de avaliador entram neste ciclo. Só as marcadas
          aparecerão como opção ao definir avaliadores.
        </p>
      </div>

      {availableCategories.length === 0 ? (
        <p className="rounded-[var(--radius-md)] border border-border-subtle px-4 py-3 text-sm text-text-secondary">
          Nenhuma categoria ativa. Cadastre em /admin/categorias.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {availableCategories.map((c) => {
            const checked = selected.has(c.id);
            return (
              <li key={c.id}>
                <label className="flex cursor-pointer items-center gap-3 rounded-[var(--radius-md)] border border-border-subtle bg-surface-card px-4 py-3 hover:border-sonar-500">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggle(c.id)}
                    className="accent-sonar-500"
                  />
                  <span className="flex flex-col">
                    <span className="text-sm text-text-primary">
                      {c.displayName}
                    </span>
                    <span className="text-xs text-text-secondary">
                      Nível hierárquico {c.hierarchyLevel}
                    </span>
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      )}

      <p className="text-xs text-text-secondary">
        {selected.size} selecionada{selected.size === 1 ? "" : "s"}.
      </p>

      {error && (
        <p className="text-xs" style={{ color: "var(--color-danger)" }}>
          {error}
        </p>
      )}

      <div className="flex items-center justify-between gap-3 pt-2">
        <button
          type="button"
          onClick={onBack}
          className="text-sm text-text-secondary hover:text-text-primary"
        >
          ← Anterior
        </button>
        <button
          type="button"
          onClick={onSave}
          disabled={pending}
          className="rounded-[var(--radius-md)] bg-sonar-500 px-4 py-2 text-sm font-medium text-text-on-accent hover:bg-sonar-700 disabled:cursor-not-allowed disabled:opacity-50"
          style={{
            transition:
              "background-color var(--duration-fast) var(--ease-out-water)",
          }}
        >
          {pending ? "Salvando…" : "Salvar e avançar"}
        </button>
      </div>
    </div>
  );
}
