"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";

import { formatDateBRT } from "@/lib/dates";

import { EmpresaFilter } from "../../colaboradores/components/EmpresaFilter";
import { deleteCycleDraft } from "../actions";
import type { CycleRow, CycleStatus, PreconditionResult } from "../queries";
import { CycleFlash } from "./CycleFlash";
import { PreconditionGate, PreconditionProblems } from "./PreconditionGate";

const LIST_PATH = "/admin/ciclos";

const STATUS_LABEL: Record<CycleStatus, string> = {
  draft: "Rascunho",
  active: "Ativo",
  closed: "Encerrado",
};

const STATUS_TOKEN: Record<CycleStatus, string> = {
  draft: "var(--color-warning)",
  active: "var(--color-success)",
  closed: "var(--color-muted)",
};

/** An active cycle past its deadline (src/lib/cycles/awaiting-close.ts).
 *  It stays under the "Ativo" filter: its status is still active. */
const AWAITING_CLOSE_BADGE = {
  label: "Aguardando encerramento",
  token: "var(--color-warning)",
};

type StatusFilter = "all" | CycleStatus;

const formatDate = formatDateBRT;

export function CyclesList({
  cycles,
  preconditions,
  companies,
  isSuperAdmin,
  selectedCompany,
}: {
  cycles: CycleRow[];
  preconditions: PreconditionResult;
  companies: { id: string; name: string }[];
  isSuperAdmin: boolean;
  selectedCompany: string;
}) {
  const router = useRouter();
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");

  const filtered = useMemo(() => {
    if (statusFilter === "all") return cycles;
    return cycles.filter((c) => c.status === statusFilter);
  }, [cycles, statusFilter]);

  function openCycle(row: CycleRow) {
    if (row.status === "draft") {
      router.push(`${LIST_PATH}/${row.id}/edit?step=1`);
      return;
    }
    router.push(`${LIST_PATH}/${row.id}`);
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1
            className="text-2xl font-extrabold text-text-primary"
            style={{ letterSpacing: "-0.02em" }}
          >
            Ciclos
          </h1>
          <p className="text-sm text-text-secondary">
            Campanhas de avaliação 360 — rascunhos em edição, ativos em
            andamento e ciclos encerrados.
          </p>
        </div>
        <PreconditionGate preconditions={preconditions} />
      </div>

      {isSuperAdmin && (
        <EmpresaFilter companies={companies} selected={selectedCompany} />
      )}

      <CycleFlash />

      <PreconditionProblems preconditions={preconditions} />

      <div className="flex flex-wrap items-center gap-2">
        {(["all", "draft", "active", "closed"] as const).map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setStatusFilter(s)}
            className={`rounded-[var(--radius-md)] border px-3 py-1.5 text-xs ${
              statusFilter === s
                ? "border-sonar-500 bg-sonar-500 text-text-on-accent"
                : "border-border-default bg-surface-card text-text-secondary hover:text-text-primary"
            }`}
            style={{
              transition:
                "background-color var(--duration-fast) var(--ease-out-water), color var(--duration-fast) var(--ease-out-water)",
            }}
          >
            {s === "all" ? "Todos" : STATUS_LABEL[s]}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <p className="rounded-[var(--radius-lg)] border border-border-subtle bg-surface-card px-6 py-10 text-center text-sm text-text-secondary">
          {cycles.length === 0
            ? "Nenhum ciclo ainda. Clique em “Criar ciclo” para começar."
            : "Nenhum ciclo corresponde ao filtro."}
        </p>
      ) : (
        <div className="flex flex-col gap-3">
          {filtered.map((c) => (
            <CycleCard
              key={c.id}
              row={c}
              onOpen={() => openCycle(c)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function CycleCard({
  row,
  onOpen,
}: {
  row: CycleRow;
  onOpen: () => void;
}) {
  const badge = row.awaitingClose
    ? AWAITING_CLOSE_BADGE
    : { label: STATUS_LABEL[row.status], token: STATUS_TOKEN[row.status] };
  return (
    <article
      className="flex flex-col gap-3 rounded-[var(--radius-lg)] border border-border-default bg-surface-card px-5 py-4"
      style={{
        transition: "border-color var(--duration-fast) var(--ease-out-water)",
      }}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <button
          type="button"
          onClick={onOpen}
          className="flex flex-col items-start gap-1 text-left"
        >
          <h2 className="text-base font-semibold text-text-primary group-hover:text-sonar-500">
            {row.name}
          </h2>
          {row.description && (
            <p className="text-xs text-text-secondary">{row.description}</p>
          )}
        </button>
        <span
          className="rounded-full px-2.5 py-0.5 text-[11px] font-medium uppercase"
          style={{
            background: `color-mix(in oklab, ${badge.token} 16%, transparent)`,
            color: badge.token,
          }}
        >
          {badge.label}
        </span>
      </div>

      <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-xs text-text-secondary sm:grid-cols-4">
        <div className="flex flex-col">
          <dt className="font-medium text-text-secondary">Avaliados</dt>
          <dd className="text-text-primary">{row.evaluateeCount}</dd>
        </div>
        <div className="flex flex-col">
          <dt className="font-medium text-text-secondary">Período avaliado</dt>
          <dd className="text-text-primary">
            {formatDate(row.evaluationPeriodStart)}–
            {formatDate(row.evaluationPeriodEnd)}
          </dd>
        </div>
        <div className="flex flex-col">
          <dt className="font-medium text-text-secondary">Prazo para responder</dt>
          <dd className="text-text-primary">
            até {formatDate(row.responseWindowEnd)}
          </dd>
        </div>
        <div className="flex flex-col">
          <dt className="font-medium text-text-secondary">Criado em</dt>
          <dd className="text-text-primary">{formatDate(row.createdAt)}</dd>
        </div>
      </dl>

      <div className="flex items-center justify-end gap-3">
        {row.status === "draft" && (
          <form
            action={deleteCycleDraft}
            className="contents"
            onSubmit={(e) => {
              if (
                !confirm(
                  "Excluir este rascunho? Esta ação não pode ser desfeita.",
                )
              ) {
                e.preventDefault();
              }
            }}
          >
            <input type="hidden" name="id" value={row.id} />
            <button
              type="submit"
              className="text-xs text-text-secondary hover:text-[var(--color-danger)]"
              style={{
                transition: "color var(--duration-fast) var(--ease-out-water)",
              }}
            >
              Excluir rascunho
            </button>
          </form>
        )}
        <button
          type="button"
          onClick={onOpen}
          className="text-xs font-medium text-sonar-500 hover:text-sonar-700"
          style={{
            transition: "color var(--duration-fast) var(--ease-out-water)",
          }}
        >
          {row.status === "draft" ? "Retomar rascunho" : "Abrir"}
        </button>
      </div>
    </article>
  );
}
