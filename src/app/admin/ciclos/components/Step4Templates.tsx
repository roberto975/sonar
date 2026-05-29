"use client";

import { useMemo, useState, useTransition } from "react";

import { updateCycleStep4 } from "../actions";
import type { AvailableTemplateRow, AvailableUserRow } from "../queries";

/**
 * Tela 4 — modelo por avaliado. Para cada avaliado da Tela 2, um
 * dropdown com os modelos ativos do tenant. Se houver só um modelo,
 * pré-seleciona; o admin pode aplicar "todos com o mesmo" via botão.
 */
export function Step4Templates({
  cycleId,
  evaluateeIds,
  initial,
  availableUsers,
  availableTemplates,
  onAdvance,
  onBack,
}: {
  cycleId: string;
  evaluateeIds: string[];
  initial: Record<string, string>;
  availableUsers: AvailableUserRow[];
  availableTemplates: AvailableTemplateRow[];
  onAdvance: (nextStep: number) => void;
  onBack: () => void;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const initialMap = useMemo(() => {
    const m: Record<string, string> = {};
    for (const id of evaluateeIds) {
      m[id] =
        initial[id] ??
        (availableTemplates.length === 1 ? availableTemplates[0]!.id : "");
    }
    return m;
  }, [evaluateeIds, initial, availableTemplates]);

  const [assignments, setAssignments] = useState<Record<string, string>>(
    initialMap,
  );

  const userById = useMemo(() => {
    const m = new Map<string, AvailableUserRow>();
    for (const u of availableUsers) m.set(u.id, u);
    return m;
  }, [availableUsers]);

  function assignAll(templateId: string) {
    if (!templateId) return;
    const next: Record<string, string> = {};
    for (const id of evaluateeIds) next[id] = templateId;
    setAssignments(next);
  }

  function onSave() {
    const missing = evaluateeIds.filter((id) => !assignments[id]);
    if (missing.length > 0) {
      setError("Cada avaliado precisa de um modelo.");
      return;
    }
    setError(null);
    const form = new FormData();
    form.set("cycleId", cycleId);
    form.set("templatesByEvaluatee", JSON.stringify(assignments));
    startTransition(async () => {
      const result = await updateCycleStep4(form);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      onAdvance(result.nextStep ?? 5);
    });
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold text-text-primary">Modelos</h2>
        <p className="text-sm text-text-secondary">
          Atribua um modelo a cada avaliado. Modelos diferentes podem fazer
          sentido quando o conjunto de competências varia entre cargos.
        </p>
      </div>

      {availableTemplates.length > 1 && (
        <div className="flex flex-wrap items-center gap-3 rounded-[var(--radius-md)] border border-border-subtle bg-surface-card px-4 py-3">
          <span className="text-xs text-text-secondary">
            Aplicar a todos:
          </span>
          <select
            onChange={(e) => assignAll(e.target.value)}
            defaultValue=""
            className="rounded-[var(--radius-md)] border border-border-default bg-surface-card text-sm text-text-primary"
            style={{ padding: "var(--input-py) var(--input-px)", colorScheme: "light dark" }}
          >
            <option value="" disabled>
              Escolher modelo…
            </option>
            {availableTemplates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </div>
      )}

      <ul className="flex flex-col gap-2">
        {evaluateeIds.map((eid) => {
          const u = userById.get(eid);
          return (
            <li
              key={eid}
              className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-md)] border border-border-subtle bg-surface-card px-4 py-3"
            >
              <div className="flex flex-col">
                <span className="text-sm text-text-primary">
                  {u?.name ?? "—"}
                </span>
                <span className="text-xs text-text-secondary">
                  {u?.email ?? ""}
                </span>
              </div>
              <select
                value={assignments[eid] ?? ""}
                onChange={(e) =>
                  setAssignments((prev) => ({ ...prev, [eid]: e.target.value }))
                }
                className="min-w-[220px] rounded-[var(--radius-md)] border border-border-default bg-surface-card text-sm text-text-primary"
                style={{ padding: "var(--input-py) var(--input-px)", colorScheme: "light dark" }}
              >
                <option value="" disabled>
                  Selecione um modelo
                </option>
                {availableTemplates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </li>
          );
        })}
      </ul>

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
