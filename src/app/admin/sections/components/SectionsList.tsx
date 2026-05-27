"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";

import { truncateWithEllipsis } from "@/lib/strings";
import { Modal } from "@/components/Modal";

import { moveSectionDown, moveSectionUp, toggleSectionActive } from "../actions";
import type {
  SectionRow,
  SectionSortKey,
  SectionStatus,
  SortDir,
} from "../queries";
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
      className="inline-block whitespace-nowrap rounded-[var(--radius-sm)] border px-2 py-0.5"
      style={{
        fontSize: "var(--text-xs)",
        color: token,
        background: `color-mix(in oklab, ${token} 12%, transparent)`,
        borderColor: `color-mix(in oklab, ${token} 28%, transparent)`,
      }}
    >
      {status === "active" ? "Ativa" : "Desativada"}
    </span>
  );
}

function SortArrow({ dir }: { dir: SortDir }) {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.25"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {dir === "asc" ? <path d="m6 15 6-6 6 6" /> : <path d="m6 9 6 6 6-6" />}
    </svg>
  );
}

function SortableHeader({
  col,
  label,
  sort,
  dir,
  empresa,
  align,
}: {
  col: SectionSortKey;
  label: string;
  sort: SectionSortKey;
  dir: SortDir;
  empresa?: string;
  align?: "right";
}) {
  const active = sort === col;
  const nextDir: SortDir = active && dir === "asc" ? "desc" : "asc";
  const params = new URLSearchParams();
  params.set("sort", col);
  params.set("dir", nextDir);
  if (empresa) params.set("empresa", empresa);

  return (
    <th className={`px-4 py-3 font-medium ${align === "right" ? "text-right" : ""}`}>
      <Link
        href={`${LIST_PATH}?${params.toString()}`}
        scroll={false}
        aria-label={`Ordenar por ${label}, ${nextDir === "asc" ? "crescente" : "decrescente"}`}
        className={
          active
            ? "inline-flex items-center gap-1 text-text-primary"
            : "inline-flex items-center gap-1 transition-colors hover:text-text-primary"
        }
      >
        {label}
        {active ? <SortArrow dir={dir} /> : null}
      </Link>
    </th>
  );
}

/** ↑/↓ reorder. Each is a tiny inline <form> hitting moveSectionUp/Down
 *  (which swap display_order and snap the list to Ordem ASC). Disabled
 *  at the display_order extremes (global min/max across the company). */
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
    <div
      className="flex items-center justify-end gap-2"
      style={{ fontSize: "var(--text-xs)" }}
    >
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

type ModalState =
  | { mode: "closed" }
  | { mode: "create" }
  | { mode: "edit"; row: SectionRow };

export function SectionsList({
  sections,
  companies,
  isSuperAdmin,
  selectedCompany,
  sort,
  dir,
  empresa,
}: {
  sections: SectionRow[];
  companies: { id: string; name: string }[];
  isSuperAdmin: boolean;
  selectedCompany: string;
  sort: SectionSortKey;
  dir: SortDir;
  empresa?: string;
}) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [showInactive, setShowInactive] = useState(false);
  const [modal, setModal] = useState<ModalState>({ mode: "closed" });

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

  function onModalSuccess() {
    const flag = modal.mode === "edit" ? "updated" : "created";
    setModal({ mode: "closed" });
    const params = new URLSearchParams();
    params.set(flag, "true");
    params.set("sort", sort);
    params.set("dir", dir);
    if (empresa) params.set("empresa", empresa);
    router.replace(`${LIST_PATH}?${params.toString()}`, { scroll: false });
  }

  const modalOpen = modal.mode !== "closed";

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1
            className="font-extrabold text-text-primary"
            style={{ fontSize: "var(--text-2xl)", letterSpacing: "-0.02em" }}
          >
            Seções
          </h1>
          <p className="text-text-secondary" style={{ fontSize: "var(--text-sm)" }}>
            Categorias semânticas pra agrupar perguntas (ex.: Comportamentais,
            Técnicas, Liderança).
          </p>
        </div>
        <button
          type="button"
          onClick={() => setModal({ mode: "create" })}
          className="rounded-[var(--radius-md)] bg-sonar-500 px-4 py-2 font-medium text-text-on-accent hover:bg-sonar-700"
          style={{
            fontSize: "var(--text-sm)",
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
          className="w-full max-w-xs rounded-[var(--radius-md)] border border-border-default bg-surface-card text-text-primary"
          style={{
            fontSize: "var(--text-sm)",
            padding: "var(--input-py) var(--input-px)",
          }}
        />
        <label
          className="flex cursor-pointer items-center gap-2 text-text-secondary"
          style={{ fontSize: "var(--text-sm)" }}
        >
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
        <p
          className="rounded-[var(--radius-lg)] border border-border-subtle bg-surface-card px-6 py-10 text-center text-text-secondary"
          style={{ fontSize: "var(--text-sm)" }}
        >
          {sections.length === 0
            ? "Nenhuma seção. Clique em “Nova Seção” para começar."
            : "Nenhuma seção corresponde aos filtros."}
        </p>
      ) : (
        <div className="rounded-[var(--radius-lg)] border border-border-subtle">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr
                className="border-b border-border-subtle bg-surface-shallow text-text-secondary"
                style={{ fontSize: "var(--text-xs)" }}
              >
                <SortableHeader col="name" label="Nome" sort={sort} dir={dir} empresa={empresa} />
                <SortableHeader col="description" label="Descrição" sort={sort} dir={dir} empresa={empresa} />
                <SortableHeader col="displayOrder" label="Ordem" sort={sort} dir={dir} empresa={empresa} align="right" />
                <SortableHeader col="status" label="Status" sort={sort} dir={dir} empresa={empresa} />
                <th className="px-4 py-3 text-right font-medium">Ações</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((s) => (
                <tr
                  key={s.id}
                  className="border-b border-border-subtle last:border-0"
                  style={{ fontSize: "var(--text-sm)" }}
                >
                  <td className="px-4 py-3 text-text-primary" title={s.name}>
                    {truncateWithEllipsis(s.name)}
                  </td>
                  <td
                    className="px-4 py-3 text-text-secondary"
                    title={s.description ?? undefined}
                  >
                    {truncateWithEllipsis(s.description)}
                  </td>
                  <td
                    className="px-4 py-3 text-right text-text-secondary"
                    style={{ fontVariantNumeric: "tabular-nums" }}
                  >
                    {s.displayOrder}
                  </td>
                  <td className="px-4 py-3">
                    <SectionStatusBadge status={s.status} />
                  </td>
                  <td className="px-4 py-3">
                    <RowActions
                      row={s}
                      isFirst={s.displayOrder === minOrder}
                      isLast={s.displayOrder === maxOrder}
                      onEdit={(row) => setModal({ mode: "edit", row })}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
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
