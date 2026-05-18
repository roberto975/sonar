"use client";

import { useMemo, useState } from "react";

import type { MemberRow } from "../actions";
import { SearchBox } from "./SearchBox";
import { StatusBadge } from "./StatusBadge";
import { ToggleInativos } from "./ToggleInativos";

/**
 * Funcionários table (Client Component).
 *
 * Receives the full member array for the company in scope and does
 * search + active/inactive filtering in memory — instant at the
 * product's volume (10–100 per company), no server round-trip per
 * keystroke. Company scope (super_admin) still changes server-side
 * via ?empresa= (the page re-fetches), which is why EmpresaFilter
 * stays separate and server-driven.
 *
 * Gate 3A is read-only: per-row actions are DISABLED placeholders so
 * the affordances are reviewable; the real buttons land in Gate 3B,
 * wired to the server actions in actions.ts. Action set is
 * status-derived per D5:
 *   - pending:  Editar · Reenviar onboarding (real one needs M0012)
 *   - active:   Editar · Desativar
 *   - inactive: Editar · Reativar
 */

const DATE_FMT = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short" });

const SOON = "Disponível no Gate 3B";

/** Truncate to 15 chars with a Unicode ellipsis; the full value is
 *  exposed via the native title tooltip on the cell. Null (creator
 *  out of the caller's RLS scope, or a bootstrap row) → "—". */
function formatCreatedBy(email: string | null): string {
  if (!email) return "—";
  if (email.length <= 15) return email;
  return email.slice(0, 15) + "…";
}

function RowActions({ status }: { status: MemberRow["status"] }) {
  const btn =
    "rounded-[var(--radius-sm)] border border-border-default px-2 py-1 text-text-tertiary cursor-not-allowed";
  return (
    <div
      className="flex justify-end gap-2"
      style={{ fontSize: "var(--text-xs)" }}
    >
      <button type="button" disabled title={SOON} className={btn}>
        Editar
      </button>
      {status === "pending" && (
        <button
          type="button"
          disabled
          title="Reenvio de onboarding chega com a M0012 (e-mail/Resend)."
          className={btn}
        >
          Reenviar onboarding
        </button>
      )}
      {status === "active" && (
        <button type="button" disabled title={SOON} className={btn}>
          Desativar
        </button>
      )}
      {status === "inactive" && (
        <button type="button" disabled title={SOON} className={btn}>
          Reativar
        </button>
      )}
    </div>
  );
}

export function List({ members }: { members: MemberRow[] }) {
  const [search, setSearch] = useState("");
  const [showInactive, setShowInactive] = useState(false);

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    return members.filter((m) => {
      const matchesSearch =
        !q ||
        m.name.toLowerCase().includes(q) ||
        m.email.toLowerCase().includes(q);
      // status === "inactive" ⟺ !is_active (deriveStatus in actions).
      const matchesActive = showInactive || m.status !== "inactive";
      return matchesSearch && matchesActive;
    });
  }, [members, search, showInactive]);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-4">
        <SearchBox value={search} onChange={setSearch} />
        <ToggleInativos value={showInactive} onChange={setShowInactive} />
      </div>

      {filtered.length === 0 ? (
        <p
          className="rounded-[var(--radius-lg)] border border-border-subtle bg-surface-card px-6 py-10 text-center text-text-secondary"
          style={{ fontSize: "var(--text-sm)" }}
        >
          {members.length === 0
            ? "Nenhum funcionário cadastrado. Clique em “Cadastrar funcionário” para começar."
            : "Nenhum funcionário corresponde aos filtros."}
        </p>
      ) : (
        <div className="rounded-[var(--radius-lg)] border border-border-subtle">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr
                className="border-b border-border-subtle bg-surface-shallow text-text-secondary"
                style={{ fontSize: "var(--text-xs)" }}
              >
                <th className="px-4 py-3 font-medium">Nome</th>
                <th className="px-4 py-3 font-medium">E-mail</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Criado em</th>
                <th className="px-4 py-3 font-medium">Criado por</th>
                <th className="px-4 py-3 text-right font-medium">Ações</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((m) => (
                <tr
                  key={m.id}
                  className="border-b border-border-subtle last:border-0"
                  style={{ fontSize: "var(--text-sm)" }}
                >
                  <td className="px-4 py-3 text-text-primary">{m.name}</td>
                  <td className="px-4 py-3 text-text-secondary">
                    {m.email}
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge status={m.status} />
                  </td>
                  <td className="px-4 py-3 text-text-secondary">
                    {DATE_FMT.format(m.createdAt)}
                  </td>
                  <td className="px-4 py-3 text-text-secondary">
                    <span title={m.createdByEmail ?? undefined}>
                      {formatCreatedBy(m.createdByEmail)}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <RowActions status={m.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
