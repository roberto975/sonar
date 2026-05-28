"use client";

import { useState, useTransition } from "react";

import { updateTemplate } from "../actions";
import type { AvailableSection } from "../queries";
import type { SectionPickerEntry } from "../schema";
import {
  SectionPicker,
  type SectionPickerSection,
} from "./SectionPicker";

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
 * Edit form for Modelos. Same client form-action pattern as the create
 * form; the parent passes the model's id + current state. preloaded
 * sections cover the edge case where a Seção currently in the model
 * was deactivated after the model was built — the picker still shows
 * it (with a "Desativada" badge) so the admin can choose to keep or
 * drop the reference.
 */
export function EditTemplateForm({
  id,
  defaultName,
  defaultDescription,
  defaultSections,
  availableSections,
  preloadedSections,
  onCancel,
  onSuccess,
}: {
  id: string;
  defaultName: string;
  defaultDescription: string;
  defaultSections: SectionPickerEntry[];
  availableSections: AvailableSection[];
  preloadedSections: SectionPickerSection[];
  onCancel: () => void;
  onSuccess: () => void;
}) {
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [sections, setSections] = useState<SectionPickerEntry[]>(
    defaultSections,
  );

  function handleSubmit(formData: FormData) {
    setError(null);
    setFieldErrors({});
    formData.set("sectionsJson", JSON.stringify(sections));
    startTransition(async () => {
      const result = await updateTemplate(formData);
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
      <input type="hidden" name="id" value={id} />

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

      <Field label="Nome" error={fieldErrors.name}>
        <input
          name="name"
          type="text"
          required
          autoComplete="off"
          maxLength={100}
          defaultValue={defaultName}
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
          defaultValue={defaultDescription}
          disabled={isPending}
          className={INPUT_CLASS}
          style={INPUT_STYLE}
        />
      </Field>

      <div className="flex flex-col gap-1.5">
        <SectionPicker
          availableSections={availableSections}
          preloadedSections={preloadedSections}
          initial={defaultSections}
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
          {isPending ? "Salvando…" : "Salvar alterações"}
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
