"use client";

import { useState, useTransition } from "react";

import { updateMember } from "../actions";

const INPUT_CLASS =
  "w-full rounded-md border border-border-strong bg-surface-card text-text-primary focus:border-sonar-500 focus:outline-none focus:shadow-[0_0_0_3px_color-mix(in_oklab,var(--sonar-500)_18%,transparent)]";

const INPUT_STYLE: React.CSSProperties = {
  fontSize: "var(--text-base)",
  paddingTop: "var(--input-py)",
  paddingBottom: "var(--input-py)",
  paddingLeft: "var(--input-px)",
  paddingRight: "var(--input-px)",
  transition:
    "border-color var(--duration-fast) var(--ease-out-water), box-shadow var(--duration-fast) var(--ease-out-water)",
};

/**
 * Edit form (name/email only), rendered inside the shared <Modal>
 * (COMMIT 4). Same client form-action pattern as CreateMemberForm:
 * reads updateMember's ActionResult, bubbles success up (parent closes
 * + flashes), paints inline errors on failure. Hidden `id` matches the
 * field updateMember reads; `defaultValue` pre-fills from the row the
 * list already has — no separate fetch needed.
 */
export function EditMemberForm({
  id,
  defaultName,
  defaultEmail,
  onCancel,
  onSuccess,
}: {
  id: string;
  defaultName: string;
  defaultEmail: string;
  onCancel: () => void;
  onSuccess: () => void;
}) {
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  function handleSubmit(formData: FormData) {
    setError(null);
    setFieldErrors({});
    startTransition(async () => {
      const result = await updateMember(formData);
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

      <Field
        label="Nome"
        name="name"
        type="text"
        autoComplete="name"
        maxLength={255}
        defaultValue={defaultName}
        disabled={isPending}
        error={fieldErrors.name}
      />
      <Field
        label="E-mail"
        name="email"
        type="email"
        autoComplete="email"
        maxLength={320}
        defaultValue={defaultEmail}
        disabled={isPending}
        error={fieldErrors.email}
      />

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
          {isPending ? "Salvando…" : "Salvar alterações"}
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

function Field({
  label,
  name,
  type,
  autoComplete,
  maxLength,
  defaultValue,
  disabled,
  error,
}: {
  label: string;
  name: string;
  type: string;
  autoComplete: string;
  maxLength: number;
  defaultValue: string;
  disabled: boolean;
  error?: string;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label
        htmlFor={name}
        className="font-medium text-text-primary"
        style={{ fontSize: "var(--text-sm)" }}
      >
        {label}
      </label>
      <input
        id={name}
        name={name}
        type={type}
        required
        autoComplete={autoComplete}
        maxLength={maxLength}
        defaultValue={defaultValue}
        disabled={disabled}
        className={INPUT_CLASS}
        style={INPUT_STYLE}
      />
      {error && (
        <span
          style={{ fontSize: "var(--text-xs)", color: "var(--color-danger)" }}
        >
          {error}
        </span>
      )}
    </div>
  );
}
