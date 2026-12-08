"use client";

import { useTransition } from "react";

import {
  moveQuestionDown,
  moveQuestionUp,
  toggleQuestionActive,
} from "../actions";
import type { QuestionRow as QuestionRowData } from "../queries";

/**
 * One question line inside a section block. Actions sit at the TOP of
 * the line (items-start, D10) since the text can wrap. Reorder ↑/↓ and
 * the toggle call server actions via useTransition + revalidatePath —
 * NO navigation — so the section stays expanded after the action (the
 * row visibly moves / dims as feedback). Buttons disable while pending.
 */

const iconBtn =
  "inline-flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] border border-border-default text-text-secondary transition-colors hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:text-text-secondary";

export function QuestionRow({
  question,
  index,
  isFirst,
  isLast,
  onEdit,
}: {
  question: QuestionRowData;
  index: number;
  isFirst: boolean;
  isLast: boolean;
  onEdit: (question: QuestionRowData) => void;
}) {
  const [isPending, startTransition] = useTransition();

  const toggleToken = question.isActive
    ? "var(--color-danger)"
    : "var(--color-success)";

  return (
    <div
      className="flex items-start justify-between gap-4 border-b border-border-subtle py-3 last:border-0"
      style={{ opacity: question.isActive ? 1 : 0.55 }}
    >
      <div className="flex gap-3 text-sm">
        <span
          className="text-text-tertiary"
          style={{ fontVariantNumeric: "tabular-nums" }}
        >
          {index}.
        </span>
        <span className="flex flex-col gap-0.5">
          <span className="text-text-primary" style={{ lineHeight: 1.55 }}>
            {question.text}
          </span>
          {question.description && (
            // The "como interpretar" text (M0039), clipped: the full text
            // is in the edit form.
            <span className="line-clamp-2 text-xs text-text-tertiary">
              Como interpretar: {question.description}
            </span>
          )}
        </span>
      </div>

      <div className="flex shrink-0 items-center gap-2 text-xs">
        <button
          type="button"
          onClick={() => onEdit(question)}
          disabled={isPending}
          className="rounded-[var(--radius-sm)] border border-border-default px-2 py-1 text-text-secondary transition-colors hover:text-text-primary disabled:opacity-50"
        >
          Editar
        </button>

        <button
          type="button"
          disabled={isFirst || isPending}
          aria-label="Mover para cima"
          className={iconBtn}
          onClick={() =>
            startTransition(() => moveQuestionUp(question.id))
          }
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m6 15 6-6 6 6" />
          </svg>
        </button>
        <button
          type="button"
          disabled={isLast || isPending}
          aria-label="Mover para baixo"
          className={iconBtn}
          onClick={() =>
            startTransition(() => moveQuestionDown(question.id))
          }
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m6 9 6 6 6-6" />
          </svg>
        </button>

        <button
          type="button"
          disabled={isPending}
          onClick={() =>
            startTransition(() => toggleQuestionActive(question.id))
          }
          className="rounded-[var(--radius-sm)] border px-2 py-1 disabled:opacity-50"
          style={{
            color: toggleToken,
            borderColor: `color-mix(in oklab, ${toggleToken} 35%, transparent)`,
            background: `color-mix(in oklab, ${toggleToken} 10%, transparent)`,
          }}
        >
          {question.isActive ? "Desativar" : "Reativar"}
        </button>
      </div>
    </div>
  );
}
