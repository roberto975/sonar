"use client";

import {
  moveQuestionDown,
  moveQuestionUp,
  toggleQuestionActive,
} from "../actions";
import type { QuestionRow as QuestionRowData } from "../queries";

/**
 * One question line inside a section block. Actions sit at the TOP of
 * the line (items-start, D10) since the text can wrap to several lines.
 * Reorder ↑/↓ and the toggle are inline server-action forms carrying
 * the current view (empresa + sections) so the redirect lands back on
 * the same filtered/expanded list.
 */

const iconBtn =
  "inline-flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] border border-border-default text-text-secondary transition-colors hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:text-text-secondary";

export function QuestionRow({
  question,
  index,
  isFirst,
  isLast,
  empresa,
  sectionsCsv,
  onEdit,
}: {
  question: QuestionRowData;
  index: number;
  isFirst: boolean;
  isLast: boolean;
  empresa: string;
  sectionsCsv: string;
  onEdit: (question: QuestionRowData) => void;
}) {
  const toggleToken = question.isActive
    ? "var(--color-danger)"
    : "var(--color-success)";

  return (
    <div
      className="flex items-start justify-between gap-4 border-b border-border-subtle py-3 last:border-0"
      style={{ opacity: question.isActive ? 1 : 0.55 }}
    >
      <div className="flex gap-3" style={{ fontSize: "var(--text-sm)" }}>
        <span
          className="text-text-tertiary"
          style={{ fontVariantNumeric: "tabular-nums" }}
        >
          {index}.
        </span>
        <span className="text-text-primary" style={{ lineHeight: 1.55 }}>
          {question.text}
        </span>
      </div>

      <div
        className="flex shrink-0 items-center gap-2"
        style={{ fontSize: "var(--text-xs)" }}
      >
        <button
          type="button"
          onClick={() => onEdit(question)}
          className="rounded-[var(--radius-sm)] border border-border-default px-2 py-1 text-text-secondary transition-colors hover:text-text-primary"
        >
          Editar
        </button>

        <form action={moveQuestionUp}>
          <input type="hidden" name="id" value={question.id} />
          <input type="hidden" name="empresa" value={empresa} />
          <input type="hidden" name="sections" value={sectionsCsv} />
          <button type="submit" disabled={isFirst} aria-label="Mover para cima" className={iconBtn}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m6 15 6-6 6 6" />
            </svg>
          </button>
        </form>
        <form action={moveQuestionDown}>
          <input type="hidden" name="id" value={question.id} />
          <input type="hidden" name="empresa" value={empresa} />
          <input type="hidden" name="sections" value={sectionsCsv} />
          <button type="submit" disabled={isLast} aria-label="Mover para baixo" className={iconBtn}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m6 9 6 6 6-6" />
            </svg>
          </button>
        </form>

        <form action={toggleQuestionActive}>
          <input type="hidden" name="id" value={question.id} />
          <input type="hidden" name="empresa" value={empresa} />
          <input type="hidden" name="sections" value={sectionsCsv} />
          <button
            type="submit"
            className="rounded-[var(--radius-sm)] border px-2 py-1"
            style={{
              color: toggleToken,
              borderColor: `color-mix(in oklab, ${toggleToken} 35%, transparent)`,
              background: `color-mix(in oklab, ${toggleToken} 10%, transparent)`,
            }}
          >
            {question.isActive ? "Desativar" : "Reativar"}
          </button>
        </form>
      </div>
    </div>
  );
}
