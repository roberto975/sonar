"use client";

import { useState, useTransition } from "react";

import { createCategory, updateCategory } from "../actions";
import type { CategoryRow } from "../queries";

/**
 * Create/edit form rendered inside the shared <Modal>. Styling mirrors
 * CreateMemberForm exactly (token-driven INPUT_CLASS/INPUT_STYLE — no
 * `.input` class exists in globals.css).
 *
 * Submits via a client form-action that calls the server action and
 * reads the ActionResult: on success it bubbles up (the parent closes
 * the modal + flashes); on failure it paints inline field errors and
 * keeps the modal open. (The action does NOT redirect — a redirect
 * can't close a client-state modal, so the client owns the close.)
 *
 * System rows: display_name stays editable, slug + hierarchy_level
 * render disabled (product-locked); the action ignores them for system
 * rows regardless.
 */

const INPUT_CLASS =
  "w-full rounded-md border border-border-strong bg-surface-card text-text-primary focus:border-sonar-500 focus:outline-none focus:shadow-[0_0_0_3px_color-mix(in_oklab,var(--sonar-500)_18%,transparent)] disabled:cursor-not-allowed disabled:bg-neutral-100 disabled:text-text-tertiary";

const INPUT_STYLE: React.CSSProperties = {
  fontSize: "var(--text-base)",
  paddingTop: "var(--input-py)",
  paddingBottom: "var(--input-py)",
  paddingLeft: "var(--input-px)",
  paddingRight: "var(--input-px)",
  transition:
    "border-color var(--duration-fast) var(--ease-out-water), box-shadow var(--duration-fast) var(--ease-out-water)",
};

/** Client-side slug suggestion (the server re-validates). Lowercases,
 *  strips accents, non-alphanumerics → underscore. */
function suggestSlug(displayName: string): string {
  return displayName
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 50);
}

export function CategoryForm({
  mode,
  row,
  isSuperAdmin,
  companies,
  defaultCompanyId,
  onCancel,
  onSuccess,
}: {
  mode: "create" | "edit";
  row: CategoryRow | null;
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
  const isSystem = isEdit && row.isSystem;
  const lockSlugLevel = isSystem;

  const [displayName, setDisplayName] = useState(isEdit ? row.displayName : "");
  const [slug, setSlug] = useState(isEdit ? row.slug : "");
  const [slugTouched, setSlugTouched] = useState(isEdit);
  const [hierarchyLevel, setHierarchyLevel] = useState(
    isEdit ? String(row.hierarchyLevel) : "",
  );

  function onDisplayNameChange(value: string) {
    setDisplayName(value);
    if (mode === "create" && !slugTouched) setSlug(suggestSlug(value));
  }

  function handleSubmit(formData: FormData) {
    setError(null);
    setFieldErrors({});
    startTransition(async () => {
      const result =
        mode === "create"
          ? await createCategory(formData)
          : await updateCategory(formData);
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
          className="rounded-md border px-4 py-3"
          style={{
            background:
              "color-mix(in oklab, var(--color-danger) 14%, transparent)",
            borderColor:
              "color-mix(in oklab, var(--color-danger) 30%, transparent)",
            color: "var(--color-danger)",
            fontSize: "var(--text-sm)",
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
            className="font-medium text-text-primary"
            style={{ fontSize: "var(--text-sm)" }}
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
            <span style={{ fontSize: "var(--text-xs)", color: "var(--color-danger)" }}>
              {fieldErrors.companyId}
            </span>
          )}
        </div>
      )}

      <div className="flex flex-col gap-1.5">
        <label
          htmlFor="displayName"
          className="font-medium text-text-primary"
          style={{ fontSize: "var(--text-sm)" }}
        >
          Nome de exibição
        </label>
        <input
          id="displayName"
          name="displayName"
          type="text"
          required
          autoComplete="off"
          maxLength={50}
          value={displayName}
          onChange={(e) => onDisplayNameChange(e.target.value)}
          disabled={isPending}
          className={INPUT_CLASS}
          style={INPUT_STYLE}
        />
        {fieldErrors.displayName && (
          <span style={{ fontSize: "var(--text-xs)", color: "var(--color-danger)" }}>
            {fieldErrors.displayName}
          </span>
        )}
      </div>

      <div className="flex flex-col gap-1.5">
        <label
          htmlFor="slug"
          className="font-medium text-text-primary"
          style={{ fontSize: "var(--text-sm)" }}
        >
          Identificador (slug)
        </label>
        <input
          id="slug"
          name="slug"
          type="text"
          required={!lockSlugLevel}
          autoComplete="off"
          maxLength={50}
          value={slug}
          onChange={(e) => {
            setSlugTouched(true);
            setSlug(e.target.value);
          }}
          disabled={isPending || lockSlugLevel}
          className={INPUT_CLASS}
          style={{ ...INPUT_STYLE, fontFamily: "var(--font-mono)" }}
        />
        <span style={{ fontSize: "var(--text-xs)", color: "var(--text-tertiary)" }}>
          {lockSlugLevel
            ? "Identificador fixo em categorias padrão."
            : "Letras minúsculas, números e _. Estável — usado internamente."}
        </span>
        {fieldErrors.slug && (
          <span style={{ fontSize: "var(--text-xs)", color: "var(--color-danger)" }}>
            {fieldErrors.slug}
          </span>
        )}
      </div>

      <div className="flex flex-col gap-1.5">
        <label
          htmlFor="hierarchyLevel"
          className="font-medium text-text-primary"
          style={{ fontSize: "var(--text-sm)" }}
        >
          Nível hierárquico
        </label>
        <input
          id="hierarchyLevel"
          name="hierarchyLevel"
          type="number"
          inputMode="numeric"
          min={0}
          max={100}
          step={1}
          required={!lockSlugLevel}
          value={hierarchyLevel}
          onChange={(e) => setHierarchyLevel(e.target.value)}
          disabled={isPending || lockSlugLevel}
          className={INPUT_CLASS}
          style={INPUT_STYLE}
        />
        <span style={{ fontSize: "var(--text-xs)", color: "var(--text-tertiary)" }}>
          {lockSlugLevel
            ? "Nível fixo em categorias padrão."
            : "Self = 0, Pares = 5, Líderes = 10, Gestores = 15. Use valores intermediários para inserir entre os padrões."}
        </span>
        {fieldErrors.hierarchyLevel && (
          <span style={{ fontSize: "var(--text-xs)", color: "var(--color-danger)" }}>
            {fieldErrors.hierarchyLevel}
          </span>
        )}
      </div>

      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={isPending}
          className="inline-flex items-center justify-center rounded-md bg-sonar-500 px-5 font-medium text-text-on-accent hover:bg-sonar-700 disabled:cursor-not-allowed disabled:opacity-50"
          style={{
            height: "var(--btn-lg-height)",
            fontSize: "var(--text-base)",
            transition:
              "background-color var(--duration-fast) var(--ease-out-water)",
          }}
        >
          {isPending
            ? "Salvando…"
            : mode === "create"
              ? "Criar categoria"
              : "Salvar"}
        </button>
        <button
          type="button"
          onClick={onCancel}
          disabled={isPending}
          className="text-text-secondary underline-offset-2 hover:underline disabled:opacity-50"
          style={{ fontSize: "var(--text-sm)" }}
        >
          Cancelar
        </button>
      </div>
    </form>
  );
}
