"use client";

import { useState, useTransition } from "react";
import Link from "next/link";

import { Likert } from "@/components/ui/Likert";
import { addDaysYmd, toDateInputBRT } from "@/lib/dates";
import { defaultReleaseYmd } from "@/lib/reports/release";

import { updateCycleStep1 } from "../actions";
import type { AvailableScaleRow } from "../queries";
import { DatePicker } from "./DatePicker";
import type { WizardCycle } from "./WizardShell";

// Stored instants are BRT-anchored (src/lib/dates.ts); render the picker's
// calendar day in BRT too, or a next-day-midnight end would slice to the
// wrong day.
function toDateInput(iso: string) {
  return toDateInputBRT(new Date(iso));
}

function todayYMD(): string {
  return toDateInputBRT(new Date());
}

/** The evaluated period is retrospective by definition (you reflect on
 *  work that already happened — PRODUCT.md §3.10), so its pickers cap at
 *  YESTERDAY (smoke-test finding 2026-06-12), mirroring how the response
 *  window caps at today-or-later in the opposite direction. */
function yesterdayYMD(): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - 1);
  return toDateInputBRT(d);
}

/**
 * Tela 1 — nome, descrição, datas e toggles. Submits to
 * `updateCycleStep1`; on success the shell navigates to Tela 2.
 *
 * `commentsRequired=true` shows a risk banner linking to
 * docs/COMMENTS_RISK.md per the wizard plan — comments are the
 * single biggest place an evaluator can betray themselves stylometrically,
 * so the UX has to surface that tradeoff at the moment the choice
 * is made.
 */
export function Step1Basics({
  cycle,
  availableScales,
  onAdvance,
}: {
  cycle: WizardCycle;
  availableScales: AvailableScaleRow[];
  onAdvance: (nextStep: number) => void;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [commentsRequired, setCommentsRequired] = useState(
    cycle.commentsRequired,
  );
  // Draft-time scale pick. A brand-new draft has scale_id=null
  // (createCycleDraft doesn't set it), so default to the company's system
  // "Concordância" (the historical default), then any system scale, then the
  // first available. The cycle freezes the chosen labels at activation.
  const [scaleId, setScaleId] = useState(
    cycle.scaleId ??
      availableScales.find((s) => s.isSystem && s.name === "Concordância")?.id ??
      availableScales[0]?.id ??
      "",
  );
  const selectedScale = availableScales.find((s) => s.id === scaleId);

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    form.set("cycleId", cycle.id);
    setError(null);
    setFieldErrors({});
    startTransition(async () => {
      const result = await updateCycleStep1(form);
      if (!result.ok) {
        setError(result.error);
        if (result.fieldErrors) setFieldErrors(result.fieldErrors);
        return;
      }
      onAdvance(result.nextStep ?? 2);
    });
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-5">
      <h2 className="text-lg font-semibold text-text-primary">Dados básicos</h2>

      <div className="rounded-[var(--radius-md)] border border-border-subtle bg-surface-shallow px-4 py-3 text-xs text-text-secondary">
        O Sonar é desenhado para promover o desenvolvimento pessoal. O uso
        administrativo (promoção, remuneração, desligamento) degrada os dados.{" "}
        <Link
          href="/docs/uso-administrativo"
          className="font-medium text-sonar-700 underline underline-offset-2"
        >
          Saiba mais
        </Link>
        .
      </div>

      <Field label="Nome do ciclo" error={fieldErrors.name}>
        <input
          name="name"
          type="text"
          required
          maxLength={100}
          defaultValue={cycle.name}
          className="w-full rounded-[var(--radius-md)] border border-border-default bg-surface-card text-sm text-text-primary"
          style={{ padding: "var(--input-py) var(--input-px)" }}
        />
      </Field>

      <Field
        label="Propósito do ciclo (opcional)"
        error={fieldErrors.description}
        hint="Para que serve este ciclo, em uma ou duas frases. Vai no convite e aparece na tela de avaliação. Ex.: “Apoiar o plano de desenvolvimento individual de 2027.”"
      >
        <textarea
          name="description"
          maxLength={500}
          rows={3}
          defaultValue={cycle.description ?? ""}
          className="w-full rounded-[var(--radius-md)] border border-border-default bg-surface-card text-sm text-text-primary"
          style={{ padding: "var(--input-py) var(--input-px)" }}
        />
      </Field>

      <fieldset className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-medium text-text-primary">
          Período avaliado
        </legend>
        <Field
          label="Início"
          error={fieldErrors.evaluationPeriodStart}
        >
          <DatePicker
            name="evaluationPeriodStart"
            required
            defaultValue={toDateInput(cycle.evaluationPeriodStart)}
            max={yesterdayYMD()}
            ariaLabel="Início do período avaliado"
          />
        </Field>
        <Field label="Fim" error={fieldErrors.evaluationPeriodEnd}>
          <DatePicker
            name="evaluationPeriodEnd"
            required
            defaultValue={toDateInput(cycle.evaluationPeriodEnd)}
            max={yesterdayYMD()}
            ariaLabel="Fim do período avaliado"
          />
        </Field>
      </fieldset>

      <fieldset className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-medium text-text-primary">
          Janela de resposta
        </legend>
        <Field
          label="Início"
          error={fieldErrors.responseWindowStart}
          hint="Definido automaticamente quando você ativar o ciclo."
        >
          <DatePicker
            name="responseWindowStart"
            required
            defaultValue={todayYMD()}
            ariaLabel="Início da janela de resposta"
            disabled
            disabledHint="O ciclo começa no momento em que você clicar em Confirmar e iniciar."
          />
        </Field>
        <Field label="Fim" error={fieldErrors.responseWindowEnd}>
          <DatePicker
            name="responseWindowEnd"
            required
            defaultValue={toDateInput(cycle.responseWindowEnd)}
            min={todayYMD()}
            ariaLabel="Fim da janela de resposta"
          />
        </Field>
      </fieldset>

      <Field
        label="Liberação do relatório ao avaliado"
        error={fieldErrors.reportReleaseAt}
        hint="Padrão: 14 dias depois do fim da janela; no mínimo, o dia seguinte. Entre o encerramento e essa data, só a administração e o responsável pelo feedback leem o relatório, para preparar a devolutiva. No encerramento, cada avaliado recebe um e-mail com a data."
      >
        <DatePicker
          name="reportReleaseAt"
          required
          defaultValue={
            cycle.reportReleaseAt
              ? toDateInput(cycle.reportReleaseAt)
              : defaultReleaseYmd(toDateInput(cycle.responseWindowEnd))
          }
          min={addDaysYmd(todayYMD(), 1)}
          ariaLabel="Data de liberação do relatório"
        />
      </Field>

      <div className="flex flex-col gap-2">
        <Field label="Escala de resposta" error={fieldErrors.scaleId}>
          <select
            name="scaleId"
            value={scaleId}
            onChange={(e) => setScaleId(e.target.value)}
            className="w-full rounded-[var(--radius-md)] border border-border-default bg-surface-card text-sm text-text-primary"
            style={{ padding: "var(--input-py) var(--input-px)" }}
          >
            {availableScales.map((scale) => (
              <option key={scale.id} value={scale.id}>
                {scale.name}
              </option>
            ))}
          </select>
        </Field>

        {selectedScale && (
          <div className="flex flex-col gap-2 rounded-[var(--radius-md)] border border-border-subtle bg-surface-shallow px-4 py-3">
            <p className="text-xs text-text-secondary">
              Prévia — é assim que as opções aparecem em cada pergunta da
              pesquisa:
            </p>
            <Likert
              value={null}
              labels={selectedScale.labels}
              onChange={() => {}}
              disabled
              ariaLabel={`Prévia da escala ${selectedScale.name}`}
            />
          </div>
        )}
      </div>

      <div className="flex flex-col gap-3">
        <label className="flex items-start gap-3 text-sm">
          <input
            type="checkbox"
            name="hasSelfAssessment"
            defaultChecked={cycle.hasSelfAssessment}
            className="mt-0.5 accent-sonar-500"
          />
          <span>
            <span className="block font-medium text-text-primary">
              Incluir autoavaliação
            </span>
            <span className="text-text-secondary">
              Cada avaliado também responde sobre si mesmo. Recomendado.
            </span>
          </span>
        </label>

        <label className="flex items-start gap-3 text-sm">
          <input
            type="checkbox"
            name="commentsRequired"
            checked={commentsRequired}
            onChange={(e) => setCommentsRequired(e.target.checked)}
            className="mt-0.5 accent-sonar-500"
          />
          <span>
            <span className="block font-medium text-text-primary">
              Comentários obrigatórios
            </span>
            <span className="text-text-secondary">
              Toda pergunta com campo de comentário exigirá um texto. Pode
              aumentar risco de identificação por estilo de escrita.
            </span>
          </span>
        </label>

        {commentsRequired && (
          <div
            role="alert"
            className="rounded-[var(--radius-md)] border px-3 py-2 text-xs"
            style={{
              background:
                "color-mix(in oklab, var(--color-warning) 12%, transparent)",
              borderColor:
                "color-mix(in oklab, var(--color-warning) 30%, transparent)",
              color: "var(--text-primary)",
            }}
          >
            Comentários obrigatórios podem expor o avaliador por estilo de
            escrita. Leia{" "}
            <Link
              href="/docs/comments-risk"
              className="underline underline-offset-2"
            >
              o risco de comentários
            </Link>{" "}
            antes de habilitar.
          </div>
        )}
      </div>

      {error && (
        <p className="text-xs" style={{ color: "var(--color-danger)" }}>
          {error}
        </p>
      )}

      <div className="flex items-center justify-end gap-3 pt-2">
        <button
          type="submit"
          disabled={pending}
          className="rounded-[var(--radius-md)] bg-sonar-500 px-4 py-2 text-sm font-medium text-text-on-accent hover:bg-sonar-700 disabled:cursor-not-allowed disabled:opacity-50"
          style={{
            transition:
              "background-color var(--duration-fast) var(--ease-out-water)",
          }}
        >
          {pending ? "Salvando…" : "Salvar e avançar"}
        </button>
      </div>
    </form>
  );
}

function Field({
  label,
  error,
  hint,
  children,
}: {
  label: string;
  error?: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-sm font-medium text-text-primary">{label}</span>
      {children}
      {hint && !error && (
        <span className="text-xs text-text-secondary">{hint}</span>
      )}
      {error && (
        <span className="text-xs" style={{ color: "var(--color-danger)" }}>
          {error}
        </span>
      )}
    </label>
  );
}
