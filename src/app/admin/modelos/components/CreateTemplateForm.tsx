"use client";

import { useState, useTransition } from "react";

import { createTemplate } from "../actions";
import type { AvailableSection } from "../queries";
import type { SectionPickerEntry } from "../schema";
import { SectionPicker } from "./SectionPicker";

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

/**
 * Create form for Modelos, rendered inside the shared <Modal>. Same
 * client form-action pattern as CreateSectionForm: success bubbles up
 * (parent closes + flashes), failure paints inline errors and keeps
 * the modal open.
 *
 * The section composition is held in local state (SectionPicker emits
 * onChange) and serialized to a single hidden `sectionsJson` field on
 * submit — FormData can't carry an array of objects cleanly.
 */
export function CreateTemplateForm({
  isSuperAdmin,
  companies,
  defaultCompanyId,
  availableSections,
  onCancel,
  onSuccess,
}: {
  isSuperAdmin: boolean;
  companies: { id: string; name: string }[];
  defaultCompanyId: string;
  availableSections: AvailableSection[];
  onCancel: () => void;
  onSuccess: () => void;
}) {
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [sections, setSections] = useState<SectionPickerEntry[]>([]);

  function handleSubmit(formData: FormData) {
    setError(null);
    setFieldErrors({});
    formData.set("sectionsJson", JSON.stringify(sections));
    startTransition(async () => {
      const result = await createTemplate(formData);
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

      {isSuperAdmin && (
        <Field label="Empresa" error={fieldErrors.companyId}>
          <select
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
        </Field>
      )}

      <Field label="Nome" error={fieldErrors.name}>
        <input
          name="name"
          type="text"
          required
          autoComplete="off"
          maxLength={100}
          disabled={isPending}
          className={INPUT_CLASS}
          style={INPUT_STYLE}
        />
      </Field>

      <Field label="Descrição (opcional)" error={fieldErrors.description}>
        <textarea
          name="description"
          rows={3}
          maxLength={500}
          disabled={isPending}
          className={INPUT_CLASS}
          style={INPUT_STYLE}
        />
      </Field>

      <div className="flex flex-col gap-1.5">
        <SectionPicker
          availableSections={availableSections}
          onChange={setSections}
          disabled={isPending}
        />
        {fieldErrors.sections && (
          <span
            className="text-xs"
            style={{ color: "var(--color-danger)" }}
          >
            {fieldErrors.sections}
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
            transition:
              "background-color var(--duration-fast) var(--ease-out-water)",
          }}
        >
          {isPending ? "Criando…" : "Criar Modelo"}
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

function Field({
  label,
  error,
  hint,
  children,
}: {
  label: string;
  error?: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label className="text-sm font-medium text-text-primary">{label}</label>
      {children}
      {hint && <span className="text-xs text-text-tertiary">{hint}</span>}
      {error && (
        <span className="text-xs" style={{ color: "var(--color-danger)" }}>
          {error}
        </span>
      )}
    </div>
  );
}
