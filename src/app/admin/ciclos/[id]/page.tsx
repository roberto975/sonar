import Link from "next/link";
import { redirect } from "next/navigation";

import { getCompanyContext } from "@/lib/auth/context";
import { isAwaitingClose } from "@/lib/cycles/awaiting-close";
import { formatDateBRT } from "@/lib/dates";
import {
  SECTION_COMMENT_LABELS,
  toSectionCommentMode,
} from "@/lib/evaluations/section-comments";
import { wasReleasedEarly } from "@/lib/reports/early-release";
import { isReportReleased } from "@/lib/reports/release";

import {
  getCycleAnyCompany,
  getCycleSummary,
  listEvaluateesRatedByViewer,
  listReleaseScoreboard,
} from "../queries";
import { CloseCycleButton } from "./CloseCycleButton";
import { ReleaseScoreboard } from "./ReleaseScoreboard";

/**
 * Read-only details for an active or closed cycle. Drafts redirect
 * back to the wizard. Per-assignment drill-down is deliberately
 * deferred to a future slice — v1 surfaces basics + aggregate
 * progress only. A closed cycle also shows, per feedback owner, how many
 * people they released before the date (ReleaseScoreboard).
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

  // Early releases per feedback owner (M0047). Only a closed cycle with a
  // release date has something to release before.
  const releaseAt = summary.cycle.reportReleaseAt;
  const releaseScores =
    summary.cycle.status === "closed" && releaseAt
      ? await listReleaseScoreboard(ctx, id)
      : [];

  const now = new Date();
  const awaitingClose = isAwaitingClose(summary.cycle, now);
  // The viewer's own report waits for the cycle's date, unless their
  // feedback owner released it earlier (M0047). Only an admin is evaluated.
  const ownReportWaits = !isReportReleased({
    releaseAt: summary.cycle.reportReleaseAt,
    releasedEarly:
      ctx.role === "admin" && (await wasReleasedEarly(ctx, id, ctx.userId)),
    now,
  });
  const status = statusPill(summary.cycle.status, awaitingClose);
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
          {summary.cycle.status === "active" && !awaitingClose && (
            <CloseCycleButton cycleId={id} />
          )}
          <StatusPill label={status.label} tone={status.tone} />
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

      {awaitingClose && (
        <AwaitingCloseNotice
          cycleId={id}
          deadline={formatDate(summary.cycle.responseWindowEnd)}
        />
      )}

      <Section title="Dados básicos">
        <dl className="grid grid-cols-1 gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
          <Item label="Período avaliado">
            {formatDate(summary.cycle.evaluationPeriodStart)}–
            {formatDate(summary.cycle.evaluationPeriodEnd)}
          </Item>
          <Item label="Prazo para responder">
            até {formatDate(summary.cycle.responseWindowEnd)}
          </Item>
          <Item label="Liberação do relatório ao avaliado">
            {summary.cycle.reportReleaseAt
              ? formatDate(summary.cycle.reportReleaseAt)
              : "No encerramento"}
          </Item>
          <Item label="Autoavaliação">
            {summary.cycle.hasSelfAssessment ? "Habilitada" : "Desabilitada"}
          </Item>
          <Item label="Comentários obrigatórios por pergunta">
            {summary.cycle.commentsRequired ? "Sim" : "Não"}
          </Item>
          <Item label="Comentário por seção">
            {SECTION_COMMENT_LABELS[
              toSectionCommentMode(summary.cycle.sectionComments)
            ]}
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

      {releaseAt && releaseScores.length > 0 && (
        <Section title="Devolutivas">
          <ReleaseScoreboard
            scores={releaseScores}
            releaseDate={formatDate(releaseAt)}
            dateReached={releaseAt.getTime() <= now.getTime()}
          />
        </Section>
      )}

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
                      {e.feedbackOwnerName &&
                        ` · Responsável pelo feedback: ${e.feedbackOwnerName}`}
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
                      (e.id === ctx.userId && ownReportWaits ? (
                        // M0041: the admin's own report waits for the
                        // release like everyone else's (the date, or their
                        // feedback owner's early release, M0047).
                        <span className="text-xs text-text-secondary">
                          Seu relatório: {formatDate(summary.cycle.reportReleaseAt!)}
                        </span>
                      ) : ratedByViewer.has(e.id) ? (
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

// Brasília calendar day, like the cycle list: the server runs in UTC, and a
// window ending 23:59 BRT is already the next day there (src/lib/dates.ts).
const formatDate = formatDateBRT;

/**
 * The deadline passed and the cycle is still open
 * (src/lib/cycles/awaiting-close.ts). The cron closes it right after
 * midnight, so seeing this during the day means the cron did not run: the
 * admin closes it here, which also releases the reports.
 */
function AwaitingCloseNotice({
  cycleId,
  deadline,
}: {
  cycleId: string;
  deadline: string;
}) {
  return (
    <section
      className="flex flex-col gap-3 rounded-[var(--radius-md)] border px-4 py-3"
      style={{
        background: "color-mix(in oklab, var(--color-warning) 8%, transparent)",
        borderColor:
          "color-mix(in oklab, var(--color-warning) 40%, transparent)",
      }}
    >
      <div className="flex flex-col gap-1">
        <h2 className="text-sm font-semibold text-text-primary">
          O prazo para responder terminou em {deadline}, mas o ciclo ainda não
          foi encerrado.
        </h2>
        <p className="text-sm text-text-secondary">
          Ninguém consegue mais responder, e os relatórios só ficam disponíveis
          depois do encerramento. O encerramento automático roda todos os dias
          logo depois da meia-noite (horário de Brasília). Se você está vendo
          este aviso depois disso, ele não rodou: encerre o ciclo agora.
        </p>
      </div>
      <CloseCycleButton cycleId={cycleId} emphasized />
    </section>
  );
}

function statusPill(
  status: "active" | "closed" | "draft",
  awaitingClose: boolean,
): { label: string; tone: string } {
  if (awaitingClose) {
    return { label: "Aguardando encerramento", tone: "var(--color-warning)" };
  }
  // Drafts never get here: the page redirects them to the wizard.
  return status === "active"
    ? { label: "Ativo", tone: "var(--color-success)" }
    : { label: "Encerrado", tone: "var(--text-secondary)" };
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

function StatusPill({ label, tone }: { label: string; tone: string }) {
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
