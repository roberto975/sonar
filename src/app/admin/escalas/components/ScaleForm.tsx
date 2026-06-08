"use client";

import { useState, useTransition } from "react";

import { createScale, updateScale } from "../actions";
import type { ScaleRow } from "../queries";

/**
 * Create/edit form rendered inside the shared <Modal>. Styling mirrors
 * CategoryForm exactly (token-driven INPUT_CLASS/INPUT_STYLE).
 *
 * A scale is a name + EXACTLY 5 ordered labels. The five label inputs all
 * share name="labels", so the action reads them in DOM order with
 * formData.getAll("labels") — index 0 → score 1 … index 4 → score 5.
 *
 * Only ever opened for create or edit-of-a-custom: system scales are
 * view-only, so the list disables their "Editar" button. The action also
 * rejects writes to system rows as defense in depth.
 */

const INPUT_CLASS =
  "w-full rounded-md border border-border-strong bg-surface-card text-base text-text-primary focus:border-sonar-500 focus:outline-none focus:shadow-[0_0_0_3px_color-mix(in_oklab,var(--sonar-500)_18%,transparent)] disabled:cursor-not-allowed disabled:bg-neutral-100 disabled:text-text-tertiary";

const INPUT_STYLE: React.CSSProperties = {
  paddingTop: "var(--input-py)",
  paddingBottom: "var(--input-py)",
  paddingLeft: "var(--input-px)",
  paddingRight: "var(--input-px)",
  transition:
    "border-color var(--duration-fast) var(--ease-out-water), box-shadow var(--duration-fast) var(--ease-out-water)",
};

export function ScaleForm({
  mode,
  row,
  isSuperAdmin,
  companies,
  defaultCompanyId,
  onCancel,
  onSuccess,
}: {
  mode: "create" | "edit";
  row: ScaleRow | null;
  isSuperAdmin: boolean;
  companies: { id: string; name: string }[];
  defaultCompanyId: string;
  onCancel: () => void;
  onSuccess: () => void;
}) {
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const isEdit = mode === "edit" && row !== null;
  const [name, setName] = useState(isEdit ? row.name : "");
  const [labels, setLabels] = useState<string[]>(
    isEdit ? [...row.labels] : ["", "", "", "", ""],
  );

  function setLabelAt(index: number, value: string) {
    setLabels((prev) => prev.map((l, i) => (i === index ? value : l)));
  }

  function handleSubmit(formData: FormData) {
    setError(null);
    setFieldErrors({});
    startTransition(async () => {
      const result =
        mode === "create"
          ? await createScale(formData)
          : await updateScale(formData);
      if (result.ok) {
        onSuccess();
      } else {
        setError(result.error);
        setFieldErrors(result.fieldErrors ?? {});
      }
    });
  }

  return (
    <form action={handleSubmit} className="flex flex-col gap-5">
      {isEdit && <input type="hidden" name="id" value={row.id} />}

      {error && (
        <div
          role="alert"
          className="rounded-md border px-4 py-3 text-sm"
          style={{
            background:
              "color-mix(in oklab, var(--color-danger) 14%, transparent)",
            borderColor:
              "color-mix(in oklab, var(--color-danger) 30%, transparent)",
            color: "var(--color-danger)",
          }}
        >
          {error}
        </div>
      )}

      {/* Company picker — super_admin + create only. */}
      {isSuperAdmin && mode === "create" && (
        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="companyId"
            className="text-sm font-medium text-text-primary"
          >
            Empresa
          </label>
          <select
            id="companyId"
            name="companyId"
            defaultValue={defaultCompanyId}
            disabled={isPending}
            className={INPUT_CLASS}
            style={INPUT_STYLE}
          >
            {companies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          {fieldErrors.companyId && (
            <span className="text-xs" style={{ color: "var(--color-danger)" }}>
              {fieldErrors.companyId}
            </span>
          )}
        </div>
      )}

      <div className="flex flex-col gap-1.5">
        <label htmlFor="name" className="text-sm font-medium text-text-primary">
          Nome da escala
        </label>
        <input
          id="name"
          name="name"
          type="text"
          required
          autoComplete="off"
          maxLength={60}
          value={name}
          onChange={(e) => setName(e.target.value)}
          disabled={isPending}
          className={INPUT_CLASS}
          style={INPUT_STYLE}
        />
        {fieldErrors.name && (
          <span className="text-xs" style={{ color: "var(--color-danger)" }}>
            {fieldErrors.name}
          </span>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium text-text-primary">Opções</span>
        <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>
          Cinco rótulos, do menor (1) ao maior (5) — é o texto que aparece em
          cada pergunta da pesquisa.
        </p>
        <div className="flex flex-col gap-2">
          {labels.map((label, i) => (
            <div key={i} className="flex items-center gap-2">
              <span
                className="w-5 shrink-0 text-right text-xs text-text-tertiary"
                style={{ fontVariantNumeric: "tabular-nums" }}
              >
                {i + 1}.
              </span>
              <input
                name="labels"
                type="text"
                required
                autoComplete="off"
                maxLength={60}
                value={label}
                onChange={(e) => setLabelAt(i, e.target.value)}
                disabled={isPending}
                aria-label={`Rótulo ${i + 1}`}
                className={INPUT_CLASS}
                style={INPUT_STYLE}
              />
            </div>
          ))}
        </div>
        {fieldErrors.labels && (
          <span className="text-xs" style={{ color: "var(--color-danger)" }}>
            {fieldErrors.labels}
          </span>
        )}
      </div>

      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={isPending}
          className="inline-flex items-center justify-center rounded-md bg-sonar-500 px-5 text-base font-medium text-text-on-accent hover:bg-sonar-700 disabled:cursor-not-allowed disabled:opacity-50"
          style={{
            height: "var(--btn-lg-height)",
            transition:
              "background-color var(--duration-fast) var(--ease-out-water)",
          }}
        >
          {isPending
            ? "Salvando…"
            : mode === "create"
              ? "Criar escala"
              : "Salvar"}
        </button>
        <button
          type="button"
          onClick={onCancel}
          disabled={isPending}
          className="text-sm text-text-secondary underline-offset-2 hover:underline disabled:opacity-50"
        >
          Cancelar
        </button>
      </div>
    </form>
  );
}
