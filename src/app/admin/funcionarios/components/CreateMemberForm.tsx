"use client";

import Link from "next/link";
import { useActionState } from "react";

import { createMember } from "../actions";
import type { ActionState } from "../queries";

const INITIAL: ActionState = {};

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
 * Create form. Mirrors LoginContent's token-driven styling (no
 * `.btn`/`.input` classes exist in globals.css — they live only in
 * the showcase). `useActionState` arity-3 gives `isPending` directly
 * — no SubmitButton/useFormStatus dependency.
 *
 * Field names match actions.ts exactly: name, email, companyId. For
 * admin, createMember ignores the hidden companyId and uses the
 * session; it is rendered anyway so super_admin's selected company
 * travels with the form. On success the action redirects (flash +
 * &empresa=); errors come back in `state` (rich inline UI), not the
 * querystring.
 */
export function CreateMemberForm({
  companyId,
  companyName,
  backHref,
}: {
  companyId: string;
  companyName: string | null;
  backHref: string;
}) {
  const [state, formAction, isPending] = useActionState(
    createMember,
    INITIAL,
  );

  return (
    <form action={formAction} className="flex flex-col gap-5">
      <input type="hidden" name="companyId" value={companyId} />

      {companyName && (
        <p
          className="text-text-secondary"
          style={{ fontSize: "var(--text-sm)" }}
        >
          Empresa: <strong className="text-text-primary">{companyName}</strong>
        </p>
      )}

      {state.error && (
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
          {state.error}
        </div>
      )}

      <Field
        label="Nome"
        name="name"
        type="text"
        autoComplete="name"
        maxLength={255}
        error={state.fieldErrors?.name}
      />
      <Field
        label="E-mail"
        name="email"
        type="email"
        autoComplete="email"
        maxLength={320}
        error={state.fieldErrors?.email}
      />

      <p
        className="text-text-tertiary"
        style={{ fontSize: "var(--text-xs)" }}
      >
        O funcionário receberá um e-mail com link para definir a senha e
        concluir o onboarding.
      </p>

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
          {isPending ? "Cadastrando…" : "Cadastrar funcionário"}
        </button>
        <Link
          href={backHref}
          className="text-text-secondary underline-offset-2 hover:underline"
          style={{ fontSize: "var(--text-sm)" }}
        >
          Cancelar
        </Link>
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
  error,
}: {
  label: string;
  name: string;
  type: string;
  autoComplete: string;
  maxLength: number;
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
