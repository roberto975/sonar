"use client";

import { useActionState } from "react";

import {
  MAX_PASSWORD_BYTES,
  MIN_PASSWORD_LENGTH,
} from "@/lib/auth/password-policy";

import { changePasswordAction, type ChangePasswordState } from "./actions";

/**
 * Change-password form (/configuracoes "Conta"). Mirrors the onboarding
 * set-password UX: length-over-composition policy hints, byte-aware max,
 * inline field errors from the server action (the source of truth —
 * client-side hints only). Inputs are uncontrolled on purpose: React 19
 * resets them after a successful action, which doubles as "clear the
 * password fields after success".
 */

const INITIAL: ChangePasswordState = {};

export function ChangePasswordForm() {
  const [state, formAction, pending] = useActionState(
    changePasswordAction,
    INITIAL,
  );

  return (
    <form action={formAction} className="flex max-w-md flex-col gap-4">
      {state.success && (
        <p
          role="status"
          className="rounded-[var(--radius-md)] border px-4 py-3 text-sm"
          style={{
            background:
              "color-mix(in oklab, var(--color-success) 14%, transparent)",
            borderColor:
              "color-mix(in oklab, var(--color-success) 30%, transparent)",
            color: "var(--color-success)",
          }}
        >
          Senha alterada com sucesso.
        </p>
      )}
      {state.error && (
        <p
          role="alert"
          className="rounded-[var(--radius-md)] border px-4 py-3 text-sm"
          style={{
            background:
              "color-mix(in oklab, var(--color-danger) 12%, transparent)",
            borderColor:
              "color-mix(in oklab, var(--color-danger) 30%, transparent)",
            color: "var(--color-danger)",
          }}
        >
          {state.error}
        </p>
      )}

      <Field
        label="Senha atual"
        name="currentPassword"
        autoComplete="current-password"
        error={state.fieldErrors?.currentPassword}
      />
      <Field
        label="Nova senha"
        name="password"
        autoComplete="new-password"
        hint={`Mínimo de ${MIN_PASSWORD_LENGTH} caracteres (máx. ${MAX_PASSWORD_BYTES} bytes). Sem regras de composição — frases longas funcionam bem.`}
        error={state.fieldErrors?.password}
      />
      <Field
        label="Confirmar nova senha"
        name="confirmation"
        autoComplete="new-password"
        error={state.fieldErrors?.confirmation}
      />

      <button
        type="submit"
        disabled={pending}
        className="self-start rounded-[var(--radius-md)] px-4 py-2 text-sm font-medium transition-opacity disabled:opacity-60"
        style={{ background: "var(--sonar-500)", color: "var(--neutral-0)" }}
      >
        {pending ? "Alterando…" : "Alterar senha"}
      </button>
    </form>
  );
}

function Field({
  label,
  name,
  autoComplete,
  hint,
  error,
}: {
  label: string;
  name: string;
  autoComplete: string;
  hint?: string;
  error?: string;
}) {
  const errorId = `${name}-error`;
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-sm font-medium text-text-primary">{label}</span>
      <input
        type="password"
        name={name}
        autoComplete={autoComplete}
        required
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        className="rounded-[var(--radius-md)] border border-border-default bg-surface-card px-3 py-2 text-sm text-text-primary outline-none focus:border-sonar-500"
      />
      {hint && !error && (
        <span className="text-xs text-text-tertiary">{hint}</span>
      )}
      {error && (
        <span id={errorId} className="text-xs" style={{ color: "var(--color-danger)" }}>
          {error}
        </span>
      )}
    </label>
  );
}
