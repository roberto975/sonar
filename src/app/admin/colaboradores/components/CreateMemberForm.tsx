"use client";

import { useState, useTransition } from "react";

import { createMember } from "../actions";
import { JobFields, type LeaderOption } from "./JobFields";

const INPUT_CLASS =
  "w-full rounded-md border border-border-strong bg-surface-card text-base text-text-primary focus:border-sonar-500 focus:outline-none focus:shadow-[0_0_0_3px_color-mix(in_oklab,var(--sonar-500)_18%,transparent)]";

const INPUT_STYLE: React.CSSProperties = {
  paddingTop: "var(--input-py)",
  paddingBottom: "var(--input-py)",
  paddingLeft: "var(--input-px)",
  paddingRight: "var(--input-px)",
  transition:
    "border-color var(--duration-fast) var(--ease-out-water), box-shadow var(--duration-fast) var(--ease-out-water)",
};

/**
 * Create form, rendered inside the shared <Modal> (COMMIT 4 — same
 * pattern as categorias). Token-driven styling unchanged. Submits via
 * a client form-action that reads createMember's ActionResult: on
 * success it bubbles up (the parent closes the modal + flashes); on
 * failure it paints inline errors and keeps the modal open. The
 * action no longer redirects — a redirect can't close a client-state
 * modal.
 *
 * Field names match actions.ts: name, email, companyId. For admin,
 * createMember ignores the hidden companyId and uses the session; it
 * is rendered anyway so super_admin's selected company travels along.
 */
export function CreateMemberForm({
  companyId,
  companyName,
  leaderOptions,
  onCancel,
  onSuccess,
}: {
  companyId: string;
  companyName: string | null;
  leaderOptions: LeaderOption[];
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
      const result = await createMember(formData);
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
      <input type="hidden" name="companyId" value={companyId} />

      {companyName && (
        <p className="text-sm text-text-secondary">
          Empresa: <strong className="text-text-primary">{companyName}</strong>
        </p>
      )}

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

      <Field
        label="Nome"
        name="name"
        type="text"
        autoComplete="name"
        maxLength={255}
        disabled={isPending}
        error={fieldErrors.name}
      />
      <Field
        label="E-mail"
        name="email"
        type="email"
        autoComplete="email"
        maxLength={320}
        disabled={isPending}
        error={fieldErrors.email}
      />
      <JobFields
        defaultJobTitle=""
        defaultLeaderId=""
        leaderOptions={leaderOptions}
        disabled={isPending}
        fieldErrors={fieldErrors}
        inputClassName={INPUT_CLASS}
        inputStyle={INPUT_STYLE}
      />

      <p className="text-xs text-text-tertiary">
        O colaborador receberá um e-mail com link para definir a senha e
        concluir o onboarding.
      </p>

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
          {isPending ? "Cadastrando…" : "Cadastrar colaborador"}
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
  name,
  type,
  autoComplete,
  maxLength,
  disabled,
  error,
}: {
  label: string;
  name: string;
  type: string;
  autoComplete: string;
  maxLength: number;
  disabled: boolean;
  error?: string;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={name} className="text-sm font-medium text-text-primary">
        {label}
      </label>
      <input
        id={name}
        name={name}
        type={type}
        required
        autoComplete={autoComplete}
        maxLength={maxLength}
        disabled={disabled}
        className={INPUT_CLASS}
        style={INPUT_STYLE}
      />
      {error && (
        <span className="text-xs" style={{ color: "var(--color-danger)" }}>
          {error}
        </span>
      )}
    </div>
  );
}
