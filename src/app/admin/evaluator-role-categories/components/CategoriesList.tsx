"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";

import { truncateWithEllipsis } from "@/lib/strings";
import { Modal } from "@/components/Modal";

import { toggleCategoryActive } from "../actions";
import type {
  CategoryRow,
  CategorySortKey,
  CategoryStatus,
  SortDir,
} from "../queries";
import { EmpresaFilter } from "../../colaboradores/components/EmpresaFilter";
import { CategoryFlash } from "./CategoryFlash";
import { CategoryForm } from "./CategoryForm";

const LIST_PATH = "/admin/evaluator-role-categories";

/** Status pill (Ativa / Desativada), mirroring colaboradores'
 *  StatusBadge inline recipe (color-mix over a token). */
function CategoryStatusBadge({ status }: { status: CategoryStatus }) {
  const token =
    status === "active" ? "var(--color-success)" : "var(--color-warning)";
  const label = status === "active" ? "Ativa" : "Desativada";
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
      {label}
    </span>
  );
}

/** Origem pill: "Sistema" (the 4 seeded defaults, locked) vs "Manual"
 *  (admin-created customs). Sistema keeps the sonar tint; Manual uses
 *  --color-info (the closest "azul claro" in the token palette — the
 *  brand is teal, so there is no truer blue to reach for). Same
 *  color-mix recipe as the status pill. */
function OrigemBadge({ isSystem }: { isSystem: boolean }) {
  const token = isSystem ? "var(--sonar-500)" : "var(--color-info)";
  const textToken = isSystem ? "var(--sonar-700)" : "var(--color-info)";
  return (
    <span
      className="inline-block whitespace-nowrap rounded-[var(--radius-sm)] border px-2 py-0.5"
      style={{
        fontSize: "var(--text-xs)",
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

/** Sortable column header — same behavior as colaboradores: Link that
 *  flips ?sort/?dir (active column toggles asc↔desc), preserving
 *  ?empresa=. Server-side ORDER BY does the work. */
function SortableHeader({
  col,
  label,
  sort,
  dir,
  empresa,
  align,
}: {
  col: CategorySortKey;
  label: string;
  sort: CategorySortKey;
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

  // <Link> (not a button) so the hover matches colaboradores exactly —
  // an anchor gives the pointer cursor + the same hover:text shift.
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

function RowActions({
  row,
  onEdit,
}: {
  row: CategoryRow;
  onEdit: (row: CategoryRow) => void;
}) {
  const toggleToken = row.isActive
    ? "var(--color-danger)"
    : "var(--color-success)";
  const toggleLabel = row.isActive ? "Desativar" : "Reativar";
  const confirmMessage = row.isActive
    ? "Desativar esta categoria? Ela deixa de aparecer ao criar novas pesquisas; ciclos existentes continuam funcionando. Você pode reativar depois."
    : "Reativar esta categoria? Ela volta a aparecer ao criar novas pesquisas.";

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

      {row.isSystem ? (
        <button
          type="button"
          disabled
          title="Categorias padrão não podem ser desativadas."
          className="cursor-not-allowed rounded-[var(--radius-sm)] border border-border-default px-2 py-1 text-text-tertiary opacity-60"
        >
          Desativar
        </button>
      ) : (
        <form
          action={toggleCategoryActive}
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
      )}
    </div>
  );
}

type ModalState =
  | { mode: "closed" }
  | { mode: "create" }
  | { mode: "edit"; row: CategoryRow };

export function CategoriesList({
  categories,
  companies,
  isSuperAdmin,
  selectedCompany,
  sort,
  dir,
  empresa,
}: {
  categories: CategoryRow[];
  companies: { id: string; name: string }[];
  isSuperAdmin: boolean;
  selectedCompany: string;
  sort: CategorySortKey;
  dir: SortDir;
  empresa?: string;
}) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [showInactive, setShowInactive] = useState(false);
  const [modal, setModal] = useState<ModalState>({ mode: "closed" });

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    return categories.filter((c) => {
      const matchesSearch =
        !q ||
        c.displayName.toLowerCase().includes(q) ||
        c.slug.toLowerCase().includes(q);
      const matchesActive = showInactive || c.status !== "inactive";
      return matchesSearch && matchesActive;
    });
  }, [categories, search, showInactive]);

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
            Categorias de Avaliadores
          </h1>
          <p className="text-text-secondary" style={{ fontSize: "var(--text-sm)" }}>
            Defina os papéis de quem avalia (pares, líderes, gestores, ou
            categorias personalizadas).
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
          Nova Categoria
        </button>
      </div>

      {isSuperAdmin && (
        <EmpresaFilter companies={companies} selected={selectedCompany} />
      )}

      <CategoryFlash />

      <div className="flex flex-wrap items-center gap-4">
        <input
          type="text"
          inputMode="search"
          placeholder="Buscar por nome ou identificador..."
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
          {categories.length === 0
            ? "Nenhuma categoria. Clique em “Nova Categoria” para começar."
            : "Nenhuma categoria corresponde aos filtros."}
        </p>
      ) : (
        <div className="rounded-[var(--radius-lg)] border border-border-subtle">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr
                className="border-b border-border-subtle bg-surface-shallow text-text-secondary"
                style={{ fontSize: "var(--text-xs)" }}
              >
                <SortableHeader col="displayName" label="Nome" sort={sort} dir={dir} empresa={empresa} />
                <SortableHeader col="slug" label="Identificador" sort={sort} dir={dir} empresa={empresa} />
                <SortableHeader col="hierarchyLevel" label="Nível" sort={sort} dir={dir} empresa={empresa} align="right" />
                <th className="px-4 py-3 font-medium">Origem</th>
                <SortableHeader col="status" label="Status" sort={sort} dir={dir} empresa={empresa} />
                <th className="px-4 py-3 text-right font-medium">Ações</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((c) => (
                <tr
                  key={c.id}
                  className="border-b border-border-subtle last:border-0"
                  style={{ fontSize: "var(--text-sm)" }}
                >
                  <td
                    className="px-4 py-3 text-text-primary"
                    title={c.displayName}
                  >
                    {truncateWithEllipsis(c.displayName)}
                  </td>
                  <td
                    className="px-4 py-3 text-text-tertiary"
                    style={{ fontFamily: "var(--font-mono)", fontSize: "var(--text-xs)" }}
                    title={c.slug}
                  >
                    {truncateWithEllipsis(c.slug)}
                  </td>
                  <td
                    className="px-4 py-3 text-right text-text-secondary"
                    style={{ fontVariantNumeric: "tabular-nums" }}
                  >
                    {c.hierarchyLevel}
                  </td>
                  <td className="px-4 py-3">
                    <OrigemBadge isSystem={c.isSystem} />
                  </td>
                  <td className="px-4 py-3">
                    <CategoryStatusBadge status={c.status} />
                  </td>
                  <td className="px-4 py-3">
                    <RowActions row={c} onEdit={(row) => setModal({ mode: "edit", row })} />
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
        title={modal.mode === "edit" ? "Editar Categoria" : "Nova Categoria de Avaliador"}
      >
        {modalOpen && (
          <CategoryForm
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
