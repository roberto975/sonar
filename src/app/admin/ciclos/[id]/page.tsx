import Link from "next/link";
import { redirect } from "next/navigation";

import { getCompanyContext } from "@/lib/auth/context";

import {
  getCycleAnyCompany,
  getCycleSummary,
  listEvaluateesRatedByViewer,
} from "../queries";
import { CloseCycleButton } from "./CloseCycleButton";

/**
 * Read-only details for an active or closed cycle. Drafts redirect
 * back to the wizard. Per-assignment drill-down is deliberately
 * deferred to a future slice — v1 surfaces basics + aggregate
 * progress only.
 */
export default async function CycleDetailsPage(props: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await props.params;
  const ctx = await getCompanyContext();
  if (ctx.role === "member") redirect("/dashboard");

  const cycle = await getCycleAnyCompany(ctx, id);
  if (!cycle) redirect("/admin/ciclos?error=not_found");
  if (cycle.status === "draft") {
    redirect(`/admin/ciclos/${id}/edit?step=1`);
  }

  const summary = await getCycleSummary(ctx, id);
  if (!summary) redirect("/admin/ciclos?error=not_found");

  // Reports exist only once closed; before that there is nothing to withhold.
  const ratedByViewer =
    summary.cycle.status === "closed"
      ? await listEvaluateesRatedByViewer(ctx, id)
      : new Set<string>();

  const statusLabel =
    summary.cycle.status === "active" ? "Ativo" : "Encerrado";
  const progressPct =
    summary.totals.assignmentCount === 0
      ? 0
      : Math.round(
          (summary.totals.completedCount / summary.totals.assignmentCount) *
            100,
        );

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-6">
      <div className="flex items-center justify-between gap-3">
        <Link
          href="/admin/ciclos"
          className="text-sm text-text-secondary hover:text-text-primary"
        >
          ← Voltar para ciclos
        </Link>
        <div className="flex items-center gap-3">
          {summary.cycle.status === "closed" && (
            // Final scores export (M0033). Plain <a>: route handler
            // streaming an .xlsx attachment.
            <a
              href={`/admin/ciclos/${id}/notas`}
              className="rounded-[var(--radius-md)] border px-3 py-1.5 text-sm font-medium text-text-primary transition-opacity hover:opacity-80"
              style={{
                background:
                  "color-mix(in oklab, var(--sonar-500) 8%, transparent)",
                borderColor:
                  "color-mix(in oklab, var(--sonar-500) 30%, transparent)",
              }}
            >
              Baixar notas (Excel)
            </a>
          )}
          {summary.cycle.status === "active" && (
            <CloseCycleButton cycleId={id} />
          )}
          <StatusPill status={summary.cycle.status} label={statusLabel} />
        </div>
      </div>

      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold text-text-primary">
          {summary.cycle.name}
        </h1>
        {summary.cycle.description && (
          <p className="text-sm text-text-secondary">
            {summary.cycle.description}
          </p>
        )}
      </header>

      <Section title="Dados básicos">
        <dl className="grid grid-cols-1 gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
          <Item label="Período avaliado">
            {formatDate(summary.cycle.evaluationPeriodStart)}–
            {formatDate(summary.cycle.evaluationPeriodEnd)}
          </Item>
          <Item label="Prazo para responder">
            até {formatDate(summary.cycle.responseWindowEnd)}
          </Item>
          <Item label="Autoavaliação">
            {summary.cycle.hasSelfAssessment ? "Habilitada" : "Desabilitada"}
          </Item>
          <Item label="Comentários obrigatórios">
            {summary.cycle.commentsRequired ? "Sim" : "Não"}
          </Item>
          {summary.cycle.activatedAt && (
            <Item label="Iniciado em">
              {formatDate(summary.cycle.activatedAt)}
            </Item>
          )}
          {summary.cycle.closedAt && (
            <Item label="Encerrado em">
              {formatDate(summary.cycle.closedAt)}
            </Item>
          )}
        </dl>
      </Section>

      <Section title="Progresso">
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between text-sm">
            <span className="text-text-primary">
              {summary.totals.completedCount} de{" "}
              {summary.totals.assignmentCount} respostas concluídas
            </span>
            <span className="text-xs text-text-secondary">{progressPct}%</span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-surface-card">
            <div
              className="h-full bg-sonar-500"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <p className="text-xs text-text-secondary">
            Não-respondidas incluem autoavaliações quando habilitadas. O
            anonimato impede listar quem ainda não respondeu por categoria.
          </p>
        </div>
      </Section>

      <Section
        title={`Categorias participantes (${summary.participatingCategories.length})`}
      >
        {summary.participatingCategories.length === 0 ? (
          <p className="text-sm text-text-secondary">—</p>
        ) : (
          <ul className="flex flex-wrap gap-2 text-xs">
            {summary.participatingCategories.map((c) => (
              <li
                key={c.id}
                className="rounded-full bg-surface-card px-3 py-1 text-text-primary"
              >
                {c.displayName}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title={`Avaliados (${summary.evaluatees.length})`}>
        {summary.evaluatees.length === 0 ? (
          <p className="text-sm text-text-secondary">—</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {summary.evaluatees.map((e) => {
              const pct =
                e.respondentCount === 0
                  ? 0
                  : Math.round((e.completedCount / e.respondentCount) * 100);
              return (
                <li
                  key={e.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-md)] border border-border-subtle bg-surface-card px-4 py-3"
                >
                  <div className="flex flex-col">
                    <span className="text-sm text-text-primary">{e.name}</span>
                    <span className="text-xs text-text-secondary">
                      {e.templateName ?? "Sem modelo"}
                    </span>
                  </div>
                  <div className="flex items-center gap-4">
                    <div className="flex flex-col items-end gap-0.5">
                      <span className="text-xs text-text-secondary">
                        {e.completedCount}/{e.respondentCount} respostas
                      </span>
                      <span className="text-xs text-text-secondary">
                        {pct}%
                      </span>
                    </div>
                    {summary.cycle.status === "closed" &&
                      (ratedByViewer.has(e.id) ? (
                        // M0037: the admin rated this person, so the report
                        // would let them subtract their own answers.
                        <span className="text-xs text-text-secondary">
                          Você avaliou
                        </span>
                      ) : (
                        // Per-evaluatee report PDF (M0033) — the same
                        // post-grouping document the evaluatee downloads.
                        <a
                          href={`/admin/ciclos/${id}/relatorio/${e.id}/pdf`}
                          className="rounded-[var(--radius-md)] border border-border-default px-2.5 py-1 text-xs font-medium text-text-secondary transition-colors hover:text-text-primary"
                        >
                          Baixar PDF
                        </a>
                      ))}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {ratedByViewer.size > 0 && (
          <p className="mt-3 text-xs text-text-secondary">
            O relatório de quem você avaliou neste ciclo não fica disponível
            para você: conhecendo as próprias respostas, daria para separá-las
            das respostas dos outros avaliadores. Na planilha de notas, a nota
            dessas pessoas fica em branco quando elas tiveram só 2
            avaliadores.
          </p>
        )}
      </Section>
    </div>
  );
}

function formatDate(d: Date) {
  return new Date(d).toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-[var(--radius-md)] border border-border-subtle bg-surface-card px-4 py-3">
      <h2 className="mb-2 text-sm font-semibold text-text-primary">{title}</h2>
      {children}
    </section>
  );
}

function Item({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col">
      <dt className="text-xs text-text-secondary">{label}</dt>
      <dd className="text-text-primary">{children}</dd>
    </div>
  );
}

function StatusPill({
  status,
  label,
}: {
  status: "active" | "closed" | "draft";
  label: string;
}) {
  const tone =
    status === "active"
      ? "var(--color-success)"
      : status === "closed"
        ? "var(--text-secondary)"
        : "var(--color-warning)";
  return (
    <span
      className="rounded-full px-3 py-1 text-xs font-medium"
      style={{
        background: `color-mix(in oklab, ${tone} 14%, transparent)`,
        color: tone,
      }}
    >
      {label}
    </span>
  );
}
