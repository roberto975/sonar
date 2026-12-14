"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";

import type {
  AvailableCategoryRow,
  AvailableScaleRow,
  AvailableTemplateRow,
  AvailableUserRow,
} from "../queries";
import type { DraftState } from "../schema";
import { Step1Basics } from "./Step1Basics";
import { Step2Evaluatees } from "./Step2Evaluatees";
import { Step3Categories } from "./Step3Categories";
import { Step4Templates } from "./Step4Templates";
import { Step5Respondents } from "./Step5Respondents";
import { Step6Review } from "./Step6Review";

const LIST_PATH = "/admin/ciclos";

export type WizardCycle = {
  id: string;
  name: string;
  description: string | null;
  evaluationPeriodStart: string;
  evaluationPeriodEnd: string;
  responseWindowStart: string;
  responseWindowEnd: string;
  commentsRequired: boolean;
  /** The comment at the end of each section is required (M0046). When
   *  false the field is still there, optional. */
  sectionCommentsRequired: boolean;
  hasSelfAssessment: boolean;
  scaleId: string | null;
  /** Report release (M0041); null when the draft has none yet. */
  reportReleaseAt: string | null;
};

const STEP_LABELS: { step: 1 | 2 | 3 | 4 | 5 | 6; label: string }[] = [
  { step: 1, label: "Dados básicos" },
  { step: 2, label: "Avaliados" },
  { step: 3, label: "Categorias" },
  { step: 4, label: "Modelos" },
  { step: 5, label: "Avaliadores" },
  { step: 6, label: "Revisão" },
];

/**
 * Wizard host (client). Renders the stepper, dispatches to the
 * current step component, and handles navigation between steps.
 * Each Step* child owns its own form + submit handler — the shell
 * just hands them the slice of draftState they need and a
 * `onAdvance(nextStep)` callback for forward nav. Backwards nav uses
 * router.push directly to the target step's URL.
 *
 * `maxReachedStep` is the draftState.step persisted from the last
 * server save; the stepper shows ≤ this as clickable, the rest as
 * disabled.
 */
export function WizardShell({
  cycle,
  draftState,
  currentStep,
  maxReachedStep,
  availableUsers,
  availableCategories,
  availableTemplates,
  availableScales,
}: {
  cycle: WizardCycle;
  draftState: DraftState;
  currentStep: 1 | 2 | 3 | 4 | 5 | 6;
  maxReachedStep: 1 | 2 | 3 | 4 | 5 | 6;
  availableUsers: AvailableUserRow[];
  availableCategories: AvailableCategoryRow[];
  availableTemplates: AvailableTemplateRow[];
  availableScales: AvailableScaleRow[];
}) {
  const router = useRouter();
  const [navigating, setNavigating] = useState(false);

  const goToStep = useCallback(
    (step: number) => {
      setNavigating(true);
      router.push(`${LIST_PATH}/${cycle.id}/edit?step=${step}`);
    },
    [router, cycle.id],
  );

  const onAdvance = useCallback(
    (nextStep: number) => {
      goToStep(nextStep);
    },
    [goToStep],
  );

  const onExit = useCallback(() => {
    router.push(LIST_PATH);
  }, [router]);

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-2">
        <button
          type="button"
          onClick={onExit}
          className="self-start text-xs text-text-secondary hover:text-text-primary"
        >
          ← Voltar para ciclos
        </button>
        <h1
          className="text-2xl font-extrabold text-text-primary"
          style={{ letterSpacing: "-0.02em" }}
        >
          {cycle.name}
        </h1>
        <p className="text-sm text-text-secondary">
          Configure o ciclo passo a passo. O rascunho é salvo a cada avanço —
          você pode fechar e voltar depois.
        </p>
      </header>

      <Stepper
        current={currentStep}
        maxReached={maxReachedStep}
        onJump={goToStep}
        disabled={navigating}
      />

      <section className="rounded-[var(--radius-lg)] border border-border-default bg-surface-card px-6 py-6">
        {currentStep === 1 && (
          <Step1Basics
            cycle={cycle}
            availableScales={availableScales}
            onAdvance={onAdvance}
          />
        )}
        {currentStep === 2 && (
          <Step2Evaluatees
            cycleId={cycle.id}
            initial={draftState.evaluateeIds ?? []}
            availableUsers={availableUsers}
            onAdvance={onAdvance}
            onBack={() => goToStep(1)}
          />
        )}
        {currentStep === 3 && (
          <Step3Categories
            cycleId={cycle.id}
            initial={draftState.participatingCategoryIds ?? []}
            respondentsByEvaluatee={draftState.respondentsByEvaluatee ?? {}}
            availableCategories={availableCategories}
            onAdvance={onAdvance}
            onBack={() => goToStep(2)}
          />
        )}
        {currentStep === 4 && (
          <Step4Templates
            cycleId={cycle.id}
            evaluateeIds={draftState.evaluateeIds ?? []}
            initial={draftState.templatesByEvaluatee ?? {}}
            availableUsers={availableUsers}
            availableTemplates={availableTemplates}
            onAdvance={onAdvance}
            onBack={() => goToStep(3)}
          />
        )}
        {currentStep === 5 && (
          <Step5Respondents
            cycleId={cycle.id}
            evaluateeIds={draftState.evaluateeIds ?? []}
            participatingCategoryIds={draftState.participatingCategoryIds ?? []}
            initial={draftState.respondentsByEvaluatee ?? {}}
            initialOwners={draftState.feedbackOwnersByEvaluatee ?? {}}
            availableUsers={availableUsers}
            availableCategories={availableCategories}
            availableTemplates={availableTemplates}
            templatesByEvaluatee={draftState.templatesByEvaluatee ?? {}}
            hasSelfAssessment={cycle.hasSelfAssessment}
            onAdvance={onAdvance}
            onBack={() => goToStep(4)}
          />
        )}
        {currentStep === 6 && (
          <Step6Review
            cycle={cycle}
            draftState={draftState}
            availableUsers={availableUsers}
            availableCategories={availableCategories}
            availableTemplates={availableTemplates}
            availableScales={availableScales}
            onBack={() => goToStep(5)}
            onEditStep={goToStep}
          />
        )}
      </section>
    </div>
  );
}

function Stepper({
  current,
  maxReached,
  onJump,
  disabled,
}: {
  current: number;
  maxReached: number;
  onJump: (step: number) => void;
  disabled: boolean;
}) {
  return (
    <ol className="flex flex-wrap items-center gap-2">
      {STEP_LABELS.map(({ step, label }, i) => {
        const reachable = step <= maxReached + 1;
        const active = step === current;
        const done = step < current || step <= maxReached;
        return (
          <li key={step} className="flex items-center gap-2">
            <button
              type="button"
              disabled={disabled || !reachable}
              onClick={() => onJump(step)}
              className={`flex items-center gap-2 rounded-full px-3 py-1 text-xs font-medium ${
                active
                  ? "bg-sonar-500 text-text-on-accent"
                  : done
                    ? "border border-sonar-500 text-sonar-500"
                    : "border border-border-default text-text-secondary"
              } disabled:cursor-not-allowed disabled:opacity-50`}
              style={{
                transition:
                  "background-color var(--duration-fast) var(--ease-out-water), color var(--duration-fast) var(--ease-out-water)",
              }}
            >
              <span
                className={`flex h-5 w-5 items-center justify-center rounded-full text-[10px] ${
                  active
                    ? "bg-text-on-accent text-sonar-500"
                    : done
                      ? "bg-sonar-500 text-text-on-accent"
                      : "bg-surface-card"
                }`}
              >
                {step}
              </span>
              {label}
            </button>
            {i < STEP_LABELS.length - 1 && (
              <span className="text-text-secondary">›</span>
            )}
          </li>
        );
      })}
    </ol>
  );
}
