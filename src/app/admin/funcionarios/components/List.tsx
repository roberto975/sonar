"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

import { truncateWithEllipsis } from "@/lib/strings";

import type { MemberRow } from "../queries";
import { FlashMessage } from "./FlashMessage";
import { ResendOnboardingButton } from "./ResendOnboardingButton";
import { SearchBox } from "./SearchBox";
import { StatusBadge } from "./StatusBadge";
import { ToggleActiveButton } from "./ToggleActiveButton";
import { ToggleInativos } from "./ToggleInativos";

/**
 * Funcionários table (Client Component).
 *
 * Receives the full member array for the company in scope; search +
 * active/inactive filtering is in memory (instant at 10–100 per
 * company). Company scope (super_admin) still changes server-side
 * via ?empresa= (page re-fetches), which is why EmpresaFilter stays
 * separate.
 *
 * Per-row actions are now live (Gate 3B), status-derived per D5:
 *   - pending  (active, !onboarded): Editar · Reenviar (stubbed)
 *   - active   (active,  onboarded): Editar · Desativar
 *   - inactive (!active, onboarded): Editar · Reativar
 *   - inactive (!active, !onboarded): Editar · Reenviar (stubbed)
 * ToggleActiveButton/ResendOnboardingButton each self-hide on
 * onboardingCompleted, so the right pair shows without branching
 * here. Nome/E-mail/Criado por are truncated (full value in title).
 */

const DATE_FMT = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short" });

function RowActions({ member }: { member: MemberRow }) {
  return (
    <div
      className="flex items-center justify-end gap-2"
      style={{ fontSize: "var(--text-xs)" }}
    >
      <Link
        href={`/admin/funcionarios/${member.id}`}
        className="rounded-[var(--radius-sm)] border border-border-default px-2 py-1 text-text-secondary hover:text-text-primary"
      >
        Editar
      </Link>
      <ToggleActiveButton
        memberId={member.id}
        isActive={member.isActive}
        onboardingCompleted={member.onboardingCompleted}
      />
      <ResendOnboardingButton
        memberId={member.id}
        onboardingCompleted={member.onboardingCompleted}
      />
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
      const matchesActive = showInactive || m.status !== "inactive";
      return matchesSearch && matchesActive;
    });
  }, [members, search, showInactive]);

  return (
    <div className="flex flex-col gap-6">
      <FlashMessage />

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
                  <td
                    className="px-4 py-3 text-text-primary"
                    title={m.name}
                  >
                    {truncateWithEllipsis(m.name)}
                  </td>
                  <td
                    className="px-4 py-3 text-text-secondary"
                    title={m.email}
                  >
                    {truncateWithEllipsis(m.email)}
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge status={m.status} />
                  </td>
                  <td className="px-4 py-3 text-text-secondary">
                    {DATE_FMT.format(m.createdAt)}
                  </td>
                  <td
                    className="px-4 py-3 text-text-secondary"
                    title={m.createdByEmail ?? undefined}
                  >
                    {truncateWithEllipsis(m.createdByEmail)}
                  </td>
                  <td className="px-4 py-3">
                    <RowActions member={m} />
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
