"use client";

import Link from "next/link";
import { useState } from "react";

import { formatDateBRT } from "@/lib/dates";
import { introDeclaration } from "@/lib/evaluations/intro";

import type { AssignmentForResponse } from "../queries";

/**
 * Sonar — the introduction that opens every evaluation (board request
 * 14/12/2026).
 *
 * Shown before the questions: who is being evaluated, their job title (the
 * one frozen in the cycle, M0040), the evaluated period and the cycle's
 * purpose, in large type. The questions open only after the respondent
 * ticks the declaration.
 *
 * The tick is screen state and nothing else (src/lib/evaluations/intro.ts):
 * reloading the page brings the introduction back, the same way it discards
 * unsent answers.
 */
export function EvaluationIntro({
  assignment,
  onStart,
}: {
  assignment: AssignmentForResponse;
  onStart: () => void;
}) {
  const [declared, setDeclared] = useState(false);

  const purpose = assignment.cyclePurpose?.trim() || null;
  const totalQuestions = assignment.sections.reduce(
    (sum, section) => sum + section.questions.length,
    0,
  );

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 px-6 py-8">
      <header className="flex flex-col gap-1">
        <span className="text-xs uppercase tracking-wide text-text-tertiary">
          {assignment.cycleName} · {assignment.roleName}
        </span>
        <h1 className="text-2xl font-bold text-text-primary">
          Antes de começar
        </h1>
        <p className="text-sm text-text-secondary">
          Leia quem você avalia, sobre qual período e para quê. As perguntas
          abrem depois da sua declaração, no fim desta página.
        </p>
      </header>

      <section className="grid grid-cols-1 gap-5 rounded-[var(--radius-lg)] border border-border-default bg-surface-card px-5 py-5 sm:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="text-xs uppercase tracking-wide text-text-tertiary">
            {assignment.isSelf ? "Esta é a sua autoavaliação" : "Você vai avaliar"}
          </span>
          <span className="break-words text-2xl font-bold leading-tight text-text-primary">
            {assignment.evaluateeName}
          </span>
          {assignment.evaluateeJobTitle && (
            <span className="break-words text-base font-semibold text-text-primary">
              {assignment.evaluateeJobTitle}
            </span>
          )}
          {!assignment.isSelf && (
            <span className="break-all text-sm text-text-secondary">
              {assignment.evaluateeEmail}
            </span>
          )}
        </div>

        <div className="flex flex-col gap-0.5">
          <span className="text-xs uppercase tracking-wide text-text-tertiary">
            Período avaliado
          </span>
          <span className="text-2xl font-bold leading-tight text-text-primary">
            {formatDateBRT(assignment.evaluationPeriodStart)} a{" "}
            {formatDateBRT(assignment.evaluationPeriodEnd)}
          </span>
          <span className="text-sm text-text-secondary">
            Responda pensando só no que aconteceu neste período.
          </span>
        </div>
      </section>

      {purpose && (
        <section className="flex flex-col gap-2 rounded-[var(--radius-lg)] border border-border-default border-l-4 border-l-sonar-500 bg-surface-card px-5 py-5">
          <h2 className="text-xs uppercase tracking-wide text-text-tertiary">
            Propósito desta avaliação
          </h2>
          <p className="whitespace-pre-line break-words text-xl font-bold leading-snug text-text-primary sm:text-2xl">
            {purpose}
          </p>
        </section>
      )}

      <p className="text-sm text-text-secondary">
        São{" "}
        <strong className="text-text-primary">
          {totalQuestions} {totalQuestions === 1 ? "pergunta" : "perguntas"}
        </strong>
        , para responder de uma só vez: não dá para salvar e continuar depois.
        {assignment.sectionComments === "required" &&
          " Cada seção termina com um comentário obrigatório sobre a seção."}{" "}
        Prazo: até{" "}
        <strong className="text-text-primary">
          {formatDateBRT(assignment.responseWindowEnd)}
        </strong>
        .
      </p>

      <div className="flex flex-col gap-4 border-t border-border-subtle pt-5">
        <label className="flex cursor-pointer items-start gap-3 text-sm">
          <input
            type="checkbox"
            checked={declared}
            onChange={(event) => setDeclared(event.target.checked)}
            className="mt-0.5 h-4 w-4 shrink-0 accent-sonar-500"
          />
          <span className="flex flex-col gap-0.5">
            <span className="font-medium text-text-primary">
              {introDeclaration(purpose !== null)}
            </span>
            <span className="text-xs text-text-tertiary">
              A declaração vale só para esta tela: não é gravada.
            </span>
          </span>
        </label>

        <div className="flex items-center justify-between gap-3">
          <Link
            href="/dashboard"
            className="rounded-[var(--radius-md)] border border-border-default px-4 py-2 text-sm font-medium text-text-secondary hover:text-text-primary"
          >
            ← Voltar
          </Link>
          <button
            type="button"
            onClick={onStart}
            disabled={!declared}
            className="rounded-[var(--radius-md)] bg-sonar-500 px-5 py-2.5 text-sm font-medium text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Iniciar avaliação
          </button>
        </div>
      </div>
    </div>
  );
}
