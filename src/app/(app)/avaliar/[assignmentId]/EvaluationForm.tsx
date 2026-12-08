"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useReducer, useState, useTransition } from "react";

import { Likert } from "@/components/ui/Likert";
import { formatDateBRT } from "@/lib/dates";
import { postEvaluation } from "@/lib/evaluations/post-evaluation";
import type { SubmitEvaluationResult } from "@/lib/evaluations/submit-result";

import type { AssignmentForResponse } from "../queries";
import { CommentGuidance } from "./CommentGuidance";

/**
 * Sonar — evaluation response form (Sprint 3 F4).
 *
 * Controlled questionnaire, one section per tab (mirrors the cycle wizard's
 * stepper). One Likert per question plus an optional/required comment. All
 * answers live in client state for the whole session — nothing is persisted
 * here (PRODUCT.md §3.11: no intermediate saves) until submit, which posts to
 * /api/avaliacoes — an atomic, race-safe write to pending_submissions +
 * is_completed (src/lib/evaluations/submit.ts).
 *
 * The answers leave the screen only once the server confirmed they are
 * recorded (docs/PLANO-DIRETORIA.md §6). Any failure (expired session,
 * connection, server error) is shown under the button and the form stays
 * as it is, so the person fixes the cause and clicks Enviar again.
 *
 * The evaluatee (name + email) is pinned at the top so the respondent
 * always sees who they are evaluating, with the evaluated period next to
 * the cycle name (answers reflect on that period, not on today). Links to
 * the anonymity/comment-risk pages open in a NEW TAB on purpose —
 * navigating away mid-session would lose the in-progress answers.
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
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [activeSection, setActiveSection] = useState(0);
  const [attemptedSubmit, setAttemptedSubmit] = useState(false);
  const [submitFailure, setSubmitFailure] = useState<SubmitFailure | null>(
    null,
  );
  const [submitted, setSubmitted] = useState(false);

  const { sections } = assignment;
  const allQuestions = sections.flatMap((s) => s.questions);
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
    if (
      commentRequired(question.supportsComment) &&
      answer.comment.trim() === ""
    ) {
      return false;
    }
    return true;
  };

  const sectionComplete = (section: (typeof sections)[number]) =>
    section.questions.every(isQuestionComplete);

  const isValid = allQuestions.every(isQuestionComplete);

  // Single-session, no draft: warn before leaving with unsaved answers.
  const dirty = allQuestions.some((q) => {
    const answer = answers[q.id];
    if (!answer) return false;
    return answer.score !== null || answer.comment.trim() !== "";
  });
  useEffect(() => {
    if (!dirty || submitted) return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty, submitted]);

  function handleSubmit() {
    setAttemptedSubmit(true);
    setSubmitFailure(null);
    if (!isValid) {
      const firstIncomplete = sections.findIndex((s) => !sectionComplete(s));
      if (firstIncomplete >= 0) setActiveSection(firstIncomplete);
      return;
    }
    const answersPayload = allQuestions
      .map((question) => {
        const answer = answers[question.id];
        return {
          questionId: question.id,
          score: answer?.score ?? null,
          comment: (answer?.comment ?? "").trim() || null,
        };
      })
      .filter(
        (a): a is { questionId: string; score: number; comment: string | null } =>
          a.score !== null,
      );
    startTransition(async () => {
      const result = await postEvaluation({
        assignmentId: assignment.assignmentId,
        answers: answersPayload,
      });
      // Leaving the form discards the answers: only when they are recorded
      // (now, or by an earlier request in this or another tab).
      if (result.ok) {
        setSubmitted(true);
        router.push("/dashboard?flash=avaliacao-enviada");
      } else if (result.reason === "already_submitted") {
        setSubmitted(true);
        router.push("/dashboard?flash=ja-enviada");
      } else {
        setSubmitFailure(result);
      }
    });
  }

  const currentSection = sections[activeSection] ?? sections[0];
  if (!currentSection) {
    return (
      <div className="mx-auto max-w-3xl px-6 py-10 text-text-secondary">
        Este ciclo não tem perguntas para responder.
      </div>
    );
  }
  const isLastSection = activeSection === sections.length - 1;

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 px-6 py-8">
      {/* Pinned: who you are evaluating + section tabs (always visible). */}
      <div className="sticky top-[67px] z-30 flex flex-col gap-3 rounded-[var(--radius-lg)] border border-border-default bg-surface-card px-5 py-4">
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
          <div className="flex min-w-0 flex-col">
            <span className="text-xs uppercase tracking-wide text-text-tertiary">
              {assignment.cycleName} · Período avaliado:{" "}
              {formatDateBRT(assignment.evaluationPeriodStart)}–
              {formatDateBRT(assignment.evaluationPeriodEnd)} ·{" "}
              {assignment.roleName}
            </span>
            {assignment.isSelf ? (
              <span className="text-base font-bold text-text-primary">
                Autoavaliação
              </span>
            ) : (
              <>
                <span className="truncate text-base font-bold text-text-primary">
                  Avaliando: {assignment.evaluateeName}
                </span>
                <span className="truncate text-sm text-text-secondary">
                  {assignment.evaluateeEmail}
                </span>
              </>
            )}
          </div>
          <span className="whitespace-nowrap pt-0.5 text-xs text-text-tertiary">
            {answeredCount} / {totalQuestions} respondidas
          </span>
        </div>

        <ol className="flex flex-wrap items-center gap-2">
          {sections.map((section, index) => {
            const active = index === activeSection;
            const complete = sectionComplete(section);
            return (
              <li key={section.id}>
                <button
                  type="button"
                  onClick={() => setActiveSection(index)}
                  className={`rounded-full px-3 py-1 text-xs font-medium ${
                    active
                      ? "bg-sonar-500 text-text-on-accent"
                      : complete
                        ? "border border-sonar-500 text-sonar-500"
                        : "border border-border-default text-text-secondary"
                  }`}
                  style={{
                    transition:
                      "background-color var(--duration-fast) var(--ease-out-water), color var(--duration-fast) var(--ease-out-water)",
                  }}
                >
                  {complete && !active ? "✓ " : ""}
                  {section.name} ({section.questions.length})
                </button>
              </li>
            );
          })}
        </ol>
      </div>

      {/* Anonymity notice */}
      <div className="rounded-[var(--radius-md)] border border-border-subtle bg-surface-shallow px-4 py-3 text-sm text-text-secondary">
        <p>
          O Sonar protege o anonimato de quem responde{" "}
          <strong className="text-text-primary">por arquitetura</strong>: ao
          enviar, suas respostas vão para uma área temporária e depois são
          embaralhadas e agrupadas com as de outras pessoas antes de virarem
          registro. O sistema{" "}
          <strong className="text-text-primary">
            não guarda vínculo entre a sua conta e as respostas
          </strong>{" "}
          que você dá.
        </p>
        <p className="mt-2">
          É por isso que não dá para salvar e continuar depois — não associamos
          respostas parciais ao seu usuário. Esta avaliação tem{" "}
          <strong className="text-text-primary">{totalQuestions}</strong>{" "}
          {totalQuestions === 1 ? "pergunta" : "perguntas"}; responda de uma só
          vez. Se fechar o navegador antes de enviar, o progresso é perdido e
          você precisará responder novamente.
        </p>
        <p className="mt-2">
          <Link
            href="/docs/anonimato"
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-sonar-700 underline underline-offset-2"
          >
            Como o anonimato funciona (e seus limites) →
          </Link>
        </p>
      </div>

      {/* Mandatory-comment risk warning */}
      {assignment.commentsRequired && (
        <div className="rounded-[var(--radius-md)] border border-border-subtle border-l-4 border-l-[var(--color-danger)] bg-surface-shallow px-4 py-3 text-sm text-text-secondary">
          Comentários são obrigatórios neste ciclo, o que aumenta o risco de
          identificação por estilo de escrita.{" "}
          <Link
            href="/docs/comments-risk"
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-[var(--color-danger)] underline"
          >
            Saiba mais
          </Link>
          .
        </div>
      )}

      {/* Active section */}
      <section className="flex flex-col gap-5">
        <h2 className="text-lg font-semibold text-text-primary">
          {currentSection.name}
        </h2>
        {currentSection.questions.map((question) => {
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
                labels={assignment.scaleLabels ?? undefined}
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
                  <div className="flex items-center gap-1.5">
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
                    <CommentGuidance />
                  </div>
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

      {/* Footer: navigation + submit */}
      <div className="flex flex-col gap-3 border-t border-border-subtle pt-5">
        {attemptedSubmit && !isValid && (
          <p className="text-sm text-[var(--color-danger)]">
            Faltam respostas obrigatórias — leve-o até as seções destacadas e
            preencha os campos em vermelho.
          </p>
        )}

        {submitFailure && <SubmitFailureMessage failure={submitFailure} />}

        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setActiveSection((s) => Math.max(0, s - 1))}
            disabled={activeSection === 0}
            className="rounded-[var(--radius-md)] border border-border-default px-4 py-2 text-sm font-medium text-text-secondary hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-50"
          >
            ← Anterior
          </button>

          {isLastSection ? (
            <button
              type="button"
              onClick={handleSubmit}
              disabled={isPending}
              className="rounded-[var(--radius-md)] bg-sonar-500 px-5 py-2.5 text-sm font-medium text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isPending ? "Enviando…" : "Enviar avaliação"}
            </button>
          ) : (
            <button
              type="button"
              onClick={() =>
                setActiveSection((s) => Math.min(sections.length - 1, s + 1))
              }
              className="rounded-[var(--radius-md)] bg-sonar-500 px-5 py-2.5 text-sm font-medium text-white hover:opacity-90"
            >
              Próxima →
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

type SubmitFailure = Extract<SubmitEvaluationResult, { ok: false }>;

const ANSWERS_KEPT = "Suas respostas continuam nesta tela.";
const SEND_AGAIN = "clique em “Enviar avaliação” outra vez";

/** What went wrong and what to do. For failures a retry fixes, it says the
 *  answers are still here and how to send them. */
function SubmitFailureMessage({ failure }: { failure: SubmitFailure }) {
  return (
    <p role="alert" className="text-sm text-[var(--color-danger)]">
      {failureText(failure)}
    </p>
  );
}

function failureText(failure: SubmitFailure): React.ReactNode {
  switch (failure.reason) {
    case "session_expired":
      return (
        <>
          Sua sessão expirou. {ANSWERS_KEPT}{" "}
          <Link
            href="/login"
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium underline underline-offset-2"
          >
            Entre de novo em outra aba
          </Link>{" "}
          (sem fechar esta), volte para cá e {SEND_AGAIN}.
        </>
      );
    case "network":
      return `Não foi possível falar com o servidor. ${ANSWERS_KEPT} Confira a sua conexão e ${SEND_AGAIN}.`;
    case "failed":
      return `Não foi possível gravar a avaliação agora. ${ANSWERS_KEPT} Aguarde alguns instantes e ${SEND_AGAIN}.`;
    default:
      return failure.error;
  }
}
