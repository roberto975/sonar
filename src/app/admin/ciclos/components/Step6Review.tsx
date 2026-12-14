"use client";

import { useMemo, useState, useTransition } from "react";

import { simulateGrouping } from "@/lib/anonymity/grouping";
import { formatDateBRT, toDateInputBRT } from "@/lib/dates";
import { releaseGapDays } from "@/lib/reports/release";

import { activateCycle } from "../actions";
import {
  feedbackOwnerProblem,
  ownerCategoryId,
  understaffedEvaluatees,
} from "../feedback-owner";
import {
  LEADER_SLUG,
  missingDirectLeader,
  missingDirectReports,
  SUBORDINATE_SLUG,
} from "../org-chart";
import type {
  AvailableCategoryRow,
  AvailableScaleRow,
  AvailableTemplateRow,
  AvailableUserRow,
} from "../queries";
import type { DraftState, RespondentEntry } from "../schema";
import type { WizardCycle } from "./WizardShell";

/** Brasília calendar day: the server renders this page in UTC, where a
 *  window ending 23:59 BRT is already the next day (src/lib/dates.ts). */
/** "14 dias depois do fim da janela", from the two dates the draft holds. */
function releaseGapLabel(cycle: WizardCycle): string {
  if (!cycle.reportReleaseAt) return "";
  const days = releaseGapDays(
    toDateInputBRT(new Date(cycle.responseWindowEnd)),
    toDateInputBRT(new Date(cycle.reportReleaseAt)),
  );
  return `${days} ${days === 1 ? "dia" : "dias"} depois do fim da janela`;
}

function formatDate(iso: string) {
  return formatDateBRT(new Date(iso));
}

/**
 * Tela 6 — revisão e ativação. Renders the full plan grouped by
 * section, with edit-step links, surfaces warnings (avaliados sem
 * respondentes, categorias que vão cascatear, mínimos não-atingidos),
 * and submits the activation through a confirm dialog.
 *
 * The activation re-validates everything server-side; this client
 * pre-flight just surfaces what the admin can fix in-place before
 * the click.
 */
export function Step6Review({
  cycle,
  draftState,
  availableUsers,
  availableCategories,
  availableTemplates,
  availableScales,
  onBack,
  onEditStep,
}: {
  cycle: WizardCycle;
  draftState: DraftState;
  availableUsers: AvailableUserRow[];
  availableCategories: AvailableCategoryRow[];
  availableTemplates: AvailableTemplateRow[];
  availableScales: AvailableScaleRow[];
  onBack: () => void;
  onEditStep: (step: number) => void;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  const evaluateeIds = useMemo(
    () => draftState.evaluateeIds ?? [],
    [draftState.evaluateeIds],
  );
  const participatingCategoryIds = useMemo(
    () => draftState.participatingCategoryIds ?? [],
    [draftState.participatingCategoryIds],
  );
  const templatesByEvaluatee = useMemo(
    () => draftState.templatesByEvaluatee ?? {},
    [draftState.templatesByEvaluatee],
  );
  const feedbackOwners = useMemo(
    () => draftState.feedbackOwnersByEvaluatee ?? {},
    [draftState.feedbackOwnersByEvaluatee],
  );
  const respondentsByEvaluatee = useMemo(
    () => draftState.respondentsByEvaluatee ?? {},
    [draftState.respondentsByEvaluatee],
  );

  const userById = useMemo(() => {
    const m = new Map<string, AvailableUserRow>();
    for (const u of availableUsers) m.set(u.id, u);
    return m;
  }, [availableUsers]);
  const templateById = useMemo(() => {
    const m = new Map<string, AvailableTemplateRow>();
    for (const t of availableTemplates) m.set(t.id, t);
    return m;
  }, [availableTemplates]);

  const participatingCategories = useMemo(
    () =>
      availableCategories.filter((c) =>
        participatingCategoryIds.includes(c.id),
      ),
    [availableCategories, participatingCategoryIds],
  );

  const scaleName = useMemo(
    () => availableScales.find((s) => s.id === cycle.scaleId)?.name ?? "—",
    [availableScales, cycle.scaleId],
  );

  const warnings = useMemo(() => {
    const w: string[] = [];
    // Required since 14/12/2026; a draft saved before the rule may lack it.
    if (!cycle.description?.trim())
      w.push("Explique o propósito do ciclo (Tela 1).");
    if (evaluateeIds.length === 0) w.push("Nenhum avaliado definido.");
    if (participatingCategoryIds.length === 0)
      w.push("Nenhuma categoria participante.");
    const noTemplate = evaluateeIds.filter((id) => !templatesByEvaluatee[id]);
    if (noTemplate.length > 0)
      w.push(`${noTemplate.length} avaliado(s) sem modelo.`);
    // 2 evaluators, or 3 when the feedback owner is one of them: their own
    // answer does not count toward the report's floor (feedback-owner.ts).
    const understaffed = understaffedEvaluatees(
      evaluateeIds,
      respondentsByEvaluatee,
      feedbackOwners,
    );
    if (understaffed.length > 0)
      w.push(
        `${understaffed.length} avaliado(s) com avaliadores de menos: são 2 no mínimo, ou 3 quando o responsável pelo feedback é um deles (Tela 5).`,
      );
    const ownerProblem = feedbackOwnerProblem(evaluateeIds, feedbackOwners);
    if (ownerProblem) w.push(`${ownerProblem} (Tela 5)`);
    return w;
  }, [
    cycle.description,
    evaluateeIds,
    participatingCategoryIds,
    templatesByEvaluatee,
    respondentsByEvaluatee,
    feedbackOwners,
  ]);

  // Non-blocking (M0040): the title is frozen at activation and shown in
  // the evaluation header and the report, so a missing one is worth a
  // look before starting — but a cycle can run without it.
  const evaluateesWithoutTitle = useMemo(
    () =>
      evaluateeIds
        .map((id) => userById.get(id))
        .filter((u): u is AvailableUserRow => u !== undefined && !u.jobTitle)
        .map((u) => u.name),
    [evaluateeIds, userById],
  );

  // Org chart (board item 7): direct reports and the direct leader left
  // out of an evaluation, when their category is participating (without
  // it, Tela 5 already says nobody was suggested). Notices, never blockers.
  // The leader matters since 14/12/2026: they evaluate only if listed.
  const orgChartGaps = useMemo(() => {
    const hasSubordinateCategory = participatingCategories.some(
      (c) => c.slug === SUBORDINATE_SLUG,
    );
    const hasLeaderCategory = participatingCategories.some(
      (c) => c.slug === LEADER_SLUG,
    );
    const gaps: { evaluatee: string; missing: string[] }[] = [];
    for (const id of evaluateeIds) {
      const evaluatorIds = (respondentsByEvaluatee[id] ?? []).map(
        (e) => e.evaluatorId,
      );
      const missing = missingDirectReports({
        evaluateeId: id,
        users: availableUsers,
        evaluatorIds,
      });
      const leader = hasLeaderCategory
        ? missingDirectLeader({
            evaluateeId: id,
            users: availableUsers,
            evaluatorIds,
          })
        : null;
      const names = [
        ...missing.map((m) => userById.get(m)?.name ?? "—"),
        ...(leader ? [`${userById.get(leader)?.name ?? "—"} (líder direto)`] : []),
      ];
      if (names.length > 0) {
        gaps.push({ evaluatee: userById.get(id)?.name ?? "—", missing: names });
      }
    }
    return { hasSubordinateCategory, gaps };
  }, [
    participatingCategories,
    evaluateeIds,
    availableUsers,
    respondentsByEvaluatee,
    userById,
  ]);

  function onActivate() {
    setError(null);
    const form = new FormData();
    form.set("cycleId", cycle.id);
    startTransition(async () => {
      const result = await activateCycle(form);
      if (!result.ok) {
        setError(result.error);
        setConfirming(false);
        return;
      }
      if (result.redirectTo && typeof window !== "undefined") {
        window.location.href = result.redirectTo;
      }
    });
  }

  const canActivate = warnings.length === 0;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold text-text-primary">Revisão</h2>
        <p className="text-sm text-text-secondary">
          Confira os dados abaixo e inicie o ciclo. Após iniciar, não será
          possível editar — autoavaliações (quando habilitadas) e snapshots
          de modelo são gerados automaticamente.
        </p>
      </div>

      <Section
        title="Dados básicos"
        onEdit={() => onEditStep(1)}
      >
        <dl className="grid grid-cols-1 gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
          <Item label="Nome">{cycle.name}</Item>
          <Item label="Propósito">{cycle.description ?? "—"}</Item>
          <Item label="Período avaliado">
            {formatDate(cycle.evaluationPeriodStart)}–
            {formatDate(cycle.evaluationPeriodEnd)}
          </Item>
          <Item label="Prazo para responder">
            até {formatDate(cycle.responseWindowEnd)}
          </Item>
          <Item label="Liberação do relatório ao avaliado">
            {cycle.reportReleaseAt
              ? `${formatDate(cycle.reportReleaseAt)} (${releaseGapLabel(cycle)}; não muda depois de iniciado)`
              : "—"}
          </Item>
          <Item label="Autoavaliação">
            {cycle.hasSelfAssessment ? "Habilitada" : "Desabilitada"}
          </Item>
          <Item label="Comentários obrigatórios por pergunta">
            {cycle.commentsRequired ? "Sim" : "Não"}
          </Item>
          <Item label="Comentário por seção">
            {cycle.sectionCommentsRequired ? "Obrigatório" : "Opcional"}
          </Item>
          <Item label="Escala de resposta">{scaleName}</Item>
        </dl>
      </Section>

      <Section
        title={`Categorias participantes (${participatingCategories.length})`}
        onEdit={() => onEditStep(3)}
      >
        {participatingCategories.length === 0 ? (
          <p className="text-xs text-text-secondary">Nenhuma categoria.</p>
        ) : (
          <ul className="flex flex-col gap-1 text-sm text-text-primary">
            {participatingCategories.map((c) => (
              <li key={c.id}>{c.displayName}</li>
            ))}
          </ul>
        )}
      </Section>

      <Section
        title={`Avaliados (${evaluateeIds.length})`}
        onEdit={() => onEditStep(2)}
      >
        {evaluateeIds.length === 0 ? (
          <p className="text-xs text-text-secondary">Nenhum avaliado.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {evaluateeIds.map((id) => (
              <EvaluateeReviewRow
                key={id}
                evaluatee={userById.get(id)}
                template={templateById.get(templatesByEvaluatee[id] ?? "")}
                entries={respondentsByEvaluatee[id] ?? []}
                participatingCategories={participatingCategories}
                hasSelfAssessment={cycle.hasSelfAssessment}
                userById={userById}
                owner={userById.get(feedbackOwners[id] ?? "")}
              />
            ))}
          </ul>
        )}
      </Section>

      {warnings.length > 0 && (
        <div
          role="alert"
          className="rounded-[var(--radius-md)] border px-4 py-3 text-sm"
          style={{
            background:
              "color-mix(in oklab, var(--color-danger) 12%, transparent)",
            borderColor:
              "color-mix(in oklab, var(--color-danger) 30%, transparent)",
            color: "var(--text-primary)",
          }}
        >
          <p className="mb-1 font-medium">Antes de iniciar, resolva:</p>
          <ul className="list-disc pl-5 text-xs">
            {warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      {evaluateesWithoutTitle.length > 0 && (
        <MissingTitlesNotice names={evaluateesWithoutTitle} />
      )}

      {orgChartGaps.gaps.length > 0 && (
        <OrgChartNotice
          gaps={orgChartGaps.gaps}
          hasSubordinateCategory={orgChartGaps.hasSubordinateCategory}
        />
      )}

      {error && (
        <p className="text-xs" style={{ color: "var(--color-danger)" }}>
          {error}
        </p>
      )}

      <div className="flex items-center justify-between gap-3 pt-2">
        <button
          type="button"
          onClick={onBack}
          className="text-sm text-text-secondary hover:text-text-primary"
        >
          ← Anterior
        </button>
        <button
          type="button"
          onClick={() => setConfirming(true)}
          disabled={!canActivate || pending}
          className="rounded-[var(--radius-md)] bg-sonar-500 px-4 py-2 text-sm font-medium text-text-on-accent hover:bg-sonar-700 disabled:cursor-not-allowed disabled:opacity-50"
          style={{
            transition:
              "background-color var(--duration-fast) var(--ease-out-water)",
          }}
        >
          {pending ? "Iniciando…" : "Iniciar ciclo"}
        </button>
      </div>

      {confirming && (
        <div
          role="dialog"
          aria-modal
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => !pending && setConfirming(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-[var(--radius-lg)] bg-surface-card p-6 shadow-xl"
          >
            <h3 className="text-base font-semibold text-text-primary">
              Iniciar ciclo?
            </h3>
            <p className="mt-2 text-sm text-text-secondary">
              Ao confirmar, o ciclo começa agora: todos os avaliadores recebem
              imediatamente um e-mail com o convite e a janela de respostas
              abre na mesma hora, indo até o prazo definido. Após iniciar, não
              será possível editar este ciclo — as atribuições ficam
              congeladas e os snapshots de modelo são gerados automaticamente.
            </p>
            <div className="mt-5 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setConfirming(false)}
                disabled={pending}
                className="text-sm text-text-secondary hover:text-text-primary"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={onActivate}
                disabled={pending}
                className="rounded-[var(--radius-md)] bg-sonar-500 px-4 py-2 text-sm font-medium text-text-on-accent hover:bg-sonar-700 disabled:cursor-not-allowed disabled:opacity-50"
                style={{
                  transition:
                    "background-color var(--duration-fast) var(--ease-out-water)",
                }}
              >
                {pending ? "Iniciando…" : "Confirmar e iniciar"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Section({
  title,
  onEdit,
  children,
}: {
  title: string;
  onEdit: () => void;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-[var(--radius-md)] border border-border-subtle bg-surface-card px-4 py-3">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-sm font-semibold text-text-primary">{title}</h3>
        <button
          type="button"
          onClick={onEdit}
          className="text-xs text-sonar-500 hover:text-sonar-700"
          style={{
            transition: "color var(--duration-fast) var(--ease-out-water)",
          }}
        >
          Editar
        </button>
      </div>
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

function EvaluateeReviewRow({
  evaluatee,
  template,
  entries,
  participatingCategories,
  hasSelfAssessment,
  userById,
  owner,
}: {
  evaluatee: AvailableUserRow | undefined;
  template: AvailableTemplateRow | undefined;
  entries: RespondentEntry[];
  participatingCategories: AvailableCategoryRow[];
  hasSelfAssessment: boolean;
  userById: Map<string, AvailableUserRow>;
  /** Feedback owner (M0042); undefined when not chosen yet. */
  owner: AvailableUserRow | undefined;
}) {
  const counts: Record<string, number> = {};
  for (const e of entries) {
    counts[e.categoryId] = (counts[e.categoryId] ?? 0) + 1;
  }
  // Same grouping the closing worker runs: with the owner among the
  // evaluators, their own answer does not count toward the floors.
  const ownerCategory = ownerCategoryId(entries, owner?.id);
  const grouping = simulateGrouping({
    countsByCategoryId: counts,
    categories: participatingCategories,
    hasSelfAssessment,
    ownerAnonymousCategoryId: ownerCategory,
  });

  const evaluatorsByCategory = new Map<string, AvailableUserRow[]>();
  for (const c of participatingCategories) evaluatorsByCategory.set(c.id, []);
  for (const e of entries) {
    const u = userById.get(e.evaluatorId);
    if (!u) continue;
    const arr = evaluatorsByCategory.get(e.categoryId);
    if (arr) arr.push(u);
  }

  return (
    <li className="overflow-hidden rounded-[var(--radius-md)] border border-border-subtle bg-surface-bg">
      <details className="group">
        <summary
          className="flex cursor-pointer items-center justify-between gap-3 px-3 py-2"
          style={{ listStyle: "none" }}
        >
          <div className="flex min-w-0 flex-col">
            <span className="truncate text-sm font-semibold text-text-primary">
              {evaluatee?.name ?? "—"}
            </span>
            <span className="truncate text-xs text-text-secondary">
              {evaluatee?.email ?? ""}
            </span>
            <span className="truncate text-xs text-text-secondary">
              Responsável pelo feedback: {owner?.name ?? "—"}
              {ownerCategory !== null && " (também avalia)"}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {template ? (
              <span
                className="whitespace-nowrap rounded-[var(--radius-sm)] border px-1.5 py-0.5 text-[10px] font-medium"
                style={{
                  color: "var(--sonar-500)",
                  borderColor:
                    "color-mix(in oklab, var(--sonar-500) 30%, transparent)",
                  background:
                    "color-mix(in oklab, var(--sonar-500) 8%, transparent)",
                }}
                title="Modelo atribuído"
              >
                {template.name}
              </span>
            ) : (
              <span
                className="whitespace-nowrap rounded-[var(--radius-sm)] border px-1.5 py-0.5 text-[10px] font-medium"
                style={{
                  color: "var(--color-warning)",
                  borderColor:
                    "color-mix(in oklab, var(--color-warning) 30%, transparent)",
                  background:
                    "color-mix(in oklab, var(--color-warning) 8%, transparent)",
                }}
              >
                Sem modelo
              </span>
            )}
            <span
              aria-hidden="true"
              className="text-text-secondary transition-transform group-open:rotate-180"
            >
              ▾
            </span>
          </div>
        </summary>

        <div className="flex flex-col gap-3 border-t border-border-subtle px-3 py-3">
          <div>
            <p className="mb-1 text-xs font-medium text-text-secondary">
              Buckets previstos
            </p>
            <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
              {grouping.buckets.length === 0 ? (
                <li className="text-text-secondary">—</li>
              ) : (
                grouping.buckets.map((b, i) => {
                  const isCombined =
                    b.kind === "general" ||
                    (b.kind === "category" &&
                      b.absorbedCategoryIds.length > 0);
                  const dotColor = isCombined
                    ? "var(--color-warning)"
                    : "var(--color-success)";
                  return (
                    <li
                      key={`${b.kind}-${i}`}
                      className="flex items-center gap-1.5 text-text-primary"
                    >
                      <span
                        aria-hidden="true"
                        className="inline-block h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{ background: dotColor }}
                      />
                      <span className="font-medium">{b.label}</span>
                      <span className="text-text-secondary">· {b.count}</span>
                    </li>
                  );
                })
              )}
            </ul>
            {!grouping.minimumMet && (
              <p
                className="mt-1 text-xs"
                style={{ color: "var(--color-warning)" }}
              >
                {ownerCategory !== null
                  ? "Mínimo não atingido: são necessários 2 avaliadores além do responsável pelo feedback. O relatório não será gerado."
                  : "Mínimo de 2 avaliadores não atingido — relatório não será gerado."}
              </p>
            )}
          </div>

          <div className="flex flex-col gap-2">
            <p className="text-xs font-medium text-text-secondary">
              Avaliadores
            </p>
            {participatingCategories.length === 0 ? (
              <p className="text-xs text-text-secondary">
                Nenhuma categoria participante.
              </p>
            ) : (
              participatingCategories.map((c) => {
                const evaluators = evaluatorsByCategory.get(c.id) ?? [];
                return (
                  <div key={c.id} className="flex flex-col gap-0.5">
                    <h4 className="text-xs font-medium text-text-primary">
                      {c.displayName}
                      <span className="ml-1 font-normal text-text-secondary">
                        — {evaluators.length} avaliador
                        {evaluators.length === 1 ? "" : "es"}
                      </span>
                    </h4>
                    {evaluators.length === 0 ? (
                      <p className="pl-2 text-xs text-text-secondary">
                        Nenhum avaliador.
                      </p>
                    ) : (
                      <ul className="flex flex-col gap-0.5 pl-2 text-xs text-text-primary">
                        {evaluators.map((ev, i) => (
                          <li key={`${ev.id}-${i}`}>
                            {ev.name}
                            {!ev.onboardingCompleted && (
                              <span className="ml-1 text-text-secondary">
                                (pendente)
                              </span>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </details>
    </li>
  );
}

/** Direct reports and the direct leader left out of someone's evaluation
 *  (board item 7; the leader since 14/12/2026, when they stopped getting
 *  an evaluation of their own at activation). A notice, not a blocker: the
 *  admin may have reasons. */
function OrgChartNotice({
  gaps,
  hasSubordinateCategory,
}: {
  gaps: { evaluatee: string; missing: string[] }[];
  hasSubordinateCategory: boolean;
}) {
  return (
    <div
      role="status"
      className="rounded-[var(--radius-md)] border px-4 py-3 text-sm"
      style={{
        background: "color-mix(in oklab, var(--color-warning) 8%, transparent)",
        borderColor:
          "color-mix(in oklab, var(--color-warning) 30%, transparent)",
        color: "var(--text-primary)",
      }}
    >
      <p className="mb-1 font-medium">
        Liderados diretos ou líder direto fora da avaliação da pessoa (não
        impede iniciar):
      </p>
      <ul className="list-disc pl-5 text-xs text-text-secondary">
        {gaps.map((gap) => (
          <li key={gap.evaluatee}>
            {gap.evaluatee}: {gap.missing.join(", ")}
          </li>
        ))}
      </ul>
      {!hasSubordinateCategory && (
        <p className="mt-1 text-xs text-text-secondary">
          A categoria “Liderados” não está marcada na Tela 3.
        </p>
      )}
    </div>
  );
}

/** Evaluatees without a job title (M0040). A notice, not a blocker. */
function MissingTitlesNotice({ names }: { names: string[] }) {
  return (
    <div
      role="status"
      className="rounded-[var(--radius-md)] border px-4 py-3 text-sm"
      style={{
        background: "color-mix(in oklab, var(--color-warning) 8%, transparent)",
        borderColor:
          "color-mix(in oklab, var(--color-warning) 30%, transparent)",
        color: "var(--text-primary)",
      }}
    >
      <p className="mb-1 font-medium">
        {names.length} avaliado(s) sem cargo cadastrado (não impede iniciar):
      </p>
      <p className="text-xs text-text-secondary">{names.join(", ")}.</p>
      <p className="mt-1 text-xs text-text-secondary">
        O cargo aparece no cabeçalho da avaliação e no relatório, e cada ciclo
        guarda o cargo do dia em que começou. Para incluir, cadastre em
        Colaboradores antes de iniciar.
      </p>
    </div>
  );
}
