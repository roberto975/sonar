"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

import { createCycleDraft } from "../actions";
import type { PreconditionResult } from "../queries";

/**
 * "Criar ciclo" button + precondition gate. When preconditions fail
 * (≤5 colaboradores, no section with ≥2 active questions, no active
 * template), the button is disabled and the issues are listed as
 * linked rows pointing at the CRUDs that fix them — see §6 of the
 * wizard plan and the README on PRODUCT.md §3.10.
 *
 * Client component because the action call is wrapped in useTransition
 * so we can disable the button during the round-trip.
 */
export function PreconditionGate({
  preconditions,
}: {
  preconditions: PreconditionResult;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function onClick() {
    setError(null);
    startTransition(async () => {
      const result = await createCycleDraft();
      if (!result.ok) {
        setError(result.error);
        return;
      }
      if (result.redirectTo) {
        router.push(result.redirectTo);
      } else {
        router.refresh();
      }
    });
  }

  const disabled = !preconditions.ok || pending;

  return (
    <div className="flex flex-col items-end gap-2">
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        title={
          preconditions.ok
            ? undefined
            : "Cadastre os itens listados abaixo antes de criar um ciclo."
        }
        className="rounded-[var(--radius-md)] bg-sonar-500 px-4 py-2 text-sm font-medium text-text-on-accent hover:bg-sonar-700 disabled:cursor-not-allowed disabled:opacity-50"
        style={{
          transition:
            "background-color var(--duration-fast) var(--ease-out-water)",
        }}
      >
        {pending ? "Criando…" : "Criar ciclo"}
      </button>
      {error && (
        <p className="text-xs" style={{ color: "var(--color-danger)" }}>
          {error}
        </p>
      )}
    </div>
  );
}

/** The "what's missing" panel shown above the listagem when
 *  preconditions fail. Anchors point to the CRUDs that resolve each
 *  issue — clicking a row drops the admin straight into the fix
 *  path. */
export function PreconditionProblems({
  preconditions,
}: {
  preconditions: PreconditionResult;
}) {
  if (preconditions.ok) return null;

  const items: { message: string; href?: string }[] = [];
  if (preconditions.evaluateeCount <= 5) {
    items.push({
      message: `Cadastre mais colaboradores (atualmente ${preconditions.evaluateeCount}; mínimo de 6).`,
      href: "/admin/colaboradores",
    });
  }
  if (preconditions.validSectionCount < 1) {
    items.push({
      message: "Cadastre pelo menos uma seção com 2 ou mais perguntas ativas.",
      href: "/admin/sections",
    });
  }
  if (preconditions.activeTemplateCount < 1) {
    items.push({
      message: "Crie pelo menos um modelo ativo.",
      href: "/admin/modelos",
    });
  }

  return (
    <div
      role="alert"
      className="rounded-[var(--radius-lg)] border px-5 py-4 text-sm"
      style={{
        background: "color-mix(in oklab, var(--color-warning) 10%, transparent)",
        borderColor:
          "color-mix(in oklab, var(--color-warning) 30%, transparent)",
        color: "var(--text-primary)",
      }}
    >
      <p className="mb-2 font-medium">
        Antes de criar um ciclo, resolva:
      </p>
      <ul className="flex flex-col gap-1">
        {items.map((item) => (
          <li key={item.message}>
            {item.href ? (
              <Link
                href={item.href}
                className="underline underline-offset-2 hover:text-sonar-500"
              >
                {item.message}
              </Link>
            ) : (
              item.message
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
