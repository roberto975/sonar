"use client";

import { useMemo, useState, useTransition } from "react";

import { updateCycleStep2 } from "../actions";
import type { AvailableUserRow } from "../queries";

/**
 * Tela 2 — quem será avaliado. Multi-select over the pool of
 * eligible colaboradores (active + onboarded; admin and member).
 * Selection state is local until the admin clicks "Salvar e
 * avançar"; on save the action persists into
 * `draft_state.evaluateeIds` and the shell moves to Tela 3.
 */
function PendingBadge() {
  return (
    <span
      className="rounded-full px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide"
      style={{
        background:
          "color-mix(in oklab, var(--color-warning) 14%, transparent)",
        color: "var(--color-warning)",
      }}
    >
      Pendente
    </span>
  );
}

export function Step2Evaluatees({
  cycleId,
  initial,
  availableUsers,
  onAdvance,
  onBack,
}: {
  cycleId: string;
  initial: string[];
  availableUsers: AvailableUserRow[];
  onAdvance: (nextStep: number) => void;
  onBack: () => void;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(initial),
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return availableUsers;
    return availableUsers.filter(
      (u) =>
        u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q),
    );
  }, [availableUsers, search]);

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
      setError("Selecione pelo menos um avaliado.");
      return;
    }
    setError(null);
    const form = new FormData();
    form.set("cycleId", cycleId);
    form.set("evaluateeIds", JSON.stringify([...selected]));
    startTransition(async () => {
      const result = await updateCycleStep2(form);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      onAdvance(result.nextStep ?? 3);
    });
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold text-text-primary">Avaliados</h2>
        <p className="text-sm text-text-secondary">
          Quem será avaliado neste ciclo. Marque ao menos um colaborador.
        </p>
      </div>

      <input
        type="text"
        inputMode="search"
        placeholder="Buscar por nome ou e-mail…"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        className="w-full max-w-sm rounded-[var(--radius-md)] border border-border-default bg-surface-card text-sm text-text-primary"
        style={{ padding: "var(--input-py) var(--input-px)" }}
      />

      {availableUsers.length === 0 ? (
        <p className="rounded-[var(--radius-md)] border border-border-subtle px-4 py-3 text-sm text-text-secondary">
          Nenhum colaborador elegível. Cadastre colaboradores ativos com
          onboarding concluído.
        </p>
      ) : (
        <ul className="flex max-h-[420px] flex-col gap-1 overflow-y-auto rounded-[var(--radius-md)] border border-border-subtle bg-surface-card p-2">
          {filtered.map((u) => {
            const checked = selected.has(u.id);
            return (
              <li key={u.id}>
                <label className="flex cursor-pointer items-center gap-3 rounded-[var(--radius-sm)] px-3 py-2 hover:bg-surface-card">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggle(u.id)}
                    className="accent-sonar-500"
                  />
                  <span className="flex flex-col">
                    <span className="flex items-center gap-2 text-sm text-text-primary">
                      {u.name}
                      {!u.onboardingCompleted && <PendingBadge />}
                    </span>
                    <span className="text-xs text-text-secondary">
                      {u.email}
                    </span>
                  </span>
                </label>
              </li>
            );
          })}
          {filtered.length === 0 && (
            <li className="px-3 py-3 text-sm text-text-secondary">
              Nenhum colaborador corresponde à busca.
            </li>
          )}
        </ul>
      )}

      <p className="text-xs text-text-secondary">
        {selected.size} selecionado{selected.size === 1 ? "" : "s"}.
      </p>

      {error && (
        <p className="text-xs" style={{ color: "var(--color-danger)" }}>
          {error}
        </p>
      )}

      <p className="text-xs text-text-secondary">
        Colaboradores marcados como{" "}
        <span className="font-medium">Pendente</span> ainda não concluíram o
        onboarding. Eles são avaliados normalmente e o relatório vai para a
        liderança; o único efeito é que não conseguirão responder a
        autoavaliação até logar.
      </p>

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
