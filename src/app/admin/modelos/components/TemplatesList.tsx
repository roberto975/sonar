"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";

import { Modal } from "@/components/Modal";

import { EmpresaFilter } from "../../colaboradores/components/EmpresaFilter";
import type { AvailableSection, TemplateRow } from "../queries";
import { CreateTemplateForm } from "./CreateTemplateForm";
import { EditTemplateForm } from "./EditTemplateForm";
import { TemplateBlock } from "./TemplateBlock";
import { TemplateFlash } from "./TemplateFlash";

const LIST_PATH = "/admin/modelos";

type ModalState =
  | { mode: "closed" }
  | { mode: "create" }
  | { mode: "edit"; row: TemplateRow };

export function TemplatesList({
  templates,
  availableSections,
  companies,
  isSuperAdmin,
  selectedCompany,
}: {
  templates: TemplateRow[];
  availableSections: AvailableSection[];
  companies: { id: string; name: string }[];
  isSuperAdmin: boolean;
  selectedCompany: string;
}) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [showInactive, setShowInactive] = useState(false);
  const [modal, setModal] = useState<ModalState>({ mode: "closed" });
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    return templates.filter((t) => {
      const matchesSearch =
        !q ||
        t.name.toLowerCase().includes(q) ||
        (t.description?.toLowerCase().includes(q) ?? false);
      const matchesActive = showInactive || t.status !== "inactive";
      return matchesSearch && matchesActive;
    });
  }, [templates, search, showInactive]);

  function toggleExpanded(id: string) {
    setExpanded((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  function onModalSuccess() {
    const flag = modal.mode === "edit" ? "updated" : "created";
    setModal({ mode: "closed" });
    const params = new URLSearchParams();
    params.set(flag, "true");
    router.replace(`${LIST_PATH}?${params.toString()}`, { scroll: false });
  }

  const modalOpen = modal.mode !== "closed";

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1
            className="text-2xl font-extrabold text-text-primary"
            style={{ letterSpacing: "-0.02em" }}
          >
            Modelos
          </h1>
          <p className="text-sm text-text-secondary">
            Bundles de seções com pesos — definem o que cada ciclo avalia e
            como a nota final é calculada.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setModal({ mode: "create" })}
          disabled={availableSections.length === 0}
          title={
            availableSections.length === 0
              ? "Crie ao menos uma seção ativa em /admin/sections antes de montar um modelo."
              : undefined
          }
          className="rounded-[var(--radius-md)] bg-sonar-500 px-4 py-2 text-sm font-medium text-text-on-accent hover:bg-sonar-700 disabled:cursor-not-allowed disabled:opacity-50"
          style={{
            transition:
              "background-color var(--duration-fast) var(--ease-out-water)",
          }}
        >
          Novo Modelo
        </button>
      </div>

      {isSuperAdmin && (
        <EmpresaFilter companies={companies} selected={selectedCompany} />
      )}

      <TemplateFlash />

      <div className="flex flex-wrap items-center gap-4">
        <input
          type="text"
          inputMode="search"
          placeholder="Buscar por nome ou descrição..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full max-w-xs rounded-[var(--radius-md)] border border-border-default bg-surface-card text-sm text-text-primary"
          style={{ padding: "var(--input-py) var(--input-px)" }}
        />
        <label className="flex cursor-pointer items-center gap-2 text-sm text-text-secondary">
          <input
            type="checkbox"
            checked={showInactive}
            onChange={(e) => setShowInactive(e.target.checked)}
            className="accent-sonar-500"
          />
          <span>Mostrar desativados</span>
        </label>
      </div>

      {filtered.length === 0 ? (
        <p className="rounded-[var(--radius-lg)] border border-border-subtle bg-surface-card px-6 py-10 text-center text-sm text-text-secondary">
          {templates.length === 0
            ? "Nenhum modelo. Clique em “Novo Modelo” para começar."
            : "Nenhum modelo corresponde aos filtros."}
        </p>
      ) : (
        <div className="flex flex-col gap-3">
          {filtered.map((t) => (
            <TemplateBlock
              key={t.id}
              row={t}
              open={expanded[t.id] ?? false}
              onToggle={() => toggleExpanded(t.id)}
              onEdit={(row) => setModal({ mode: "edit", row })}
            />
          ))}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModal({ mode: "closed" })}
        title={modal.mode === "edit" ? "Editar Modelo" : "Novo Modelo"}
        size="xl"
      >
        {modal.mode === "create" && (
          <CreateTemplateForm
            isSuperAdmin={isSuperAdmin}
            companies={companies}
            defaultCompanyId={selectedCompany}
            availableSections={availableSections}
            onCancel={() => setModal({ mode: "closed" })}
            onSuccess={onModalSuccess}
          />
        )}
        {modal.mode === "edit" && (
          <EditTemplateForm
            id={modal.row.id}
            defaultName={modal.row.name}
            defaultDescription={modal.row.description ?? ""}
            defaultSections={modal.row.sections.map((s) => ({
              sectionId: s.sectionId,
              weight: s.weight,
            }))}
            availableSections={availableSections}
            preloadedSections={modal.row.sections.map((s) => ({
              id: s.sectionId,
              name: s.name,
              description: s.description,
              displayOrder: s.displayOrder,
              questions: s.questions.filter((q) => q.isActive),
              isActive: s.sectionIsActive,
            }))}
            onCancel={() => setModal({ mode: "closed" })}
            onSuccess={onModalSuccess}
          />
        )}
      </Modal>
    </div>
  );
}
