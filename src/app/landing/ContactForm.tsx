"use client";

import { useActionState } from "react";

import { submitLandingIntent, type LandingIntentState } from "./actions";

/**
 * Landing contact form ("Quero na minha empresa"). Mirrors the
 * OnboardingContent form pattern: useActionState arity-3 for
 * isPending, the same input classes/tokens, field errors under each
 * input. On success the whole card swaps to a confirmation panel —
 * the visitor's job here is done.
 *
 * The "website" input is a honeypot: visually removed, aria-hidden,
 * tabIndex -1. Humans never see or reach it; bots that fill every
 * field get a silent fake success (see actions.ts).
 */

const INITIAL: LandingIntentState = {};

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

export function ContactForm() {
  const [state, formAction, isPending] = useActionState(
    submitLandingIntent,
    INITIAL,
  );

  if (state.ok) {
    return (
      <div className="flex flex-col items-center gap-3 py-10 text-center">
        <span
          aria-hidden="true"
          className="grid h-12 w-12 place-items-center rounded-full"
          style={{
            background:
              "color-mix(in oklab, var(--color-success) 14%, transparent)",
            color: "var(--color-success)",
          }}
        >
          <svg
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M20 6 9 17l-5-5" />
          </svg>
        </span>
        <h3 className="text-lg font-semibold text-text-primary">
          Recebemos o seu interesse
        </h3>
        <p className="max-w-sm text-sm text-text-secondary">
          Obrigado! Vamos retornar no e-mail informado pra entender o
          contexto da sua empresa e os próximos passos.
        </p>
      </div>
    );
  }

  return (
    <form action={formAction} className="flex flex-col gap-5">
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

      {/* Honeypot — offscreen, never announced, never tabbable. */}
      <div
        aria-hidden="true"
        style={{ position: "absolute", left: "-9999px", width: 1, height: 1, overflow: "hidden" }}
      >
        <label>
          Não preencha este campo
          <input type="text" name="website" tabIndex={-1} autoComplete="off" />
        </label>
      </div>

      <Field label="Nome da empresa" error={state.fieldErrors?.companyName}>
        <input
          name="companyName"
          type="text"
          required
          maxLength={100}
          disabled={isPending}
          autoComplete="organization"
          className={INPUT_CLASS}
          style={INPUT_STYLE}
        />
      </Field>

      <Field
        label="Quantidade de funcionários"
        error={state.fieldErrors?.employeeCount}
      >
        <input
          name="employeeCount"
          type="number"
          required
          min={1}
          max={100000}
          step={1}
          disabled={isPending}
          inputMode="numeric"
          className={INPUT_CLASS}
          style={INPUT_STYLE}
        />
      </Field>

      <Field label="Responsável" error={state.fieldErrors?.responsibleName}>
        <input
          name="responsibleName"
          type="text"
          required
          maxLength={100}
          disabled={isPending}
          autoComplete="name"
          className={INPUT_CLASS}
          style={INPUT_STYLE}
        />
      </Field>

      <Field
        label="E-mail do responsável"
        error={state.fieldErrors?.responsibleEmail}
      >
        <input
          name="responsibleEmail"
          type="email"
          required
          maxLength={200}
          disabled={isPending}
          autoComplete="email"
          className={INPUT_CLASS}
          style={INPUT_STYLE}
        />
      </Field>

      <button
        type="submit"
        disabled={isPending}
        className="inline-flex w-full items-center justify-center rounded-md bg-sonar-500 px-5 text-base font-medium text-text-on-accent hover:bg-sonar-700 disabled:cursor-progress disabled:opacity-60"
        style={{
          height: "var(--btn-lg-height)",
          transition:
            "background-color var(--duration-fast) var(--ease-out-water)",
        }}
      >
        {isPending ? "Enviando…" : "Enviar"}
      </button>

      <p className="text-center text-xs text-text-tertiary">
        Usamos esses dados só pra retornar o contato. Nada de lista de
        marketing.
      </p>
    </form>
  );
}

function Field({
  label,
  error,
  children,
}: {
  label: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-sm font-medium text-text-primary">{label}</span>
      {children}
      {error && (
        <span className="text-xs" style={{ color: "var(--color-warning)" }}>
          {error}
        </span>
      )}
    </label>
  );
}
