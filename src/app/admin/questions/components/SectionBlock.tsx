"use client";

import type { SectionWithQuestions, QuestionRow as QuestionRowData } from "../queries";
import { QuestionRow } from "./QuestionRow";

/**
 * One collapsible block per section (the intentional break from the
 * flat table — sections → questions is a real hierarchy). Header is
 * always visible and toggles the body; inactive sections render in a
 * muted tone with a "Seção desativada" tag (D9). Body lists the
 * questions (full text, no truncate — D3) plus a quick-create shortcut.
 */
export function SectionBlock({
  group,
  open,
  onToggle,
  empresa,
  sectionsCsv,
  onEditQuestion,
  onQuickCreate,
}: {
  group: SectionWithQuestions;
  open: boolean;
  onToggle: () => void;
  empresa: string;
  sectionsCsv: string;
  onEditQuestion: (question: QuestionRowData, section: SectionWithQuestions) => void;
  onQuickCreate: (sectionId: string) => void;
}) {
  const statusToken = group.isActive
    ? "var(--color-success)"
    : "var(--color-warning)";

  return (
    <div
      className="overflow-hidden rounded-[var(--radius-lg)] border border-border-subtle"
      style={{ background: group.isActive ? "var(--surface-card)" : "var(--surface-shallow)" }}
    >
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-neutral-100"
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className="shrink-0 text-text-tertiary"
          style={{
            transform: open ? "rotate(90deg)" : "rotate(0deg)",
            transition: "transform var(--duration-fast) var(--ease-out-water)",
          }}
        >
          <path d="m9 18 6-6-6-6" />
        </svg>
        <span className="font-medium text-text-primary" style={{ fontSize: "var(--text-sm)" }}>
          {group.name}
        </span>
        {!group.isActive && (
          <span
            className="rounded-[var(--radius-sm)] border px-2 py-0.5"
            style={{
              fontSize: "var(--text-xs)",
              color: "var(--color-warning)",
              background: "color-mix(in oklab, var(--color-warning) 12%, transparent)",
              borderColor: "color-mix(in oklab, var(--color-warning) 28%, transparent)",
            }}
          >
            Seção desativada
          </span>
        )}
        <span className="ml-auto flex items-center gap-3" style={{ fontSize: "var(--text-xs)" }}>
          <span
            className="text-text-secondary"
            style={{ fontVariantNumeric: "tabular-nums" }}
            title="Perguntas ativas / total"
          >
            {group.activeCount} / {group.totalCount}
          </span>
          <span
            className="inline-block whitespace-nowrap rounded-[var(--radius-sm)] border px-2 py-0.5"
            style={{
              color: statusToken,
              background: `color-mix(in oklab, ${statusToken} 12%, transparent)`,
              borderColor: `color-mix(in oklab, ${statusToken} 28%, transparent)`,
            }}
          >
            {group.isActive ? "Ativa" : "Desativada"}
          </span>
        </span>
      </button>

      {open && (
        <div className="border-t border-border-subtle px-4 pb-2">
          {group.questions.length === 0 ? (
            <p
              className="py-6 text-center text-text-secondary"
              style={{ fontSize: "var(--text-sm)" }}
            >
              Nenhuma pergunta cadastrada nesta seção.
            </p>
          ) : (
            group.questions.map((q, i) => (
              <QuestionRow
                key={q.id}
                question={q}
                index={i + 1}
                isFirst={i === 0}
                isLast={i === group.questions.length - 1}
                empresa={empresa}
                sectionsCsv={sectionsCsv}
                onEdit={(question) => onEditQuestion(question, group)}
              />
            ))
          )}
          <button
            type="button"
            onClick={() => onQuickCreate(group.id)}
            className="mt-1 mb-2 text-sonar-500 underline-offset-2 hover:underline"
            style={{ fontSize: "var(--text-sm)" }}
          >
            + Nova pergunta nesta seção
          </button>
        </div>
      )}
    </div>
  );
}
