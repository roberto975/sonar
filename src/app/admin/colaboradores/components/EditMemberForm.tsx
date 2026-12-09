"use client";

import { useState, useTransition } from "react";

import { updateMember } from "../actions";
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

const EMAIL_LOCKED_HINT =
  "O e-mail é o login da pessoa e não pode ser alterado aqui. Se estiver errado, desative este cadastro e crie outro, ou fale com o suporte do Sonar.";
const ADMIN_NAME_LOCKED_HINT =
  "Dados de administradores são alterados pelo suporte do Sonar. Aqui você define cargo e líder direto.";

/**
 * Edit form (name, e-mail, job title, direct leader), rendered inside the shared <Modal>
 * (COMMIT 4). Same client form-action pattern as CreateMemberForm:
 * reads updateMember's ActionResult, bubbles success up (parent closes
 * + flashes), paints inline errors on failure. Hidden `id` matches the
 * field updateMember reads; `defaultValue` pre-fills from the row the
 * list already has — no separate fetch needed.
 *
 * Locked fields (decision 09/12/2026, enforced by updateMember): a company
 * admin never changes an e-mail, and edits only job title and direct
 * leader of another admin. A locked field is shown read-only (still
 * submitted, so the server sees it unchanged) with the reason below it.
 */
export function EditMemberForm({
  id,
  defaultName,
  defaultEmail,
  defaultJobTitle,
  defaultLeaderId,
  leaderOptions,
  emailLocked,
  nameLocked,
  onCancel,
  onSuccess,
}: {
  id: string;
  defaultName: string;
  defaultEmail: string;
  defaultJobTitle: string | null;
  defaultLeaderId: string | null;
  /** Without the person themself. */
  leaderOptions: LeaderOption[];
  /** The actor is not the super_admin. */
  emailLocked: boolean;
  /** The row is an admin and the actor is not the super_admin. */
  nameLocked: boolean;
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
        defaultValue={defaultName}
        disabled={isPending}
        readOnly={nameLocked}
        hint={nameLocked ? ADMIN_NAME_LOCKED_HINT : undefined}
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
        readOnly={emailLocked}
        hint={emailLocked ? EMAIL_LOCKED_HINT : undefined}
        error={fieldErrors.email}
      />
      <JobFields
        defaultJobTitle={defaultJobTitle ?? ""}
        defaultLeaderId={defaultLeaderId ?? ""}
        leaderOptions={leaderOptions}
        disabled={isPending}
        fieldErrors={fieldErrors}
        inputClassName={INPUT_CLASS}
        inputStyle={INPUT_STYLE}
      />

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
  name,
  type,
  autoComplete,
  maxLength,
  defaultValue,
  disabled,
  readOnly = false,
  hint,
  error,
}: {
  label: string;
  name: string;
  type: string;
  autoComplete: string;
  maxLength: number;
  defaultValue: string;
  disabled: boolean;
  /** Shown but not editable; unlike `disabled`, still submitted. */
  readOnly?: boolean;
  hint?: string;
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
        defaultValue={defaultValue}
        disabled={disabled}
        readOnly={readOnly}
        className={
          readOnly
            ? `${INPUT_CLASS} cursor-not-allowed bg-surface-shallow text-text-secondary`
            : INPUT_CLASS
        }
        style={INPUT_STYLE}
      />
      {hint && <span className="text-xs text-text-tertiary">{hint}</span>}
      {error && (
        <span className="text-xs" style={{ color: "var(--color-danger)" }}>
          {error}
        </span>
      )}
    </div>
  );
}
