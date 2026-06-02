"use client";

import Link from "next/link";
import { useEffect, useReducer, useState } from "react";

import { Likert } from "@/components/ui/Likert";

import type { AssignmentForResponse } from "../queries";

/**
 * Sonar — evaluation response form (Sprint 3 F4).
 *
 * Controlled, single-page questionnaire: one Likert per question plus an
 * optional/required comment. All answers live in client state for the
 * whole session — nothing is persisted here (PRODUCT.md §3.11: no
 * intermediate saves). The submit is a PLACEHOLDER: it validates and logs
 * the payload shape. The real atomic write (pending_submissions +
 * is_completed) is F5.
 *
 * Privacy: this component never sends answer content anywhere yet. The
 * payload it logs on a valid submit is the contract F5 will implement.
 */

type AnswersState = Record<string, { score: number | null; comment: string }>;

type AnswerAction =
  | { type: "score"; questionId: string; score: number }
  | { type: "comment"; questionId: string; comment: string };

function answersReducer(
  state: AnswersState,
  action: AnswerAction,
): AnswersState {
  const current = state[action.questionId];
  if (!current) return state;
  if (action.type === "score") {
    return {
      ...state,
      [action.questionId]: { ...current, score: action.score },
    };
  }
  return {
    ...state,
    [action.questionId]: { ...current, comment: action.comment },
  };
}

function buildInitialAnswers(assignment: AssignmentForResponse): AnswersState {
  const initial: AnswersState = {};
  for (const section of assignment.sections) {
    for (const question of section.questions) {
      initial[question.id] = { score: null, comment: "" };
    }
  }
  return initial;
}

export default function EvaluationForm({
  assignment,
}: {
  assignment: AssignmentForResponse;
}) {
  const [answers, dispatch] = useReducer(
    answersReducer,
    assignment,
    buildInitialAnswers,
  );
  const [attemptedSubmit, setAttemptedSubmit] = useState(false);
  const [validatedOk, setValidatedOk] = useState(false);

  const allQuestions = assignment.sections.flatMap((s) => s.questions);
  const totalQuestions = allQuestions.length;
  const answeredCount = allQuestions.filter(
    (q) => (answers[q.id]?.score ?? null) !== null,
  ).length;

  const commentRequired = (supportsComment: boolean) =>
    assignment.commentsRequired && supportsComment;

  const isQuestionComplete = (question: {
    id: string;
    supportsComment: boolean;
  }) => {
    const answer = answers[question.id];
    if (!answer || answer.score === null) return false;
    if (commentRequired(question.supportsComment) && answer.comment.trim() === "") {
      return false;
    }
    return true;
  };

  const isValid = allQuestions.every(isQuestionComplete);

  // Single-session, no draft: warn before leaving with unsaved answers.
  const dirty = allQuestions.some((q) => {
    const answer = answers[q.id];
    if (!answer) return false;
    return answer.score !== null || answer.comment.trim() !== "";
  });
  useEffect(() => {
    if (!dirty || validatedOk) return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty, validatedOk]);

  function handleSubmit() {
    setAttemptedSubmit(true);
    if (!isValid) {
      setValidatedOk(false);
      return;
    }
    const payload = {
      assignmentId: assignment.assignmentId,
      answers: allQuestions.map((question) => {
        const answer = answers[question.id];
        return {
          questionId: question.id,
          score: answer?.score ?? null,
          comment: (answer?.comment ?? "").trim() || null,
        };
      }),
    };
    // TODO(roberto, F5): replace with the submitResponses server action
    // (atomic insert into pending_submissions + flip is_completed, then
    // redirect to /dashboard with a success toast).
    console.log("[avaliar/F4] payload pronto para a F5:", payload);
    setValidatedOk(true);
  }

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 px-6 py-10">
      <div className="rounded-[var(--radius-md)] border border-border-subtle bg-surface-shallow px-4 py-3 text-sm text-text-secondary">
        Esta avaliação tem <strong>{totalQuestions}</strong>{" "}
        {totalQuestions === 1 ? "pergunta" : "perguntas"}. Responda em uma única
        sessão — não dá para salvar e continuar depois. Se fechar o navegador
        antes de enviar, o progresso é perdido.
      </div>

      {assignment.commentsRequired && (
        <div className="rounded-[var(--radius-md)] border border-border-subtle border-l-4 border-l-[var(--color-danger)] bg-surface-shallow px-4 py-3 text-sm text-text-secondary">
          Comentários são obrigatórios neste ciclo, o que aumenta o risco de
          identificação por estilo de escrita.{" "}
          <Link
            href="/docs/comments-risk"
            className="font-medium text-[var(--color-danger)] underline"
          >
            Saiba mais
          </Link>
          .
        </div>
      )}

      <header className="flex flex-col gap-1">
        <span className="text-xs uppercase tracking-wide text-text-tertiary">
          {assignment.cycleName} · {assignment.roleName}
        </span>
        <h1 className="text-2xl font-bold text-text-primary">
          {assignment.isSelf
            ? "Autoavaliação"
            : `Avaliando: ${assignment.evaluateeName}`}
        </h1>
      </header>

      {assignment.sections.map((section) => (
        <section key={section.id} className="flex flex-col gap-5">
          <h2 className="border-b border-border-subtle pb-2 text-lg font-semibold text-text-primary">
            {section.name}
          </h2>
          {section.questions.map((question) => {
            const answer = answers[question.id];
            const showScoreError = attemptedSubmit && answer?.score === null;
            const showCommentError =
              attemptedSubmit &&
              commentRequired(question.supportsComment) &&
              (answer?.comment ?? "").trim() === "";
            return (
              <div key={question.id} className="flex flex-col gap-3">
                <p className="text-base font-medium text-text-primary">
                  {question.text}
                </p>
                <Likert
                  value={answer?.score ?? null}
                  onChange={(score) =>
                    dispatch({ type: "score", questionId: question.id, score })
                  }
                  ariaLabel={question.text}
                />
                {showScoreError && (
                  <p className="text-xs text-[var(--color-danger)]">
                    Selecione uma nota de 1 a 5.
                  </p>
                )}
                {question.supportsComment && (
                  <div className="flex flex-col gap-1">
                    <label className="text-sm text-text-secondary">
                      Comentário{" "}
                      {commentRequired(question.supportsComment) ? (
                        <span className="text-[var(--color-danger)]">
                          (obrigatório)
                        </span>
                      ) : (
                        <span className="text-text-tertiary">(opcional)</span>
                      )}
                    </label>
                    <textarea
                      value={answer?.comment ?? ""}
                      onChange={(event) =>
                        dispatch({
                          type: "comment",
                          questionId: question.id,
                          comment: event.target.value,
                        })
                      }
                      rows={3}
                      placeholder="Escreva de forma específica e respeitosa."
                      className="rounded-[var(--radius-md)] border border-border-subtle bg-surface-card px-3 py-2 text-sm text-text-primary focus:border-sonar-500 focus:outline-none"
                    />
                    {showCommentError && (
                      <p className="text-xs text-[var(--color-danger)]">
                        Este comentário é obrigatório neste ciclo.
                      </p>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </section>
      ))}

      <div className="flex flex-col gap-3 border-t border-border-subtle pt-5">
        <span className="text-sm text-text-tertiary">
          {answeredCount} de {totalQuestions} perguntas respondidas
        </span>

        {attemptedSubmit && !isValid && (
          <p className="text-sm text-[var(--color-danger)]">
            Faltam respostas obrigatórias — veja os campos destacados acima.
          </p>
        )}

        {validatedOk && (
          <p className="rounded-[var(--radius-md)] border border-border-subtle bg-surface-shallow px-4 py-3 text-sm text-text-secondary">
            Formulário válido. O envio real será implementado na F5 — esta tela
            ainda não grava nada.
          </p>
        )}

        <button
          type="button"
          onClick={handleSubmit}
          className="self-start rounded-[var(--radius-md)] bg-sonar-500 px-5 py-2.5 text-sm font-medium text-white hover:opacity-90"
        >
          Enviar avaliação
        </button>
      </div>
    </div>
  );
}
