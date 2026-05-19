"use client";

import Link from "next/link";
import { useActionState } from "react";

import { updateMember } from "../actions";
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
 * Edit form — name/email only. Same token styling and arity-3
 * `useActionState` as CreateMemberForm. Hidden `id` matches the
 * field name updateMember reads; `defaultValue` pre-fills from the
 * server-loaded member. On success the action redirects (flash +
 * &empresa= derived from the DB row); errors return in `state`.
 */
export function EditMemberForm({
  id,
  defaultName,
  defaultEmail,
  backHref,
}: {
  id: string;
  defaultName: string;
  defaultEmail: string;
  backHref: string;
}) {
  const [state, formAction, isPending] = useActionState(
    updateMember,
    INITIAL,
  );

  return (
    <form action={formAction} className="flex flex-col gap-5">
      <input type="hidden" name="id" value={id} />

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
        defaultValue={defaultName}
        error={state.fieldErrors?.name}
      />
      <Field
        label="E-mail"
        name="email"
        type="email"
        autoComplete="email"
        maxLength={320}
        defaultValue={defaultEmail}
        error={state.fieldErrors?.email}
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
  defaultValue,
  error,
}: {
  label: string;
  name: string;
  type: string;
  autoComplete: string;
  maxLength: number;
  defaultValue: string;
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
