"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";

import { truncateWithEllipsis } from "@/lib/strings";
import { Modal } from "@/components/Modal";

import { toggleScaleActive } from "../actions";
import type { ScaleRow, ScaleSortKey, ScaleStatus, SortDir } from "../queries";
import { EmpresaFilter } from "../../colaboradores/components/EmpresaFilter";
import { ScaleFlash } from "./ScaleFlash";
import { ScaleForm } from "./ScaleForm";

const LIST_PATH = "/admin/escalas";

/** Status pill (Ativa / Arquivada), mirroring categorias. */
function ScaleStatusBadge({ status }: { status: ScaleStatus }) {
  const token =
    status === "active" ? "var(--color-success)" : "var(--color-warning)";
  const label = status === "active" ? "Ativa" : "Arquivada";
  return (
    <span
      className="inline-block whitespace-nowrap rounded-[var(--radius-sm)] border px-2 py-0.5 text-xs"
      style={{
        color: token,
        background: `color-mix(in oklab, ${token} 12%, transparent)`,
        borderColor: `color-mix(in oklab, ${token} 28%, transparent)`,
      }}
    >
      {label}
    </span>
  );
}

/** Origem pill: "Sistema" (the 3 seeded defaults, view-only) vs "Manual"
 *  (admin customs). Same recipe as categorias' OrigemBadge. */
function OrigemBadge({ isSystem }: { isSystem: boolean }) {
  const token = isSystem ? "var(--sonar-500)" : "var(--color-info)";
  const textToken = isSystem ? "var(--sonar-700)" : "var(--color-info)";
  return (
    <span
      className="inline-block whitespace-nowrap rounded-[var(--radius-sm)] border px-2 py-0.5 text-xs"
      style={{
        color: textToken,
        background: `color-mix(in oklab, ${token} 12%, transparent)`,
        borderColor: `color-mix(in oklab, ${token} 28%, transparent)`,
      }}
    >
      {isSystem ? "Sistema" : "Manual"}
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
}: {
  col: ScaleSortKey;
  label: string;
  sort: ScaleSortKey;
  dir: SortDir;
}) {
  const active = sort === col;
  const nextDir: SortDir = active && dir === "asc" ? "desc" : "asc";
  const params = new URLSearchParams();
  params.set("sort", col);
  params.set("dir", nextDir);

  return (
    <th className="px-4 py-3 font-medium">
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

/** The 5 ordered labels as compact chips — the "veja as opções de cada
 *  escala" the screen exists for. */
function LabelChips({ labels }: { labels: string[] }) {
  return (
    <div className="flex flex-wrap gap-1">
      {labels.map((label, i) => (
        <span
          key={i}
          className="whitespace-nowrap rounded-[var(--radius-sm)] border border-border-subtle bg-surface-shallow px-1.5 py-0.5 text-[11px] text-text-secondary"
        >
          {label}
        </span>
      ))}
    </div>
  );
}

function RowActions({
  row,
  onEdit,
}: {
  row: ScaleRow;
  onEdit: (row: ScaleRow) => void;
}) {
  const toggleToken = row.isActive
    ? "var(--color-danger)"
    : "var(--color-success)";
  const toggleLabel = row.isActive ? "Arquivar" : "Reativar";
  const confirmMessage = row.isActive
    ? "Arquivar esta escala? Ela deixa de aparecer ao criar novas pesquisas; ciclos existentes continuam funcionando (cada um já congelou sua escala). Você pode reativar depois."
    : "Reativar esta escala? Ela volta a aparecer ao criar novas pesquisas.";

  // System scales are view-only — both actions are disabled, and the 5
  // labels are already visible in the Opções column.
  if (row.isSystem) {
    return (
      <div className="flex items-center justify-end gap-2 text-xs">
        <button
          type="button"
          disabled
          title="Escalas padrão não podem ser editadas."
          className="cursor-not-allowed rounded-[var(--radius-sm)] border border-border-default px-2 py-1 text-text-tertiary opacity-60"
        >
          Editar
        </button>
        <button
          type="button"
          disabled
          title="Escalas padrão não podem ser arquivadas."
          className="cursor-not-allowed rounded-[var(--radius-sm)] border border-border-default px-2 py-1 text-text-tertiary opacity-60"
        >
          Arquivar
        </button>
      </div>
    );
  }

  return (
    <div className="flex items-center justify-end gap-2 text-xs">
      <button
        type="button"
        onClick={() => onEdit(row)}
        className="rounded-[var(--radius-sm)] border border-border-default px-2 py-1 text-text-secondary transition-colors hover:text-text-primary"
      >
        Editar
      </button>
      <form
        action={toggleScaleActive}
        onSubmit={(e) => {
          if (!window.confirm(confirmMessage)) e.preventDefault();
        }}
      >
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
          {toggleLabel}
        </button>
      </form>
    </div>
  );
}

type ModalState =
  | { mode: "closed" }
  | { mode: "create" }
  | { mode: "edit"; row: ScaleRow };

export function ScalesList({
  scaleRows,
  companies,
  isSuperAdmin,
  selectedCompany,
  sort,
  dir,
}: {
  scaleRows: ScaleRow[];
  companies: { id: string; name: string }[];
  isSuperAdmin: boolean;
  selectedCompany: string;
  sort: ScaleSortKey;
  dir: SortDir;
}) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [showInactive, setShowInactive] = useState(false);
  const [modal, setModal] = useState<ModalState>({ mode: "closed" });

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    return scaleRows.filter((s) => {
      const matchesSearch =
        !q ||
        s.name.toLowerCase().includes(q) ||
        s.labels.some((l) => l.toLowerCase().includes(q));
      const matchesActive = showInactive || s.status !== "inactive";
      return matchesSearch && matchesActive;
    });
  }, [scaleRows, search, showInactive]);

  function onModalSuccess() {
    const flag = modal.mode === "edit" ? "updated" : "created";
    setModal({ mode: "closed" });
    const params = new URLSearchParams();
    params.set(flag, "true");
    params.set("sort", sort);
    params.set("dir", dir);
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
            Escalas
          </h1>
          <p className="text-sm text-text-secondary">
            Defina as opções de resposta das pesquisas (cada escala tem 5
            níveis). Ao criar um ciclo você escolhe qual escala usar.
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
          Nova Escala
        </button>
      </div>

      {isSuperAdmin && (
        <EmpresaFilter companies={companies} selected={selectedCompany} />
      )}

      <ScaleFlash />

      <div className="flex flex-wrap items-center gap-4">
        <input
          type="text"
          inputMode="search"
          placeholder="Buscar por nome ou rótulo..."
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
          <span>Mostrar arquivadas</span>
        </label>
      </div>

      {filtered.length === 0 ? (
        <p className="rounded-[var(--radius-lg)] border border-border-subtle bg-surface-card px-6 py-10 text-center text-sm text-text-secondary">
          {scaleRows.length === 0
            ? "Nenhuma escala. Clique em “Nova Escala” para começar."
            : "Nenhuma escala corresponde aos filtros."}
        </p>
      ) : (
        <div className="rounded-[var(--radius-lg)] border border-border-subtle">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-border-subtle bg-surface-shallow text-xs text-text-secondary">
                <SortableHeader col="name" label="Nome" sort={sort} dir={dir} />
                <th className="px-4 py-3 font-medium">Opções</th>
                <th className="px-4 py-3 font-medium">Origem</th>
                <SortableHeader
                  col="status"
                  label="Status"
                  sort={sort}
                  dir={dir}
                />
                <th className="px-4 py-3 text-right font-medium">Ações</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((s) => (
                <tr
                  key={s.id}
                  className="border-b border-border-subtle text-sm last:border-0 align-top"
                >
                  <td
                    className="px-4 py-3 font-medium text-text-primary"
                    title={s.name}
                  >
                    {truncateWithEllipsis(s.name)}
                  </td>
                  <td className="px-4 py-3">
                    <LabelChips labels={s.labels} />
                  </td>
                  <td className="px-4 py-3">
                    <OrigemBadge isSystem={s.isSystem} />
                  </td>
                  <td className="px-4 py-3">
                    <ScaleStatusBadge status={s.status} />
                  </td>
                  <td className="px-4 py-3">
                    <RowActions
                      row={s}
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
        title={modal.mode === "edit" ? "Editar Escala" : "Nova Escala"}
      >
        {modalOpen && (
          <ScaleForm
            mode={modal.mode === "edit" ? "edit" : "create"}
            row={modal.mode === "edit" ? modal.row : null}
            isSuperAdmin={isSuperAdmin}
            companies={companies}
            defaultCompanyId={selectedCompany}
            onCancel={() => setModal({ mode: "closed" })}
            onSuccess={onModalSuccess}
          />
        )}
      </Modal>
    </div>
  );
}
