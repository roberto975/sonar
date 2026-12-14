"use client";

import { useMemo, useState, useTransition } from "react";

import { simulateGrouping } from "@/lib/anonymity/grouping";

import { updateCycleStep5 } from "../actions";
import {
  defaultFeedbackOwner,
  feedbackOwnerProblem,
  ownerCategoryId,
  staffingProblem,
} from "../feedback-owner";
import {
  directLeader,
  directReports,
  LEADER_SLUG,
  missingDirectLeader,
  missingDirectReports,
  SUBORDINATE_SLUG,
  suggestedLeaderEntries,
  suggestedSubordinateEntries,
} from "../org-chart";
import type {
  AvailableCategoryRow,
  AvailableTemplateRow,
  AvailableUserRow,
} from "../queries";
import type { RespondentEntry } from "../schema";

/**
 * Tela 5 — avaliadores por avaliado. The most elaborate screen of
 * the wizard:
 *
 *   - For each evaluatee, a card with name + email at the top, an
 *     add-row (categoria + avaliador) just below, and one
 *     collapsible group per participating category showing the
 *     evaluators already assigned ("Pares — 3 avaliadores").
 *   - The category dropdown is filtered by the participating
 *     categories chosen in Tela 3.
 *   - The user picker excludes the evaluatee themselves (self comes
 *     from the trigger) and anyone already added with that category.
 *   - A live "preview de agrupamento" computed via
 *     `simulateGrouping` from src/lib/anonymity/grouping.ts — the
 *     same algorithm the shuffle worker will run at submission time
 *     (PRODUCT.md §3.5 / ANONYMITY.md §3.5). The admin sees, for
 *     each evaluatee, which buckets the cascade will produce given
 *     the current evaluator layout.
 *
 * Each card also takes the evaluatee's FEEDBACK OWNER (M0042): who reads
 * the report from the close on and gives the feedback conversation.
 * Suggested: the direct leader (M0040). Since 14/12/2026 the owner may be
 * one of the evaluators listed here, anonymous like the rest (until then
 * they had an identified evaluation of their own, M0043). Because the owner
 * reads the report and can subtract their own answer, that answer does not
 * count toward the floors: the card asks for 3 evaluators instead of 2, and
 * the grouping preview is computed with the owner's category
 * (docs/ANONYMITY.md §3.13, §3.16).
 *
 * Org chart (board item 7, M0040): the first time an evaluatee shows up
 * here (nothing saved for them yet), their direct reports come pre-filled
 * as "Liderados" and their direct leader as "Líderes". Leaving one of them
 * out, or not having those categories among the participating ones, shows
 * a warning that does not block (org-chart.ts).
 *
 * Why the preview is critical: a category with 1–2 avaliadores
 * cascades into a neighbor (or "Geral"), and the admin should see
 * that *before* iniciar — otherwise they'd staff "Líderes (2)"
 * expecting a separate bucket and only discover at report time
 * that it merged into Pares.
 */
type RespondentsMap = Record<string, RespondentEntry[]>;

export function Step5Respondents({
  cycleId,
  evaluateeIds,
  participatingCategoryIds,
  initial,
  initialOwners,
  availableUsers,
  availableCategories,
  availableTemplates,
  templatesByEvaluatee,
  hasSelfAssessment,
  onAdvance,
  onBack,
}: {
  cycleId: string;
  evaluateeIds: string[];
  participatingCategoryIds: string[];
  initial: RespondentsMap;
  /** Saved feedback owners (M0042), by evaluatee. */
  initialOwners: Record<string, string>;
  availableUsers: AvailableUserRow[];
  availableCategories: AvailableCategoryRow[];
  availableTemplates: AvailableTemplateRow[];
  templatesByEvaluatee: Record<string, string>;
  hasSelfAssessment: boolean;
  onAdvance: (nextStep: number) => void;
  onBack: () => void;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const participatingCategories = useMemo(
    () =>
      availableCategories.filter((c) =>
        participatingCategoryIds.includes(c.id),
      ),
    [availableCategories, participatingCategoryIds],
  );

  const userById = useMemo(() => {
    const m = new Map<string, AvailableUserRow>();
    for (const u of availableUsers) m.set(u.id, u);
    return m;
  }, [availableUsers]);

  const subordinateCategoryId =
    participatingCategories.find((c) => c.slug === SUBORDINATE_SLUG)?.id ?? null;
  const leaderCategoryId =
    participatingCategories.find((c) => c.slug === LEADER_SLUG)?.id ?? null;

  // Saved evaluators, else the org chart's suggestion: the direct reports
  // as "Liderados" and the direct leader as "Líderes".
  const [byEvaluatee, setByEvaluatee] = useState<RespondentsMap>(() => {
    const m: RespondentsMap = {};
    for (const id of evaluateeIds) {
      m[id] = initial[id] ?? [
        ...suggestedSubordinateEntries({
          evaluateeId: id,
          users: availableUsers,
          subordinateCategoryId,
        }),
        ...suggestedLeaderEntries({
          evaluateeId: id,
          users: availableUsers,
          leaderCategoryId,
        }),
      ];
    }
    return m;
  });

  // Evaluatees with direct reports while "Liderados" is not participating:
  // nobody was pre-filled for them (Tela 3 decides the categories).
  const unsuggestedLeaders = useMemo(
    () =>
      subordinateCategoryId
        ? []
        : evaluateeIds.filter(
            (id) => directReports(id, availableUsers).length > 0,
          ),
    [subordinateCategoryId, evaluateeIds, availableUsers],
  );

  // Evaluatees with a direct leader while "Líderes" is not participating:
  // the leader was not pre-filled as an evaluator.
  const unsuggestedLeaderEvaluators = useMemo(
    () =>
      leaderCategoryId
        ? []
        : evaluateeIds.filter((id) => directLeader(id, availableUsers) !== null),
    [leaderCategoryId, evaluateeIds, availableUsers],
  );

  // Saved owner, else the direct leader when they can be one.
  const [owners, setOwners] = useState<Record<string, string>>(() => {
    const eligibleUserIds = new Set(availableUsers.map((u) => u.id));
    const m: Record<string, string> = {};
    for (const id of evaluateeIds) {
      const suggested = defaultFeedbackOwner({
        evaluateeId: id,
        directLeaderId: userById.get(id)?.directLeaderId ?? null,
        eligibleUserIds,
      });
      const owner = initialOwners[id] ?? suggested;
      if (owner) m[id] = owner;
    }
    return m;
  });

  function setOwner(evaluateeId: string, ownerId: string) {
    setOwners((prev) => {
      const next = { ...prev };
      if (ownerId) next[evaluateeId] = ownerId;
      else delete next[evaluateeId];
      return next;
    });
  }

  function addEntry(evaluateeId: string, entry: RespondentEntry) {
    setByEvaluatee((prev) => {
      const current = prev[evaluateeId] ?? [];
      const exists = current.some(
        (e) =>
          e.evaluatorId === entry.evaluatorId &&
          e.categoryId === entry.categoryId,
      );
      if (exists) return prev;
      return { ...prev, [evaluateeId]: [...current, entry] };
    });
  }

  function removeEntry(evaluateeId: string, index: number) {
    setByEvaluatee((prev) => {
      const current = prev[evaluateeId] ?? [];
      return {
        ...prev,
        [evaluateeId]: current.filter((_, i) => i !== index),
      };
    });
  }

  function onSave() {
    const problem =
      feedbackOwnerProblem(evaluateeIds, owners) ??
      staffingProblem(evaluateeIds, byEvaluatee, owners);
    if (problem) {
      setError(problem);
      return;
    }
    setError(null);
    const form = new FormData();
    form.set("cycleId", cycleId);
    form.set("respondentsByEvaluatee", JSON.stringify(byEvaluatee));
    form.set("feedbackOwnersByEvaluatee", JSON.stringify(owners));
    startTransition(async () => {
      const result = await updateCycleStep5(form);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      onAdvance(result.nextStep ?? 6);
    });
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold text-text-primary">
          Avaliadores
        </h2>
        <p className="text-sm text-text-secondary">
          Defina quem avalia cada avaliado, em qual categoria, e quem é o
          responsável pelo feedback. O painel de cada card mostra como o
          agrupamento de classes vai cair no relatório.
        </p>
      </div>

      {unsuggestedLeaders.length > 0 && (
        <p
          role="status"
          className="rounded-[var(--radius-md)] border px-4 py-3 text-xs text-text-secondary"
          style={{
            background: "color-mix(in oklab, var(--color-warning) 8%, transparent)",
            borderColor:
              "color-mix(in oklab, var(--color-warning) 30%, transparent)",
          }}
        >
          A categoria “Liderados” não está marcada na Tela 3, então os
          liderados diretos de {unsuggestedLeaders.length} avaliado(s) não
          foram sugeridos como avaliadores. Para incluí-los, volte à Tela 3. Não
          impede seguir.
        </p>
      )}

      {unsuggestedLeaderEvaluators.length > 0 && (
        <p
          role="status"
          className="rounded-[var(--radius-md)] border px-4 py-3 text-xs text-text-secondary"
          style={{
            background: "color-mix(in oklab, var(--color-warning) 8%, transparent)",
            borderColor:
              "color-mix(in oklab, var(--color-warning) 30%, transparent)",
          }}
        >
          A categoria “Líderes” não está marcada na Tela 3, então o líder
          direto de {unsuggestedLeaderEvaluators.length} avaliado(s) não foi
          sugerido como avaliador. O líder só avalia se estiver entre os
          avaliadores. Para incluí-lo, volte à Tela 3. Não impede seguir.
        </p>
      )}

      {participatingCategories.length === 0 ? (
        <p className="rounded-[var(--radius-md)] border border-border-subtle px-4 py-3 text-sm text-text-secondary">
          Nenhuma categoria participante. Volte à Tela 3.
        </p>
      ) : (
        <ul className="flex flex-col gap-4">
          {evaluateeIds.map((eid) => {
            const evaluatee = userById.get(eid);
            const entries = byEvaluatee[eid] ?? [];
            const templateId = templatesByEvaluatee[eid];
            const templateName =
              availableTemplates.find((t) => t.id === templateId)?.name ?? null;
            return (
              <EvaluateeCard
                key={eid}
                evaluatee={evaluatee}
                entries={entries}
                participatingCategories={participatingCategories}
                availableUsers={availableUsers}
                userById={userById}
                templateName={templateName}
                hasSelfAssessment={hasSelfAssessment}
                ownerId={owners[eid] ?? ""}
                onOwnerChange={(ownerId) => setOwner(eid, ownerId)}
                missingReports={
                  subordinateCategoryId
                    ? missingDirectReports({
                        evaluateeId: eid,
                        users: availableUsers,
                        evaluatorIds: entries.map((e) => e.evaluatorId),
                      }).map((id) => userById.get(id)?.name ?? "—")
                    : []
                }
                missingLeader={
                  leaderCategoryId
                    ? (userById.get(
                        missingDirectLeader({
                          evaluateeId: eid,
                          users: availableUsers,
                          evaluatorIds: entries.map((e) => e.evaluatorId),
                        }) ?? "",
                      )?.name ?? null)
                    : null
                }
                onAdd={(entry) => addEntry(eid, entry)}
                onRemove={(idx) => removeEntry(eid, idx)}
              />
            );
          })}
        </ul>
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
          onClick={onSave}
          disabled={pending}
          className="rounded-[var(--radius-md)] bg-sonar-500 px-4 py-2 text-sm font-medium text-text-on-accent hover:bg-sonar-700 disabled:cursor-not-allowed disabled:opacity-50"
          style={{
            transition:
              "background-color var(--duration-fast) var(--ease-out-water)",
          }}
        >
          {pending ? "Salvando…" : "Salvar e avançar"}
        </button>
      </div>
    </div>
  );
}

function EvaluateeCard({
  evaluatee,
  entries,
  participatingCategories,
  availableUsers,
  userById,
  templateName,
  hasSelfAssessment,
  ownerId,
  onOwnerChange,
  missingReports,
  missingLeader,
  onAdd,
  onRemove,
}: {
  evaluatee: AvailableUserRow | undefined;
  entries: RespondentEntry[];
  participatingCategories: AvailableCategoryRow[];
  availableUsers: AvailableUserRow[];
  userById: Map<string, AvailableUserRow>;
  templateName: string | null;
  hasSelfAssessment: boolean;
  ownerId: string;
  onOwnerChange: (ownerId: string) => void;
  /** Names of direct reports left out of this evaluation (org chart). */
  missingReports: string[];
  /** Name of the direct leader, when left out of this evaluation. */
  missingLeader: string | null;
  onAdd: (entry: RespondentEntry) => void;
  onRemove: (index: number) => void;
}) {
  const [pickEvaluator, setPickEvaluator] = useState("");
  const [pickCategory, setPickCategory] = useState("");

  const countsByCategoryId = useMemo(() => {
    const m: Record<string, number> = {};
    for (const e of entries) m[e.categoryId] = (m[e.categoryId] ?? 0) + 1;
    return m;
  }, [entries]);

  // The owner's own answer does not count toward the floors of the group
  // it falls in: the preview is the grouping the closing worker will run.
  const ownerCategory = ownerCategoryId(entries, ownerId);
  const grouping = useMemo(
    () =>
      simulateGrouping({
        countsByCategoryId,
        categories: participatingCategories,
        hasSelfAssessment,
        ownerAnonymousCategoryId: ownerCategory,
      }),
    [countsByCategoryId, participatingCategories, hasSelfAssessment, ownerCategory],
  );

  const entriesByCategory = useMemo(() => {
    const m = new Map<
      string,
      Array<{ entry: RespondentEntry; index: number }>
    >();
    entries.forEach((entry, index) => {
      const list = m.get(entry.categoryId) ?? [];
      list.push({ entry, index });
      m.set(entry.categoryId, list);
    });
    return m;
  }, [entries]);

  const availableEvaluators = useMemo(() => {
    // Each evaluator can act under a single category per evaluatee
    // (DB enforces via cycle_assignments_cycle_evaluator_evaluatee_unique).
    // Once added in any category, exclude from the pool. The feedback
    // owner may be one of the evaluators (14/12/2026).
    const used = new Set(entries.map((e) => e.evaluatorId));
    return availableUsers.filter(
      (u) => u.id !== evaluatee?.id && !used.has(u.id),
    );
  }, [availableUsers, entries, evaluatee]);

  // Owner choices: anyone active except the person themself.
  const ownerCandidates = useMemo(
    () => availableUsers.filter((u) => u.id !== evaluatee?.id),
    [availableUsers, evaluatee],
  );

  function tryAdd() {
    if (!pickEvaluator || !pickCategory) return;
    onAdd({ evaluatorId: pickEvaluator, categoryId: pickCategory });
    // Keep the category selected so the admin can add several evaluators
    // of the same category in a row; reset only the evaluator picker.
    setPickEvaluator("");
  }

  return (
    <li className="flex flex-col gap-3 rounded-[var(--radius-lg)] border border-border-default bg-surface-card px-5 py-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col">
          <span className="truncate text-sm font-semibold text-text-primary">
            {evaluatee?.name ?? "—"}
          </span>
          <span className="truncate text-xs text-text-secondary">
            {evaluatee?.email ?? ""}
          </span>
        </div>
        {templateName && (
          <span
            className="shrink-0 whitespace-nowrap rounded-[var(--radius-sm)] border px-1.5 py-0.5 text-[10px] font-medium"
            style={{
              color: "var(--sonar-500)",
              borderColor:
                "color-mix(in oklab, var(--sonar-500) 30%, transparent)",
              background:
                "color-mix(in oklab, var(--sonar-500) 8%, transparent)",
            }}
            title="Modelo atribuído na etapa anterior"
          >
            {templateName}
          </span>
        )}
      </div>

      <label className="flex flex-col gap-1 text-xs text-text-secondary">
        <span className="font-medium text-text-primary">
          Responsável pelo feedback
        </span>
        <select
          value={ownerId}
          onChange={(e) => onOwnerChange(e.target.value)}
          className="rounded-[var(--radius-md)] border border-border-default bg-surface-card text-sm text-text-primary"
          style={{
            padding: "var(--input-py) var(--input-px)",
            colorScheme: "light dark",
          }}
        >
          <option value="">Escolha…</option>
          {ownerCandidates.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
              {u.id === evaluatee?.directLeaderId ? " (líder direto)" : ""}
            </option>
          ))}
        </select>
        <span>
          Lê o relatório no encerramento, antes do avaliado, e conduz a
          devolutiva. Pode ser um dos avaliadores abaixo, anônimo como os
          demais. Como ele lê o relatório e conhece as próprias respostas, a
          resposta dele não conta para os mínimos: se ele avalia, o avaliado
          precisa de 3 avaliadores, e o grupo em que ele está só aparece
          separado com 3 pessoas além dele.
        </span>
      </label>

      {missingReports.length > 0 && (
        <p className="text-xs" style={{ color: "var(--color-warning)" }}>
          Liderados diretos fora desta avaliação: {missingReports.join(", ")}.
          Não impede seguir.
        </p>
      )}

      {missingLeader && (
        <p className="text-xs" style={{ color: "var(--color-warning)" }}>
          Líder direto fora desta avaliação: {missingLeader}. Ele só avalia se
          estiver entre os avaliadores. Não impede seguir.
        </p>
      )}

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_auto]">
        <select
          value={pickCategory}
          onChange={(e) => setPickCategory(e.target.value)}
          className="rounded-[var(--radius-md)] border border-border-default bg-surface-card text-sm text-text-primary"
          style={{
            padding: "var(--input-py) var(--input-px)",
            colorScheme: "light dark",
          }}
        >
          <option value="">Categoria…</option>
          {participatingCategories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.displayName}
            </option>
          ))}
        </select>
        <select
          value={pickEvaluator}
          onChange={(e) => setPickEvaluator(e.target.value)}
          disabled={!pickCategory}
          className="rounded-[var(--radius-md)] border border-border-default bg-surface-card text-sm text-text-primary disabled:opacity-50"
          style={{
            padding: "var(--input-py) var(--input-px)",
            colorScheme: "light dark",
          }}
        >
          <option value="">Avaliador…</option>
          {availableEvaluators.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
              {u.onboardingCompleted ? "" : " (pendente)"}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={tryAdd}
          disabled={!pickEvaluator || !pickCategory}
          className="rounded-[var(--radius-md)] border border-sonar-500 px-3 py-2 text-sm font-medium text-sonar-500 hover:bg-sonar-500 hover:text-text-on-accent disabled:cursor-not-allowed disabled:opacity-50"
          style={{
            transition:
              "background-color var(--duration-fast) var(--ease-out-water), color var(--duration-fast) var(--ease-out-water)",
          }}
        >
          Adicionar
        </button>
      </div>

      {entries.length > 0 && (
        <ul className="flex flex-col gap-1">
          {participatingCategories.map((c) => {
            const list = entriesByCategory.get(c.id) ?? [];
            if (list.length === 0) return null;
            return (
              <li key={c.id}>
                <details className="rounded-[var(--radius-sm)] border border-border-subtle">
                  <summary
                    className="flex cursor-pointer items-center justify-between gap-2 px-3 py-2 text-sm text-text-primary"
                    style={{ listStyle: "none" }}
                  >
                    <span>
                      <span className="font-medium">{c.displayName}</span>
                      <span className="text-text-secondary">
                        {" — "}
                        {list.length} avaliador
                        {list.length === 1 ? "" : "es"}
                      </span>
                    </span>
                    <span
                      aria-hidden="true"
                      className="text-text-secondary"
                    >
                      ▾
                    </span>
                  </summary>
                  <ul className="flex flex-col gap-1 px-3 pb-2 pt-1">
                    {list.map(({ entry, index }) => {
                      const u = userById.get(entry.evaluatorId);
                      return (
                        <li
                          key={`${entry.evaluatorId}-${entry.categoryId}`}
                          className="flex items-center justify-between gap-3 text-sm"
                        >
                          <span className="text-text-primary">
                            {u?.name ?? "—"}
                            {u && !u.onboardingCompleted && (
                              <span className="text-text-secondary">
                                {" "}
                                (pendente)
                              </span>
                            )}
                            {entry.evaluatorId === ownerId && (
                              <span className="text-text-secondary">
                                {" "}
                                (responsável pelo feedback)
                              </span>
                            )}
                          </span>
                          <button
                            type="button"
                            onClick={() => onRemove(index)}
                            className="rounded-[var(--radius-sm)] border px-2 py-0.5 text-[11px] font-medium transition-colors"
                            style={{
                              color: "var(--color-danger)",
                              borderColor:
                                "color-mix(in oklab, var(--color-danger) 30%, transparent)",
                              background:
                                "color-mix(in oklab, var(--color-danger) 8%, transparent)",
                            }}
                          >
                            Remover
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </details>
              </li>
            );
          })}
        </ul>
      )}

      <GroupingPreview
        countsByCategoryId={countsByCategoryId}
        participatingCategories={participatingCategories}
        buckets={grouping.buckets}
        totalNonSelf={grouping.totalNonSelf}
        minimumMet={grouping.minimumMet}
        ownerEvaluates={ownerCategory !== null}
      />
    </li>
  );
}

function GroupingPreview({
  countsByCategoryId,
  participatingCategories,
  buckets,
  totalNonSelf,
  minimumMet,
  ownerEvaluates,
}: {
  countsByCategoryId: Record<string, number>;
  participatingCategories: AvailableCategoryRow[];
  buckets: ReturnType<typeof simulateGrouping>["buckets"];
  totalNonSelf: number;
  minimumMet: boolean;
  /** The feedback owner is one of the evaluators: their own answer does
   *  not count toward the floors (grouping.ts). */
  ownerEvaluates: boolean;
}) {
  // A category stands alone when the grouping gave it a bucket of its own.
  // Read from the result, so the dots never restate the floors.
  const standsAlone = new Set(
    buckets.flatMap((bucket) =>
      bucket.kind === "category" && bucket.absorbedCategoryIds.length === 0
        ? [bucket.receivingCategoryId]
        : [],
    ),
  );
  return (
    <div className="rounded-[var(--radius-md)] border border-border-subtle bg-surface-card px-3 py-2 text-xs">
      <p className="mb-1 font-medium text-text-secondary">
        Pré-visualização do agrupamento
      </p>

      {!minimumMet && (
        <p
          className="mb-1"
          style={{ color: "var(--color-warning)" }}
        >
          {ownerEvaluates
            ? "Mínimo ainda não atingido: são necessários 2 avaliadores além do responsável pelo feedback. Sem isso, o relatório não será liberado."
            : "Mínimo de 2 avaliadores não-self ainda não atingido — relatório não será liberado."}
        </p>
      )}

      <ul className="flex flex-wrap gap-x-4 gap-y-1">
        {participatingCategories.map((c) => {
          const count = countsByCategoryId[c.id] ?? 0;
          const status =
            count === 0 ? "empty" : standsAlone.has(c.id) ? "ok" : "cascade";
          const dotColor =
            status === "ok"
              ? "var(--color-success)"
              : status === "cascade"
                ? "var(--color-warning)"
                : "var(--color-muted)";
          return (
            <li
              key={c.id}
              className="flex items-center gap-1.5 text-text-primary"
            >
              <span
                aria-hidden="true"
                className="inline-block h-1.5 w-1.5 shrink-0 rounded-full"
                style={{ background: dotColor }}
              />
              <span className="font-medium">{c.displayName}</span>
              <span className="text-text-secondary">· {count}</span>
            </li>
          );
        })}
      </ul>

      <p className="mt-2 text-text-secondary">
        Buckets finais ({totalNonSelf} não-self):{" "}
        {buckets.length === 0 ? (
          <span>—</span>
        ) : (
          buckets
            .map((b) => `${b.label} (${b.count})`)
            .join(", ")
        )}
      </p>
    </div>
  );
}
