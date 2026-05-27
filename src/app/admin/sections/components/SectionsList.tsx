"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";

import { Modal } from "@/components/Modal";

import { moveSectionDown, moveSectionUp, toggleSectionActive } from "../actions";
import type { SectionRow, SectionStatus } from "../queries";
import { EmpresaFilter } from "../../colaboradores/components/EmpresaFilter";
import { CreateSectionForm } from "./CreateSectionForm";
import { EditSectionForm } from "./EditSectionForm";
import { SectionFlash } from "./SectionFlash";

const LIST_PATH = "/admin/sections";

function SectionStatusBadge({ status }: { status: SectionStatus }) {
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
      {status === "active" ? "Ativa" : "Desativada"}
    </span>
  );
}

/** ↑/↓ reorder. Each is a tiny inline <form> hitting moveSectionUp/Down
 *  (which swap display_order). Disabled at the display_order extremes
 *  (global min/max across the company, not the filtered view). */
function ReorderButtons({
  id,
  isFirst,
  isLast,
}: {
  id: string;
  isFirst: boolean;
  isLast: boolean;
}) {
  const btn =
    "inline-flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] border border-border-default text-text-secondary transition-colors hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:text-text-secondary";
  return (
    <div className="flex items-center gap-1">
      <form action={moveSectionUp}>
        <input type="hidden" name="id" value={id} />
        <button type="submit" disabled={isFirst} aria-label="Mover para cima" className={btn}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m6 15 6-6 6 6" />
          </svg>
        </button>
      </form>
      <form action={moveSectionDown}>
        <input type="hidden" name="id" value={id} />
        <button type="submit" disabled={isLast} aria-label="Mover para baixo" className={btn}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m6 9 6 6 6-6" />
          </svg>
        </button>
      </form>
    </div>
  );
}

function RowActions({
  row,
  isFirst,
  isLast,
  onEdit,
}: {
  row: SectionRow;
  isFirst: boolean;
  isLast: boolean;
  onEdit: (row: SectionRow) => void;
}) {
  const toggleToken = row.isActive
    ? "var(--color-danger)"
    : "var(--color-success)";
  return (
    <div className="flex items-center gap-2 text-xs">
      <button
        type="button"
        onClick={() => onEdit(row)}
        className="rounded-[var(--radius-sm)] border border-border-default px-2 py-1 text-text-secondary transition-colors hover:text-text-primary"
      >
        Editar
      </button>
      <form action={toggleSectionActive}>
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
      <ReorderButtons id={row.id} isFirst={isFirst} isLast={isLast} />
    </div>
  );
}

/**
 * One collapsible card per section (mirrors the layout of /admin/questions
 * — sections are visual blocks, not table rows). Header always visible
 * with name, ordem, status, and row actions; expanding reveals the
 * description. Stopping propagation on the actions zone is important so
 * clicking Editar / Desativar / ↑↓ doesn't also toggle the card.
 */
function SectionCard({
  row,
  isFirst,
  isLast,
  open,
  onToggle,
  onEdit,
}: {
  row: SectionRow;
  isFirst: boolean;
  isLast: boolean;
  open: boolean;
  onToggle: () => void;
  onEdit: (row: SectionRow) => void;
}) {
  return (
    <div
      className="overflow-hidden rounded-[var(--radius-lg)] border border-border-subtle"
      style={{
        background: row.isActive ? "var(--surface-card)" : "var(--surface-shallow)",
      }}
    >
      <div className="flex items-center gap-3 px-4 py-3">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          aria-label={open ? "Recolher seção" : "Expandir seção"}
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
              transition: "transform var(--duration-fast) var(--ease-out-water)",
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
            title="Ordem de exibição"
          >
            #{row.displayOrder}
          </span>
        </button>
        <SectionStatusBadge status={row.status} />
        <RowActions row={row} isFirst={isFirst} isLast={isLast} onEdit={onEdit} />
      </div>

      {open && (
        <div className="border-t border-border-subtle px-4 py-3">
          {row.description ? (
            <p className="whitespace-pre-wrap text-sm text-text-secondary">
              {row.description}
            </p>
          ) : (
            <p className="text-sm text-text-tertiary">Sem descrição.</p>
          )}
        </div>
      )}
    </div>
  );
}

type ModalState =
  | { mode: "closed" }
  | { mode: "create" }
  | { mode: "edit"; row: SectionRow };

export function SectionsList({
  sections,
  companies,
  isSuperAdmin,
  selectedCompany,
}: {
  sections: SectionRow[];
  companies: { id: string; name: string }[];
  isSuperAdmin: boolean;
  selectedCompany: string;
}) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [showInactive, setShowInactive] = useState(false);
  const [modal, setModal] = useState<ModalState>({ mode: "closed" });
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  // Reorder extremes are global (over all sections by display_order),
  // independent of the search/show filters below.
  const minOrder = sections.length
    ? Math.min(...sections.map((s) => s.displayOrder))
    : 0;
  const maxOrder = sections.length
    ? Math.max(...sections.map((s) => s.displayOrder))
    : 0;

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    return sections.filter((s) => {
      const matchesSearch =
        !q ||
        s.name.toLowerCase().includes(q) ||
        (s.description?.toLowerCase().includes(q) ?? false);
      const matchesActive = showInactive || s.status !== "inactive";
      return matchesSearch && matchesActive;
    });
  }, [sections, search, showInactive]);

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
            Seções
          </h1>
          <p className="text-sm text-text-secondary">
            Categorias semânticas pra agrupar perguntas (ex.: Comportamentais,
            Técnicas, Liderança).
          </p>
        </div>
        <button
          type="button"
          onClick={() => setModal({ mode: "create" })}
          className="rounded-[var(--radius-md)] bg-sonar-500 px-4 py-2 text-sm font-medium text-text-on-accent hover:bg-sonar-700"
          style={{
            transition:
              "background-color var(--duration-fast) var(--ease-out-water)",
          }}
        >
          Nova Seção
        </button>
      </div>

      {isSuperAdmin && (
        <EmpresaFilter companies={companies} selected={selectedCompany} />
      )}

      <SectionFlash />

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
          <span>Mostrar desativadas</span>
        </label>
      </div>

      {filtered.length === 0 ? (
        <p className="rounded-[var(--radius-lg)] border border-border-subtle bg-surface-card px-6 py-10 text-center text-sm text-text-secondary">
          {sections.length === 0
            ? "Nenhuma seção. Clique em “Nova Seção” para começar."
            : "Nenhuma seção corresponde aos filtros."}
        </p>
      ) : (
        <div className="flex flex-col gap-3">
          {filtered.map((s) => (
            <SectionCard
              key={s.id}
              row={s}
              isFirst={s.displayOrder === minOrder}
              isLast={s.displayOrder === maxOrder}
              open={expanded[s.id] ?? false}
              onToggle={() => toggleExpanded(s.id)}
              onEdit={(row) => setModal({ mode: "edit", row })}
            />
          ))}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModal({ mode: "closed" })}
        title={modal.mode === "edit" ? "Editar Seção" : "Nova Seção"}
      >
        {modal.mode === "create" && (
          <CreateSectionForm
            isSuperAdmin={isSuperAdmin}
            companies={companies}
            defaultCompanyId={selectedCompany}
            onCancel={() => setModal({ mode: "closed" })}
            onSuccess={onModalSuccess}
          />
        )}
        {modal.mode === "edit" && (
          <EditSectionForm
            id={modal.row.id}
            defaultName={modal.row.name}
            defaultDescription={modal.row.description ?? ""}
            defaultDisplayOrder={modal.row.displayOrder}
            onCancel={() => setModal({ mode: "closed" })}
            onSuccess={onModalSuccess}
          />
        )}
      </Modal>
    </div>
  );
}
