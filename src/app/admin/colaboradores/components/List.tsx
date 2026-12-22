"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import { Modal } from "@/components/Modal";
import { formatDateBRT } from "@/lib/dates";
import { truncateWithEllipsis } from "@/lib/strings";

import { memberEditLocks } from "../edit-locks";
import type { MemberRow, MemberSortKey, SortDir } from "../queries";
import { CreateMemberForm } from "./CreateMemberForm";
import { EditMemberForm } from "./EditMemberForm";
import { EmpresaFilter } from "./EmpresaFilter";
import { FlashMessage } from "./FlashMessage";
import { GrantAdminButton } from "./GrantAdminButton";
import { ImportMembersForm } from "./ImportMembersForm";
import { ResendOnboardingButton } from "./ResendOnboardingButton";
import { SearchBox } from "./SearchBox";
import { StatusBadge } from "./StatusBadge";
import { ToggleActiveButton } from "./ToggleActiveButton";
import { ToggleInativos } from "./ToggleInativos";

const LIST_PATH = "/admin/colaboradores";

/**
 * Colaboradores table (Client Component).
 *
 * Receives the full member array for the company in scope; search +
 * active/inactive filtering is in memory (instant at 10–100 per
 * company). Company scope (super_admin) still changes server-side
 * via the sonar_admin_company cookie (page re-fetches), which is why
 * EmpresaFilter stays separate.
 *
 * Per-row actions are now live (Gate 3B), status-derived per D5:
 *   - pending  (active, !onboarded): Editar · Reenviar (stubbed)
 *   - active   (active,  onboarded): Editar · Desativar
 *   - inactive (!active, onboarded): Editar · Reativar
 *   - inactive (!active, !onboarded): Editar · Reenviar (stubbed)
 * ToggleActiveButton/ResendOnboardingButton each self-hide on
 * onboardingCompleted, so the right pair shows without branching
 * here. Nome/E-mail/Criado por are truncated (full value in title).
 * The super_admin also gets "Tornar admin" on active member rows
 * (board request 21/12/2026).
 */

/** Inline role pill: Admin highlighted (sonar), Membro subtle. */
function RoleBadge({ role }: { role: MemberRow["role"] }) {
  if (role === "admin") {
    return (
      <span
        className="inline-block whitespace-nowrap rounded-[var(--radius-sm)] border px-2 py-0.5 text-xs"
        style={{
          color: "var(--sonar-700)",
          background: "color-mix(in oklab, var(--sonar-500) 12%, transparent)",
          borderColor: "color-mix(in oklab, var(--sonar-500) 28%, transparent)",
        }}
      >
        Admin
      </span>
    );
  }
  return (
    <span className="inline-block whitespace-nowrap rounded-[var(--radius-sm)] border border-border-default px-2 py-0.5 text-xs text-text-tertiary">
      Membro
    </span>
  );
}

function RowActions({
  member,
  canManage,
  canGrantAdmin,
  onEdit,
}: {
  member: MemberRow;
  canManage: boolean;
  /** The actor is the super_admin and the row is an active member. */
  canGrantAdmin: boolean;
  onEdit: (member: MemberRow) => void;
}) {
  // An admin row, for a non-super_admin actor: only the job title and the
  // direct leader can be edited (decision 09/12/2026, so an evaluated
  // admin has a title in the cycle). Activating, deactivating and the
  // rest stay with the super_admin ("só super_admin gerencia admins").
  // The server actions enforce the same boundary.
  if (!canManage) {
    return (
      <div className="flex items-center justify-end text-xs">
        <button
          type="button"
          onClick={() => onEdit(member)}
          title="Cargo e líder direto. O restante é alterado pelo suporte do Sonar."
          className="rounded-[var(--radius-sm)] border border-border-default px-2 py-1 text-text-secondary transition-colors hover:text-text-primary"
        >
          Editar cargo
        </button>
      </div>
    );
  }
  return (
    <div className="flex items-center justify-end gap-2 text-xs">
      <button
        type="button"
        onClick={() => onEdit(member)}
        className="rounded-[var(--radius-sm)] border border-border-default px-2 py-1 text-text-secondary transition-colors hover:text-text-primary"
      >
        Editar
      </button>
      <ToggleActiveButton
        memberId={member.id}
        isActive={member.isActive}
        onboardingCompleted={member.onboardingCompleted}
      />
      <ResendOnboardingButton
        memberId={member.id}
        onboardingCompleted={member.onboardingCompleted}
      />
      {canGrantAdmin && (
        <GrantAdminButton memberId={member.id} memberName={member.name} />
      )}
    </div>
  );
}

/** Sort direction chevron — up for asc, down for desc. Only rendered
 *  on the active column. Inline SVG, the codebase convention. */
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

/** A sortable column header. Renders a Link that flips the URL's
 *  ?sort/?dir; clicking the active column toggles asc↔desc, clicking
 *  another column starts at asc. Server-side ORDER BY does the actual
 *  ordering — the Link just steers the param. (Company scope lives in
 *  the sonar_admin_company cookie, not the URL.) */
function SortableHeader({
  col,
  label,
  sort,
  dir,
}: {
  col: MemberSortKey;
  label: string;
  sort: MemberSortKey;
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
        href={`/admin/colaboradores?${params.toString()}`}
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

type ModalState =
  | { mode: "closed" }
  | { mode: "create" }
  | { mode: "import" }
  | { mode: "edit"; row: MemberRow };

export function List({
  members,
  companies,
  isSuperAdmin,
  selectedCompany,
  companyId,
  companyName,
  sort,
  dir,
}: {
  members: MemberRow[];
  companies: { id: string; name: string }[];
  isSuperAdmin: boolean;
  selectedCompany: string;
  companyId: string;
  companyName: string | null;
  sort: MemberSortKey;
  dir: SortDir;
}) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [showInactive, setShowInactive] = useState(false);
  const [modal, setModal] = useState<ModalState>({ mode: "closed" });
  const [importMenuOpen, setImportMenuOpen] = useState(false);

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    return members.filter((m) => {
      const matchesSearch =
        !q ||
        m.name.toLowerCase().includes(q) ||
        m.email.toLowerCase().includes(q) ||
        (m.jobTitle ?? "").toLowerCase().includes(q);
      const matchesActive = showInactive || m.status !== "inactive";
      return matchesSearch && matchesActive;
    });
  }, [members, search, showInactive]);

  // Direct-leader choices (M0040): the company's active people, by name.
  const leaderOptions = useMemo(
    () =>
      members
        .filter((m) => m.isActive)
        .map((m) => ({ id: m.id, name: m.name }))
        .sort((a, b) => a.name.localeCompare(b.name, "pt-BR")),
    [members],
  );
  const leaderNameById = useMemo(
    () => new Map(members.map((m) => [m.id, m.name])),
    [members],
  );

  /** Leader choices when editing `row`: never the person themself, and the
   *  current leader stays listed even if deactivated, so saving the form
   *  does not drop the link by accident. */
  function leaderOptionsFor(row: MemberRow) {
    const options = leaderOptions.filter((o) => o.id !== row.id);
    const current = row.directLeaderId;
    if (current && !options.some((o) => o.id === current)) {
      options.push({
        id: current,
        name: `${leaderNameById.get(current) ?? "—"} (desativado)`,
      });
    }
    return options;
  }

  function onModalSuccess() {
    const flag = modal.mode === "edit" ? "updated" : "created";
    setModal({ mode: "closed" });
    const params = new URLSearchParams();
    params.set(flag, "true");
    params.set("sort", sort);
    params.set("dir", dir);
    router.replace(`${LIST_PATH}?${params.toString()}`, { scroll: false });
  }

  function onImportSuccess() {
    setModal({ mode: "closed" });
    // Re-run the server component so the freshly imported rows appear.
    router.refresh();
  }

  const modalOpen = modal.mode !== "closed";

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1
          className="text-2xl font-extrabold text-text-primary"
          style={{ letterSpacing: "-0.02em" }}
        >
          Colaboradores
        </h1>
        <div className="flex items-center gap-2">
          <div className="relative">
            <button
              type="button"
              onClick={() => setImportMenuOpen((open) => !open)}
              aria-haspopup="menu"
              aria-expanded={importMenuOpen}
              className="rounded-[var(--radius-md)] border border-border-default px-4 py-2 text-sm font-medium text-text-secondary transition-colors hover:text-text-primary"
            >
              Importar
            </button>
            {importMenuOpen && (
              <>
                {/* Invisible backdrop: click outside closes the menu. */}
                <button
                  type="button"
                  aria-hidden="true"
                  tabIndex={-1}
                  onClick={() => setImportMenuOpen(false)}
                  className="fixed inset-0 z-10 cursor-default"
                />
                <div
                  role="menu"
                  className="absolute right-0 z-20 mt-1 w-60 overflow-hidden rounded-[var(--radius-md)] border border-border-subtle bg-surface-card shadow-lg"
                >
                  <a
                    href="/api/colaboradores/template"
                    download
                    role="menuitem"
                    onClick={() => setImportMenuOpen(false)}
                    className="block px-4 py-2.5 text-sm text-text-primary transition-colors hover:bg-surface-shallow"
                  >
                    Baixar modelo .xlsx
                  </a>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setImportMenuOpen(false);
                      setModal({ mode: "import" });
                    }}
                    className="block w-full px-4 py-2.5 text-left text-sm text-text-primary transition-colors hover:bg-surface-shallow"
                  >
                    Importar modelo preenchido
                  </button>
                </div>
              </>
            )}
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
            Cadastrar colaborador
          </button>
        </div>
      </div>

      {isSuperAdmin && (
        <EmpresaFilter companies={companies} selected={selectedCompany} />
      )}

      <FlashMessage />

      <div className="flex flex-wrap items-center gap-4">
        <SearchBox value={search} onChange={setSearch} />
        <ToggleInativos value={showInactive} onChange={setShowInactive} />
      </div>

      {filtered.length === 0 ? (
        <p className="rounded-[var(--radius-lg)] border border-border-subtle bg-surface-card px-6 py-10 text-center text-sm text-text-secondary">
          {members.length === 0
            ? "Nenhum colaborador cadastrado. Clique em “Cadastrar colaborador” para começar."
            : "Nenhum colaborador corresponde aos filtros."}
        </p>
      ) : (
        <div className="rounded-[var(--radius-lg)] border border-border-subtle">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-border-subtle bg-surface-shallow text-xs text-text-secondary">
                <SortableHeader col="name" label="Nome" sort={sort} dir={dir} />
                <SortableHeader col="email" label="E-mail" sort={sort} dir={dir} />
                <SortableHeader col="role" label="Tipo" sort={sort} dir={dir} />
                <SortableHeader col="status" label="Status" sort={sort} dir={dir} />
                <SortableHeader col="createdAt" label="Criado em" sort={sort} dir={dir} />
                <SortableHeader col="createdByEmail" label="Criado por" sort={sort} dir={dir} />
                <th className="px-4 py-3 text-right font-medium">Ações</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((m) => (
                <tr
                  key={m.id}
                  className="border-b border-border-subtle text-sm last:border-0"
                >
                  <td
                    className="px-4 py-3 text-text-primary"
                    title={m.name}
                  >
                    {truncateWithEllipsis(m.name)}
                    {(m.jobTitle || m.directLeaderId) && (
                      <span className="block text-xs text-text-tertiary">
                        {[
                          m.jobTitle,
                          m.directLeaderId &&
                            `líder: ${leaderNameById.get(m.directLeaderId) ?? "—"}`,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    )}
                  </td>
                  <td
                    className="px-4 py-3 text-text-secondary"
                    title={m.email}
                  >
                    {truncateWithEllipsis(m.email)}
                  </td>
                  <td className="px-4 py-3">
                    <RoleBadge role={m.role} />
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge status={m.status} />
                  </td>
                  <td className="px-4 py-3 text-text-secondary">
                    {formatDateBRT(m.createdAt)}
                  </td>
                  <td
                    className="px-4 py-3 text-text-secondary"
                    title={m.createdByEmail ?? undefined}
                  >
                    {truncateWithEllipsis(m.createdByEmail)}
                  </td>
                  <td className="px-4 py-3">
                    <RowActions
                      member={m}
                      canManage={isSuperAdmin || m.role === "member"}
                      canGrantAdmin={
                        isSuperAdmin && m.role === "member" && m.isActive
                      }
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
        title={
          modal.mode === "edit"
            ? "Editar colaborador"
            : modal.mode === "import"
              ? "Importar colaboradores (.xlsx)"
              : "Cadastrar colaborador"
        }
      >
        {modal.mode === "create" && (
          <CreateMemberForm
            companyId={companyId}
            companyName={companyName}
            leaderOptions={leaderOptions}
            onCancel={() => setModal({ mode: "closed" })}
            onSuccess={onModalSuccess}
          />
        )}
        {modal.mode === "edit" && (
          <EditMemberForm
            id={modal.row.id}
            defaultName={modal.row.name}
            defaultEmail={modal.row.email}
            defaultJobTitle={modal.row.jobTitle}
            defaultLeaderId={modal.row.directLeaderId}
            leaderOptions={leaderOptionsFor(modal.row)}
            {...memberEditLocks({
              actorIsSuperAdmin: isSuperAdmin,
              targetRole: modal.row.role,
            })}
            onCancel={() => setModal({ mode: "closed" })}
            onSuccess={onModalSuccess}
          />
        )}
        {modal.mode === "import" && (
          <ImportMembersForm
            companyId={companyId}
            companyName={companyName}
            onCancel={() => setModal({ mode: "closed" })}
            onSuccess={onImportSuccess}
          />
        )}
      </Modal>
    </div>
  );
}
