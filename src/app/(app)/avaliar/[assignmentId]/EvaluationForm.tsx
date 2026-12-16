"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  useTransition,
} from "react";

import { QuestionInterpretation } from "@/components/QuestionInterpretation";
import { Likert } from "@/components/ui/Likert";
import { FEEDBACK_OWNER_SLUG } from "@/lib/anonymity/structural-roles";
import { formatDateBRT } from "@/lib/dates";
import { checkComments } from "@/lib/evaluations/comment-quality";
import { postEvaluation } from "@/lib/evaluations/post-evaluation";
import {
  keyedComments,
  sectionCommentKey,
} from "@/lib/evaluations/section-comments";
import type { SubmitEvaluationResult } from "@/lib/evaluations/submit-result";

import type { AssignmentForResponse } from "../queries";
import { CommentField } from "./CommentField";
import { RespondentNotice } from "./RespondentNotice";

/**
 * Sonar — evaluation response form (Sprint 3 F4).
 *
 * Controlled questionnaire, one section per tab (mirrors the cycle wizard's
 * stepper). One Likert per question plus an optional/required comment, and,
 * when the cycle has it, a comment at the end of each section about the
 * section as a whole (M0046; src/lib/evaluations/section-comments.ts). All
 * answers live in client state for the whole session — nothing is persisted
 * here (PRODUCT.md §3.11: no intermediate saves) until submit, which posts to
 * /api/avaliacoes — an atomic, race-safe write to pending_submissions +
 * is_completed (src/lib/evaluations/submit.ts).
 *
 * The answers leave the screen only once the server confirmed they are
 * recorded (docs/PRODUCT.md, "Responder pesquisa"). Any failure (expired
 * session, connection, server error) is shown under the button and the
 * form stays as it is, so the person fixes the cause and clicks Enviar
 * again.
 *
 * The evaluatee's name, job title and the evaluated period are pinned at
 * the top with the same weight (EvaluationSubject; board request
 * 14/12/2026), so the respondent always sees who they are evaluating and
 * over which period (answers reflect on that period, not on today). The
 * form opens after the introduction with the declaration
 * (EvaluationSession). Links to the anonymity/comment-risk pages open in a
 * NEW TAB on purpose — navigating away mid-session would lose the
 * in-progress answers.
 */

/** Breathing room between the pinned card and the section title after a
 *  section change scrolls the page. */
const SECTION_TOP_GAP_PX = 16;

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
  // The comment at the end of each section (M0046), by section id. Like the
  // answers, it lives here until the final submit.
  const [sectionComments, setSectionComments] = useState<
    Record<string, string>
  >({});

  const { sections } = assignment;
  const hasSectionComments = assignment.sectionComments !== "off";
  const sectionCommentRequired = assignment.sectionComments === "required";
  // M0043: in cycles started before 14/12/2026 the owner's evaluation is
  // identified, like the self-assessment.
  const isFeedbackOwner = assignment.roleSlug === FEEDBACK_OWNER_SLUG;
  // Guidance on writing without giving the author away is moot in an
  // identified evaluation.
  const writesAnonymously = !assignment.isSelf && !isFeedbackOwner;
  const allQuestions = useMemo(
    () => sections.flatMap((s) => s.questions),
    [sections],
  );
  const totalQuestions = allQuestions.length;
  const answeredCount = allQuestions.filter(
    (q) => (answers[q.id]?.score ?? null) !== null,
  ).length;

  const commentRequired = (supportsComment: boolean) =>
    assignment.commentsRequired && supportsComment;

  // Comment quality (board item 5): the same check the server runs, live.
  // A filled comment with an issue keeps its question (or its section)
  // incomplete, so the submit stays blocked until it is fixed; the answers
  // never leave. Question and section comments are checked as one list, so
  // one repeating the other is a duplicate.
  const commentIssues = useMemo(
    () =>
      checkComments(
        keyedComments({
          answers: allQuestions.map((question) => ({
            questionId: question.id,
            comment: answers[question.id]?.comment ?? "",
          })),
          sectionComments: hasSectionComments
            ? sections.map((section) => ({
                sectionId: section.id,
                comment: sectionComments[section.id] ?? "",
              }))
            : [],
        }),
      ),
    [allQuestions, answers, hasSectionComments, sections, sectionComments],
  );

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
    return !commentIssues.has(question.id);
  };

  const isSectionCommentComplete = (sectionId: string) => {
    if (!hasSectionComments) return true;
    const text = (sectionComments[sectionId] ?? "").trim();
    if (sectionCommentRequired && text === "") return false;
    return !commentIssues.has(sectionCommentKey(sectionId));
  };

  const sectionComplete = (section: (typeof sections)[number]) =>
    section.questions.every(isQuestionComplete) &&
    isSectionCommentComplete(section.id);

  const isValid = sections.every(sectionComplete);

  // Single-session, no draft: warn before leaving with unsaved answers.
  const dirty =
    allQuestions.some((q) => {
      const answer = answers[q.id];
      if (!answer) return false;
      return answer.score !== null || answer.comment.trim() !== "";
    }) || Object.values(sectionComments).some((text) => text.trim() !== "");
  useEffect(() => {
    if (!dirty || submitted) return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty, submitted]);

  // Changing section is a page turn: the reader was at the bottom of the
  // previous one (where the buttons are), so bring the new section's title
  // to the top, just below the pinned card that covers the viewport's top.
  // Focus follows, so keyboard and screen-reader users land there too.
  const pinnedCardRef = useRef<HTMLDivElement>(null);
  const sectionTitleRef = useRef<HTMLHeadingElement>(null);
  const shownSectionRef = useRef(activeSection);
  useEffect(() => {
    if (shownSectionRef.current === activeSection) return;
    shownSectionRef.current = activeSection;
    const title = sectionTitleRef.current;
    if (!title) return;
    const pinnedCard = pinnedCardRef.current;
    const coveredTop = pinnedCard
      ? (Number.parseFloat(getComputedStyle(pinnedCard).top) || 0) +
        pinnedCard.offsetHeight
      : 0;
    title.style.scrollMarginTop = `${coveredTop + SECTION_TOP_GAP_PX}px`;
    title.scrollIntoView({ block: "start" });
    title.focus({ preventScroll: true });
  }, [activeSection]);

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
    // Only the section comments the person wrote are sent.
    const sectionCommentsPayload = hasSectionComments
      ? sections
          .map((section) => ({
            sectionId: section.id,
            comment: (sectionComments[section.id] ?? "").trim(),
          }))
          .filter((entry) => entry.comment !== "")
      : [];
    startTransition(async () => {
      const result = await postEvaluation({
        assignmentId: assignment.assignmentId,
        answers: answersPayload,
        sectionComments: sectionCommentsPayload,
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
      <div
        ref={pinnedCardRef}
        className="sticky top-[67px] z-30 flex flex-col gap-3 rounded-[var(--radius-lg)] border border-border-default bg-surface-card px-5 py-4"
      >
        <div className="flex items-start justify-between gap-x-4">
          <EvaluationSubject assignment={assignment} />
          <span className="whitespace-nowrap pt-0.5 text-xs text-text-tertiary">
            {answeredCount} / {totalQuestions} respondidas
          </span>
        </div>
        <span className="truncate text-xs text-text-tertiary">
          {assignment.cycleName} · {assignment.roleName}
          {!assignment.isSelf && ` · ${assignment.evaluateeEmail}`}
        </span>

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

      {/* The purpose stays at hand while answering; the introduction showed
          it in full (EvaluationIntro) and the period is pinned above. */}
      <section className="flex flex-col gap-1 rounded-[var(--radius-md)] border border-border-subtle bg-surface-card px-4 py-3 text-sm text-text-secondary">
        {assignment.cyclePurpose && (
          <>
            <h2 className="text-sm font-semibold text-text-primary">
              Propósito desta avaliação
            </h2>
            <p className="whitespace-pre-line break-words">
              {assignment.cyclePurpose}
            </p>
          </>
        )}
        <p>
          Prazo para responder: até{" "}
          {formatDateBRT(assignment.responseWindowEnd)}.
        </p>
      </section>

      {/* Who reads the answers: anonymity notice, or the identified
          self-assessment notice (M0038). */}
      <RespondentNotice
        isSelf={assignment.isSelf}
        isFeedbackOwner={isFeedbackOwner}
        evaluateeName={assignment.evaluateeName}
        selfAssessmentDisclosed={assignment.selfAssessmentDisclosed}
        commentsRequired={assignment.commentsRequired || sectionCommentRequired}
        totalQuestions={totalQuestions}
      />

      {/* Active section */}
      <section className="flex flex-col gap-5">
        <h2
          ref={sectionTitleRef}
          tabIndex={-1}
          className="text-lg font-semibold text-text-primary focus:outline-none"
        >
          {currentSection.name}
        </h2>
        {currentSection.questions.map((question) => {
          const answer = answers[question.id];
          const showScoreError = attemptedSubmit && answer?.score === null;
          const showCommentError =
            attemptedSubmit &&
            commentRequired(question.supportsComment) &&
            (answer?.comment ?? "").trim() === "";
          const commentIssue = commentIssues.get(question.id);
          return (
            <div key={question.id} className="flex flex-col gap-3">
              <div className="flex flex-col gap-1.5">
                <p className="text-base font-medium text-text-primary">
                  {question.text}
                </p>
                <QuestionInterpretation text={question.description} />
              </div>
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
                <CommentField
                  label="Comentário"
                  required={commentRequired(question.supportsComment)}
                  value={answer?.comment ?? ""}
                  onChange={(comment) =>
                    dispatch({
                      type: "comment",
                      questionId: question.id,
                      comment,
                    })
                  }
                  issue={commentIssue}
                  showRequiredError={showCommentError}
                  showGuidance={writesAnonymously}
                />
              )}
            </div>
          );
        })}

        {/* The comment about the section as a whole (M0046), after its
            questions. */}
        {hasSectionComments && (
          <div className="flex flex-col gap-2 border-t border-border-subtle pt-5">
            <p className="text-base font-medium text-text-primary">
              Comentário sobre a seção “{currentSection.name}”
            </p>
            <p className="text-sm text-text-secondary">
              Sobre o conjunto desta seção, não sobre uma pergunta em
              particular.
            </p>
            <CommentField
              label="Comentário da seção"
              required={sectionCommentRequired}
              value={sectionComments[currentSection.id] ?? ""}
              onChange={(comment) =>
                setSectionComments((previous) => ({
                  ...previous,
                  [currentSection.id]: comment,
                }))
              }
              issue={commentIssues.get(sectionCommentKey(currentSection.id))}
              showRequiredError={
                attemptedSubmit &&
                sectionCommentRequired &&
                (sectionComments[currentSection.id] ?? "").trim() === ""
              }
              showGuidance={writesAnonymously}
            />
          </div>
        )}
      </section>

      {/* Footer: navigation + submit */}
      <div className="flex flex-col gap-3 border-t border-border-subtle pt-5">
        {attemptedSubmit && !isValid && (
          <p className="text-sm text-[var(--color-danger)]">
            Há respostas obrigatórias faltando ou comentários a revisar: veja
            as seções destacadas e os campos em vermelho.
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

/**
 * Who is being evaluated, their job title and the evaluated period, with
 * the same weight (board request 14/12/2026): the answers are about this
 * person, in this role, over this period, and the pinned card keeps the
 * three in sight on every question. The title is the one frozen in the
 * cycle (cycle_evaluatees, M0040).
 */
function EvaluationSubject({
  assignment,
}: {
  assignment: AssignmentForResponse;
}) {
  return (
    <div className="flex min-w-0 flex-wrap items-start gap-x-8 gap-y-2">
      <div className="flex min-w-0 flex-col">
        <span className="text-xs uppercase tracking-wide text-text-tertiary">
          {assignment.isSelf ? "Autoavaliação" : "Avaliando"}
        </span>
        <span className="truncate text-lg font-bold leading-tight text-text-primary">
          {assignment.evaluateeName}
        </span>
        {assignment.evaluateeJobTitle && (
          <span className="truncate text-sm font-semibold text-text-primary">
            {assignment.evaluateeJobTitle}
          </span>
        )}
      </div>
      <div className="flex flex-col">
        <span className="text-xs uppercase tracking-wide text-text-tertiary">
          Período avaliado
        </span>
        <span className="whitespace-nowrap text-lg font-bold leading-tight text-text-primary">
          {formatDateBRT(assignment.evaluationPeriodStart)} a{" "}
          {formatDateBRT(assignment.evaluationPeriodEnd)}
        </span>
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
