"use client";

import { useActionState, useState } from "react";

import {
  MAX_PASSWORD_BYTES,
  MIN_PASSWORD_LENGTH,
} from "@/lib/auth/password-policy";

import { type ActionState, consumeOnboardingAction } from "./actions";

/**
 * /onboarding form (right-panel content). The split-screen shell
 * (canvas + wordmark + surface-card panel) is inherited from
 * `(auth)/layout.tsx` — exactly like LoginContent. Styling mirrors
 * LoginContent verbatim (token-driven inline styles; no invented
 * classes). `useActionState` arity-3 gives `isPending`; the submit
 * is also disabled by the client-side checks (UX only — the server
 * action re-validates with the same zod schema, source of truth).
 */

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

export function OnboardingContent({ token }: { token: string }) {
  const [state, formAction, isPending] = useActionState(
    consumeOnboardingAction,
    INITIAL,
  );
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");

  // Client mirrors of the server checks (UX only).
  const byteLength = new TextEncoder().encode(password).length;
  const tooShort = password.length > 0 && password.length < MIN_PASSWORD_LENGTH;
  const tooLong = byteLength > MAX_PASSWORD_BYTES;
  const mismatch = confirmation.length > 0 && password !== confirmation;
  const blocked = isPending || tooShort || tooLong || mismatch;

  return (
    <div className="flex flex-col gap-6">
      {state.error && (
        <div
          role="alert"
          className="rounded-md border px-4 py-3"
          style={{
            background:
              "color-mix(in oklab, var(--color-warning) 14%, transparent)",
            borderColor:
              "color-mix(in oklab, var(--color-warning) 30%, transparent)",
            color: "var(--color-warning)",
            fontSize: "var(--text-sm)",
          }}
        >
          {state.error}
        </div>
      )}

      <div>
        <h2
          className="font-semibold text-text-primary"
          style={{ fontSize: "var(--text-lg)" }}
        >
          Definir senha
        </h2>
        <p
          className="mt-1 text-text-secondary"
          style={{ fontSize: "var(--text-sm)" }}
        >
          Crie uma senha para acessar o Sonar. Use pelo menos{" "}
          {MIN_PASSWORD_LENGTH} caracteres.
        </p>
      </div>

      <form action={formAction} className="flex flex-col gap-5">
        <input type="hidden" name="token" value={token} />

        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="password"
            className="font-medium text-text-primary"
            style={{ fontSize: "var(--text-sm)" }}
          >
            Senha
          </label>
          <input
            id="password"
            type="password"
            name="password"
            required
            autoComplete="new-password"
            disabled={isPending}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-describedby="password-help"
            className={INPUT_CLASS}
            style={INPUT_STYLE}
          />
          <p
            id="password-help"
            style={{ fontSize: "var(--text-xs)" }}
            className={tooLong ? "text-[var(--color-warning)]" : "text-text-tertiary"}
          >
            {password.length} / {MIN_PASSWORD_LENGTH} caracteres
            {tooLong &&
              ` — limite ${MAX_PASSWORD_BYTES} bytes (caracteres especiais ocupam mais espaço)`}
          </p>
          {state.fieldErrors?.password && (
            <span
              style={{
                fontSize: "var(--text-xs)",
                color: "var(--color-warning)",
              }}
            >
              {state.fieldErrors.password}
            </span>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="confirmation"
            className="font-medium text-text-primary"
            style={{ fontSize: "var(--text-sm)" }}
          >
            Confirme a senha
          </label>
          <input
            id="confirmation"
            type="password"
            name="confirmation"
            required
            autoComplete="new-password"
            disabled={isPending}
            value={confirmation}
            onChange={(e) => setConfirmation(e.target.value)}
            className={INPUT_CLASS}
            style={INPUT_STYLE}
          />
          {mismatch && (
            <span
              style={{
                fontSize: "var(--text-xs)",
                color: "var(--color-warning)",
              }}
            >
              As senhas não coincidem.
            </span>
          )}
          {state.fieldErrors?.confirmation && !mismatch && (
            <span
              style={{
                fontSize: "var(--text-xs)",
                color: "var(--color-warning)",
              }}
            >
              {state.fieldErrors.confirmation}
            </span>
          )}
        </div>

        <button
          type="submit"
          disabled={blocked}
          className="inline-flex w-full items-center justify-center rounded-md bg-sonar-500 px-5 font-medium text-text-on-accent hover:bg-sonar-700 disabled:cursor-not-allowed disabled:opacity-50"
          style={{
            height: "var(--btn-lg-height)",
            fontSize: "var(--text-base)",
            transition:
              "background-color var(--duration-fast) var(--ease-out-water)",
          }}
        >
          {isPending ? "Definindo senha…" : "Definir senha e continuar"}
        </button>
      </form>
    </div>
  );
}
