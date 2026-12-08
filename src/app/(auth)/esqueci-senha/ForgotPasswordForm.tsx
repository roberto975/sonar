"use client";

import Link from "next/link";
import { useActionState } from "react";

import { INPUT_CLASS, INPUT_STYLE } from "../SetPasswordForm";
import {
  type ForgotPasswordState,
  requestPasswordResetAction,
} from "./actions";

/**
 * "Esqueci minha senha" form. After a submit the card shows the same
 * confirmation for every e-mail, existing or not (the server never tells).
 */

const INITIAL: ForgotPasswordState = {};

export function ForgotPasswordForm() {
  const [state, formAction, isPending] = useActionState(
    requestPasswordResetAction,
    INITIAL,
  );

  if (state.sent) {
    return (
      <div className="flex flex-col gap-4" role="status">
        <h2 className="text-lg font-semibold text-text-primary">
          Confira o seu e-mail
        </h2>
        <p className="text-sm text-text-secondary">
          Se houver uma conta ativa com esse e-mail, enviamos um link para
          redefinir a senha. Ele vale por 1 hora e só pode ser usado uma vez.
          Se você ainda não tinha criado a sua senha, o e-mail traz o link
          para criá-la.
        </p>
        <p className="text-sm text-text-secondary">
          Não chegou em alguns minutos? Confira a caixa de spam ou peça de
          novo: o link mais recente substitui os anteriores.
        </p>
        <Link
          href="/login"
          className="text-sm font-medium text-sonar-700 underline underline-offset-2"
        >
          Voltar para o login
        </Link>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {state.error && (
        <div
          role="alert"
          className="rounded-md border px-4 py-3 text-sm"
          style={{
            background:
              "color-mix(in oklab, var(--color-warning) 14%, transparent)",
            borderColor:
              "color-mix(in oklab, var(--color-warning) 30%, transparent)",
            color: "var(--color-warning)",
          }}
        >
          {state.error}
        </div>
      )}

      <div>
        <h2 className="text-lg font-semibold text-text-primary">
          Esqueci minha senha
        </h2>
        <p className="mt-1 text-sm text-text-secondary">
          Informe o e-mail da sua conta. Enviaremos um link para você criar
          uma senha nova.
        </p>
      </div>

      <form action={formAction} className="flex flex-col gap-5">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="email" className="text-sm font-medium text-text-primary">
            E-mail
          </label>
          <input
            id="email"
            type="email"
            name="email"
            required
            autoComplete="email"
            disabled={isPending}
            className={INPUT_CLASS}
            style={INPUT_STYLE}
          />
        </div>

        <button
          type="submit"
          disabled={isPending}
          className="inline-flex w-full items-center justify-center rounded-md bg-sonar-500 px-5 text-base font-medium text-text-on-accent hover:bg-sonar-700 disabled:cursor-not-allowed disabled:opacity-50"
          style={{
            height: "var(--btn-lg-height)",
            transition:
              "background-color var(--duration-fast) var(--ease-out-water)",
          }}
        >
          {isPending ? "Enviando…" : "Enviar link"}
        </button>
      </form>

      <Link
        href="/login"
        className="text-sm font-medium text-sonar-700 underline underline-offset-2"
      >
        Voltar para o login
      </Link>
    </div>
  );
}
