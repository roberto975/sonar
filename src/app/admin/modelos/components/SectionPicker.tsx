"use client";

import { useMemo, useState } from "react";

import type { AvailableSection } from "../queries";
import type { SectionPickerEntry } from "../schema";

/**
 * The "organizador de seções": composes a Modelo by picking sections
 * and assigning each a weight. Section content (name, description,
 * questions) is read-only — editing those lives in /admin/sections and
 * /admin/questions. The picker emits the current selection back to
 * the parent form via `onChange`, which serializes it as a hidden
 * `sectionsJson` field on submit.
 *
 * Pick semantics:
 *   - The order in which sections are checked becomes their
 *     displayOrder on the server (×10 spacing). Re-check after
 *     uncheck = appended at the end (matches the "obvious" mental
 *     model; no drag handles in v1).
 *   - Inactive sections are not offered by the picker, BUT a model
 *     being edited may already reference one — those show up as
 *     selected + inactive-badged at the top of the list so the admin
 *     can choose to keep or drop them (mirrors the inactive question
 *     handling in /admin/questions).
 *
 * Weight UX:
 *   - inputMode=numeric + pattern=\d+ rejects non-digits on most
 *     mobile keyboards and triggers HTML5 validation on submit if a
 *     user pastes "1.5" or "10a". Zod is the final fence on the
 *     server (schema.ts).
 *   - Default weight = 10 (matches the DB column default + the
 *     M0019 comment "Default 10 mirrors the admin form's default").
 */

export type SectionPickerSection = AvailableSection & {
  isActive?: boolean; // available sections are always active; preloaded ones may be inactive
};

const DEFAULT_WEIGHT = 10;

function clampWeightInput(raw: string): string {
  // Strip everything that isn't 0-9. Empty string is allowed (lets the
  // user delete and retype); the parent form blocks submit if the
  // selected count is 0 or any weight is empty.
  return raw.replace(/[^0-9]/g, "");
}

export function SectionPicker({
  /** Sections from listAvailableSections — active + in the company. */
  availableSections,
  /** Pre-existing model composition (edit mode); empty for create. */
  initial,
  /** Sections referenced by the model that may be inactive (edit only). */
  preloadedSections = [],
  onChange,
  disabled,
  errorBySection,
}: {
  availableSections: AvailableSection[];
  initial?: SectionPickerEntry[];
  preloadedSections?: SectionPickerSection[];
  onChange: (entries: SectionPickerEntry[]) => void;
  disabled?: boolean;
  errorBySection?: Record<string, string>;
}) {
  /** Map sectionId → weight (as string for input fidelity). undefined = not picked. */
  const [selection, setSelection] = useState<Map<string, string>>(() => {
    const m = new Map<string, string>();
    initial?.forEach((e) => m.set(e.sectionId, String(e.weight)));
    return m;
  });

  /** Preserves the order in which the admin checked sections. */
  const [order, setOrder] = useState<string[]>(() =>
    initial ? initial.map((e) => e.sectionId) : [],
  );

  const [expandedPreview, setExpandedPreview] = useState<Set<string>>(
    () => new Set(),
  );

  // Merge availableSections with preloadedSections by id. Preloaded
  // wins (carries isActive=false metadata when relevant).
  const allSections = useMemo<SectionPickerSection[]>(() => {
    const byId = new Map<string, SectionPickerSection>();
    for (const s of availableSections) byId.set(s.id, { ...s, isActive: true });
    for (const s of preloadedSections) {
      const prev = byId.get(s.id);
      byId.set(s.id, { ...(prev ?? s), ...s });
    }
    return Array.from(byId.values());
  }, [availableSections, preloadedSections]);

  // Display order:
  //   1. selected sections first, in pick order;
  //   2. then unselected sections, in their displayOrder/name order.
  const displaySections = useMemo<SectionPickerSection[]>(() => {
    const selectedIds = new Set(order);
    const byId = new Map(allSections.map((s) => [s.id, s]));
    const picked: SectionPickerSection[] = [];
    for (const id of order) {
      const s = byId.get(id);
      if (s) picked.push(s);
    }
    const rest = allSections
      .filter((s) => !selectedIds.has(s.id))
      .sort(
        (a, b) =>
          a.displayOrder - b.displayOrder || a.name.localeCompare(b.name),
      );
    return [...picked, ...rest];
  }, [allSections, order]);

  function emit(nextSelection: Map<string, string>, nextOrder: string[]) {
    const entries: SectionPickerEntry[] = [];
    for (const id of nextOrder) {
      const w = nextSelection.get(id);
      // weight=0 or "" fails Zod on the server, but we still emit it
      // so the user sees the field error inline.
      entries.push({
        sectionId: id,
        weight: w === undefined || w === "" ? 0 : Number(w),
      });
    }
    onChange(entries);
  }

  function togglePick(id: string, picked: boolean) {
    const nextSelection = new Map(selection);
    let nextOrder = order;
    if (picked) {
      if (!nextSelection.has(id)) {
        nextSelection.set(id, String(DEFAULT_WEIGHT));
        nextOrder = [...order, id];
      }
    } else {
      nextSelection.delete(id);
      nextOrder = order.filter((x) => x !== id);
    }
    setSelection(nextSelection);
    setOrder(nextOrder);
    emit(nextSelection, nextOrder);
  }

  function setWeight(id: string, raw: string) {
    const cleaned = clampWeightInput(raw);
    const nextSelection = new Map(selection);
    nextSelection.set(id, cleaned);
    setSelection(nextSelection);
    emit(nextSelection, order);
  }

  function togglePreview(id: string) {
    setExpandedPreview((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const selectedCount = order.length;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium text-text-primary">Seções</span>
        <span className="text-xs text-text-tertiary">
          {selectedCount === 0
            ? "Nenhuma selecionada"
            : `${selectedCount} ${
                selectedCount === 1 ? "selecionada" : "selecionadas"
              }`}
        </span>
      </div>

      {displaySections.length === 0 ? (
        <p className="rounded-[var(--radius-md)] border border-border-subtle bg-surface-shallow px-4 py-3 text-sm text-text-tertiary">
          Nenhuma seção ativa disponível. Crie uma em{" "}
          <span className="font-medium">/admin/sections</span> antes de montar
          o modelo.
        </p>
      ) : (
        <ul
          className="flex max-h-80 flex-col gap-1.5 overflow-y-auto rounded-[var(--radius-md)] border border-border-subtle p-2"
          style={{ background: "var(--surface-shallow)" }}
        >
          {displaySections.map((s) => {
            const isPicked = selection.has(s.id);
            const weight = selection.get(s.id) ?? "";
            const previewOpen = expandedPreview.has(s.id);
            const fieldError = errorBySection?.[s.id];
            return (
              <li
                key={s.id}
                className="rounded-[var(--radius-sm)] border border-border-subtle px-3 py-2"
                style={{
                  background: isPicked
                    ? "color-mix(in oklab, var(--sonar-500) 6%, var(--surface-card))"
                    : "var(--surface-card)",
                }}
              >
                <div className="flex items-center gap-3">
                  <input
                    type="checkbox"
                    id={`pick-${s.id}`}
                    checked={isPicked}
                    onChange={(e) => togglePick(s.id, e.target.checked)}
                    disabled={disabled}
                    className="accent-sonar-500"
                  />
                  <label
                    htmlFor={`pick-${s.id}`}
                    className="flex-1 cursor-pointer text-sm text-text-primary"
                  >
                    {s.name}
                    {s.isActive === false && (
                      <span
                        className="ml-2 inline-block whitespace-nowrap rounded-[var(--radius-sm)] border px-1.5 py-0.5 text-[10px]"
                        style={{
                          color: "var(--color-warning)",
                          background:
                            "color-mix(in oklab, var(--color-warning) 10%, transparent)",
                          borderColor:
                            "color-mix(in oklab, var(--color-warning) 28%, transparent)",
                        }}
                      >
                        Desativada
                      </span>
                    )}
                  </label>
                  <button
                    type="button"
                    onClick={() => togglePreview(s.id)}
                    className="text-xs text-text-tertiary underline-offset-2 hover:text-text-secondary hover:underline"
                  >
                    {previewOpen ? "Ocultar" : "Ver"} perguntas (
                    {s.questions.length})
                  </button>
                  <div className="flex items-center gap-1">
                    <label
                      htmlFor={`weight-${s.id}`}
                      className="text-xs text-text-tertiary"
                    >
                      Peso
                    </label>
                    <input
                      id={`weight-${s.id}`}
                      type="text"
                      inputMode="numeric"
                      pattern="\d+"
                      value={isPicked ? weight : ""}
                      onChange={(e) => setWeight(s.id, e.target.value)}
                      disabled={disabled || !isPicked}
                      className="w-16 rounded-[var(--radius-sm)] border border-border-default bg-surface-card px-2 py-1 text-right text-sm text-text-primary disabled:cursor-not-allowed disabled:opacity-50"
                      style={{ fontVariantNumeric: "tabular-nums" }}
                    />
                  </div>
                </div>
                {s.description && previewOpen && (
                  <p className="mt-2 whitespace-pre-wrap text-xs text-text-tertiary">
                    {s.description}
                  </p>
                )}
                {previewOpen && (
                  <ul className="mt-2 flex flex-col gap-1 pl-6">
                    {s.questions.length === 0 ? (
                      <li className="text-xs text-text-tertiary">
                        Sem perguntas ativas.
                      </li>
                    ) : (
                      s.questions.map((q) => (
                        <li
                          key={q.id}
                          className="flex items-start gap-2 text-xs text-text-secondary"
                        >
                          <span
                            aria-hidden="true"
                            className="mt-1 inline-block h-1.5 w-1.5 shrink-0 rounded-full"
                            style={{ background: "var(--sonar-500)" }}
                          />
                          <span className="flex-1 whitespace-pre-wrap">
                            {q.text}
                          </span>
                        </li>
                      ))
                    )}
                  </ul>
                )}
                {fieldError && (
                  <p
                    className="mt-1 text-xs"
                    style={{ color: "var(--color-danger)" }}
                  >
                    {fieldError}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
