"use client";

import { useState } from "react";

import { toggleTemplateActive } from "../actions";
import type { TemplateRow, TemplateStatus } from "../queries";

/**
 * Collapsible card for one Modelo. Header always visible (name,
 * section count, status, actions); expanding reveals the read-only
 * hierarchy Modelo → Seção (description + weight) → Perguntas.
 *
 * Sections are read-only here by design: editing the section pool
 * lives in /admin/sections, editing the questions lives in
 * /admin/questions. From the Modelo screen the admin only composes
 * (picks which sections + their weight) — never mutates the sections
 * themselves.
 */
function TemplateStatusBadge({ status }: { status: TemplateStatus }) {
  const token =
    status === "active" ? "var(--color-success)" : "var(--color-warning)";
  return (
    <span
      className="inline-block whitespace-nowrap rounded-[var(--radius-sm)] border px-2 py-0.5 text-xs"
      style={{
        color: token,
        background: `color-mix(in oklab, ${token} 12%, transparent)`,
        borderColor: `color-mix(in oklab, ${token} 28%, transparent)`,
      }}
    >
      {status === "active" ? "Ativo" : "Desativado"}
    </span>
  );
}

function WeightPill({ weight }: { weight: number }) {
  return (
    <span
      className="inline-block whitespace-nowrap rounded-[var(--radius-sm)] border border-border-default px-2 py-0.5 text-xs text-text-secondary"
      style={{
        background: "color-mix(in oklab, var(--sonar-500) 7%, transparent)",
        fontVariantNumeric: "tabular-nums",
      }}
      title="Peso da seção no cálculo da nota final"
    >
      Peso {weight}
    </span>
  );
}

function InactiveSectionBadge() {
  return (
    <span
      className="inline-block whitespace-nowrap rounded-[var(--radius-sm)] border px-2 py-0.5 text-xs"
      style={{
        color: "var(--color-warning)",
        background:
          "color-mix(in oklab, var(--color-warning) 10%, transparent)",
        borderColor:
          "color-mix(in oklab, var(--color-warning) 30%, transparent)",
      }}
      title="Esta seção foi desativada em /admin/sections — corrija antes de iniciar um ciclo."
    >
      Seção desativada
    </span>
  );
}

function InactiveQuestionBadge() {
  return (
    <span
      className="inline-block whitespace-nowrap rounded-[var(--radius-sm)] border px-1.5 py-0.5 text-[10px]"
      style={{
        color: "var(--color-warning)",
        background:
          "color-mix(in oklab, var(--color-warning) 8%, transparent)",
        borderColor:
          "color-mix(in oklab, var(--color-warning) 24%, transparent)",
      }}
    >
      Desativada
    </span>
  );
}

function RowActions({
  row,
  onEdit,
}: {
  row: TemplateRow;
  onEdit: (row: TemplateRow) => void;
}) {
  const toggleToken = row.isActive
    ? "var(--color-danger)"
    : "var(--color-success)";
  return (
    <div className="flex items-center gap-2 text-xs">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onEdit(row);
        }}
        className="rounded-[var(--radius-sm)] border border-border-default px-2 py-1 text-text-secondary transition-colors hover:text-text-primary"
      >
        Editar
      </button>
      <form action={toggleTemplateActive} onClick={(e) => e.stopPropagation()}>
        <input type="hidden" name="id" value={row.id} />
        <button
          type="submit"
          className="rounded-[var(--radius-sm)] border px-2 py-1"
          style={{
            color: toggleToken,
            borderColor: `color-mix(in oklab, ${toggleToken} 35%, transparent)`,
            background: `color-mix(in oklab, ${toggleToken} 10%, transparent)`,
          }}
        >
          {row.isActive ? "Desativar" : "Reativar"}
        </button>
      </form>
    </div>
  );
}

export function TemplateBlock({
  row,
  open,
  onToggle,
  onEdit,
}: {
  row: TemplateRow;
  open: boolean;
  onToggle: () => void;
  onEdit: (row: TemplateRow) => void;
}) {
  const sectionCount = row.sections.length;
  const totalQuestions = row.sections.reduce(
    (acc, s) => acc + s.questions.length,
    0,
  );
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({});
  const toggleSection = (id: string) =>
    setOpenSections((prev) => ({ ...prev, [id]: !prev[id] }));

  return (
    <div
      className="overflow-hidden rounded-[var(--radius-lg)] border border-border-subtle"
      style={{
        background: row.isActive
          ? "var(--surface-card)"
          : "var(--surface-shallow)",
      }}
    >
      <div className="flex items-center gap-3 px-4 py-3">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          aria-label={open ? "Recolher modelo" : "Expandir modelo"}
          className="flex flex-1 items-center gap-3 text-left"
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
              transition:
                "transform var(--duration-fast) var(--ease-out-water)",
            }}
          >
            <path d="m9 18 6-6-6-6" />
          </svg>
          <span className="text-sm font-medium text-text-primary">
            {row.name}
          </span>
          <span
            className="ml-2 text-xs text-text-tertiary"
            style={{ fontVariantNumeric: "tabular-nums" }}
            title="Seções e perguntas no modelo"
          >
            {sectionCount} {sectionCount === 1 ? "seção" : "seções"} ·{" "}
            {totalQuestions}{" "}
            {totalQuestions === 1 ? "pergunta" : "perguntas"}
          </span>
        </button>
        <TemplateStatusBadge status={row.status} />
        <RowActions row={row} onEdit={onEdit} />
      </div>

      {open && (
        <div className="border-t border-border-subtle px-4 py-4">
          {row.description && (
            <p className="mb-4 whitespace-pre-wrap text-sm text-text-secondary">
              {row.description}
            </p>
          )}

          {sectionCount === 0 ? (
            <p className="text-sm text-text-tertiary">
              Sem seções. Clique em Editar para compor o modelo.
            </p>
          ) : (
            <ol className="flex flex-col gap-3">
              {row.sections.map((s) => {
                const sectionOpen = openSections[s.sectionId] ?? false;
                const questionCount = s.questions.length;
                return (
                  <li
                    key={s.sectionId}
                    className="overflow-hidden rounded-[var(--radius-md)] border border-border-subtle bg-surface-card"
                  >
                    <button
                      type="button"
                      onClick={() => toggleSection(s.sectionId)}
                      aria-expanded={sectionOpen}
                      aria-label={
                        sectionOpen ? "Recolher seção" : "Expandir seção"
                      }
                      className="flex w-full items-center gap-2 px-3 py-3 text-left"
                    >
                      <svg
                        width="14"
                        height="14"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                        className="shrink-0 text-text-tertiary"
                        style={{
                          transform: sectionOpen
                            ? "rotate(90deg)"
                            : "rotate(0deg)",
                          transition:
                            "transform var(--duration-fast) var(--ease-out-water)",
                        }}
                      >
                        <path d="m9 18 6-6-6-6" />
                      </svg>
                      <span className="text-sm font-medium text-text-primary">
                        {s.name}
                      </span>
                      <WeightPill weight={s.weight} />
                      {!s.sectionIsActive && <InactiveSectionBadge />}
                      <span
                        className="ml-auto text-xs text-text-tertiary"
                        style={{ fontVariantNumeric: "tabular-nums" }}
                      >
                        {questionCount}{" "}
                        {questionCount === 1 ? "pergunta" : "perguntas"}
                      </span>
                    </button>
                    {sectionOpen && (
                      <div className="border-t border-border-subtle px-3 py-3">
                        {s.description && (
                          <p className="mb-2 whitespace-pre-wrap text-xs text-text-tertiary">
                            {s.description}
                          </p>
                        )}
                        {questionCount === 0 ? (
                          <p className="text-xs text-text-tertiary">
                            Sem perguntas nesta seção.
                          </p>
                        ) : (
                          <ul className="flex flex-col gap-1">
                            {s.questions.map((q) => (
                              <li
                                key={q.id}
                                className="flex items-start gap-2 text-xs"
                                style={{
                                  color: q.isActive
                                    ? "var(--text-secondary)"
                                    : "var(--text-tertiary)",
                                }}
                              >
                                <span
                                  aria-hidden="true"
                                  className="mt-1 inline-block h-1.5 w-1.5 shrink-0 rounded-full"
                                  style={{ background: "var(--sonar-500)" }}
                                />
                                <span className="flex-1 whitespace-pre-wrap">
                                  {q.text}
                                </span>
                                {!q.isActive && <InactiveQuestionBadge />}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      )}
    </div>
  );
}
