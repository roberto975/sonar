"use client";

import Link from "next/link";
import { useState } from "react";

import { Modal } from "@/components/Modal";

import type {
  QuestionRow as QuestionRowData,
  SectionOption,
  SectionWithQuestions,
} from "../queries";
import { EmpresaFilter } from "../../colaboradores/components/EmpresaFilter";
import { CreateQuestionForm } from "./CreateQuestionForm";
import { EditQuestionForm } from "./EditQuestionForm";
import { SectionBlock } from "./SectionBlock";
import { SectionMultiFilter } from "./SectionMultiFilter";

type ModalState =
  | { mode: "closed" }
  | { mode: "create"; sectionId?: string }
  | {
      mode: "edit";
      question: QuestionRowData;
      currentSection: { id: string; name: string; isActive: boolean };
    };

export function QuestionsList({
  groups,
  allSections,
  companies,
  isSuperAdmin,
  selectedCompany,
  selected,
  empresa,
}: {
  groups: SectionWithQuestions[];
  allSections: SectionOption[];
  companies: { id: string; name: string }[];
  isSuperAdmin: boolean;
  selectedCompany: string;
  selected: string[];
  empresa?: string;
}) {
  const [modal, setModal] = useState<ModalState>({ mode: "closed" });
  // Manual open/close overrides. Without an override a section is open
  // iff it is part of an active filter (filtered sections auto-expand).
  const [manualExpanded, setManualExpanded] = useState<Record<string, boolean>>(
    {},
  );

  const activeSections = allSections
    .filter((s) => s.isActive)
    .map((s) => ({ id: s.id, name: s.name }));

  function isOpen(sectionId: string): boolean {
    const override = manualExpanded[sectionId];
    if (override !== undefined) return override;
    return selected.length > 0 && selected.includes(sectionId);
  }
  function toggle(sectionId: string) {
    setManualExpanded((prev) => ({ ...prev, [sectionId]: !isOpen(sectionId) }));
  }

  // Close the modal and make sure the (possibly new) section is open,
  // so the created/edited question is visible. No navigation — the
  // action already revalidated, so the expanded layout is preserved.
  function onModalSuccess(sectionId: string) {
    setModal({ mode: "closed" });
    setManualExpanded((prev) => ({ ...prev, [sectionId]: true }));
  }

  const modalOpen = modal.mode !== "closed";
  const noSections = allSections.length === 0;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1
            className="font-extrabold text-text-primary"
            style={{ fontSize: "var(--text-2xl)", letterSpacing: "-0.02em" }}
          >
            Perguntas
          </h1>
          <p className="text-text-secondary" style={{ fontSize: "var(--text-sm)" }}>
            Banco de perguntas usadas nas pesquisas. Organize por seções
            semânticas.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setModal({ mode: "create" })}
          disabled={noSections}
          className="rounded-[var(--radius-md)] bg-sonar-500 px-4 py-2 font-medium text-text-on-accent hover:bg-sonar-700 disabled:cursor-not-allowed disabled:opacity-50"
          style={{
            fontSize: "var(--text-sm)",
            transition:
              "background-color var(--duration-fast) var(--ease-out-water)",
          }}
        >
          Nova Pergunta
        </button>
      </div>

      {isSuperAdmin && (
        <EmpresaFilter companies={companies} selected={selectedCompany} />
      )}

      {noSections ? (
        <p
          className="rounded-[var(--radius-lg)] border border-border-subtle bg-surface-card px-6 py-10 text-center text-text-secondary"
          style={{ fontSize: "var(--text-sm)" }}
        >
          Nenhuma seção ainda. Crie uma seção em{" "}
          <Link href="/admin/sections" className="text-sonar-500 hover:underline">
            Seções
          </Link>{" "}
          antes de cadastrar perguntas.
        </p>
      ) : (
        <>
          <SectionMultiFilter
            sections={allSections}
            selected={selected}
            empresa={empresa}
          />

          <div className="flex flex-col gap-3">
            {groups.map((group) => (
              <SectionBlock
                key={group.id}
                group={group}
                open={isOpen(group.id)}
                onToggle={() => toggle(group.id)}
                onEditQuestion={(question, section) =>
                  setModal({
                    mode: "edit",
                    question,
                    currentSection: {
                      id: section.id,
                      name: section.name,
                      isActive: section.isActive,
                    },
                  })
                }
                onQuickCreate={(sectionId) =>
                  setModal({ mode: "create", sectionId })
                }
              />
            ))}
          </div>
        </>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModal({ mode: "closed" })}
        title={modal.mode === "edit" ? "Editar Pergunta" : "Nova Pergunta"}
      >
        {modal.mode === "create" && (
          <CreateQuestionForm
            activeSections={activeSections}
            defaultSectionId={modal.sectionId}
            onCancel={() => setModal({ mode: "closed" })}
            onSuccess={onModalSuccess}
          />
        )}
        {modal.mode === "edit" && (
          <EditQuestionForm
            id={modal.question.id}
            defaultText={modal.question.text}
            defaultSupportsComment={modal.question.supportsComment}
            currentSection={modal.currentSection}
            activeSections={activeSections}
            onCancel={() => setModal({ mode: "closed" })}
            onSuccess={onModalSuccess}
          />
        )}
      </Modal>
    </div>
  );
}
