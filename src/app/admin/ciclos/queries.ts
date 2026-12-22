import "server-only";

import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  isNotNull,
  notInArray,
  sql,
} from "drizzle-orm";

import { withTenant } from "@/db";
import {
  companies,
  cycleAssignments,
  cycleEvaluatees,
  cycles,
  evaluatorRoleCategories,
  questions,
  reportReleases,
  scales,
  sections,
  templates,
  users,
} from "@/db/schema";
import { STRUCTURAL_ROLE_SLUGS } from "@/lib/anonymity/structural-roles";
import type { CompanyContext } from "@/lib/auth/context";
import { isAwaitingClose } from "@/lib/cycles/awaiting-close";
import { getEvaluateesRatedBy } from "@/lib/reports/rater-access";

/**
 * Reads + shared types for /admin/ciclos. `server-only`: touches the
 * DB. Types are erased at compile time so client components can
 * `import type` from here without dragging server-only deps into the
 * client bundle (same split as colaboradores/modelos).
 *
 * Scoping mirrors the rest of /admin: admin is auto-scoped by RLS;
 * super_admin picks one company via the EmpresaFilter cookie and the
 * explicit `companyId` predicate is what actually scopes them.
 */

export type CycleStatus = "draft" | "active" | "closed";

export interface CycleRow {
  id: string;
  name: string;
  description: string | null;
  status: CycleStatus;
  evaluationPeriodStart: Date;
  evaluationPeriodEnd: Date;
  responseWindowStart: Date;
  responseWindowEnd: Date;
  hasSelfAssessment: boolean;
  commentsRequired: boolean;
  /** cycles.section_comments (M0046): 'off' | 'optional' | 'required'. */
  sectionComments: string;
  createdAt: Date;
  activatedAt: Date | null;
  closedAt: Date | null;
  // Evaluatee count derived per-row: draft → from draft_state JSON;
  // active/closed → distinct evaluatee_id in cycle_assignments. Lets
  // the list show "3 avaliados" without an N+1.
  evaluateeCount: number;
  /** Active with the response window over: waiting for the cron or the
   *  admin to close it (src/lib/cycles/awaiting-close.ts). */
  awaitingClose: boolean;
}

/** Discriminated result returned by every server action in this CRUD,
 *  same shape as the other admin CRUDs (modelos / categorias). */
export type ActionResult =
  | { ok: true; redirectTo?: string; nextStep?: number }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

/**
 * Lists cycles in the company, optionally filtered by status. ORDER
 * BY created_at DESC so the most recent work bubbles to the top
 * (drafts, then active, then closed — within each status block).
 *
 * Evaluatee count is computed inline:
 *   - drafts: jsonb_array_length on draft_state->'evaluateeIds'
 *     (COALESCE to 0 when the key is missing, e.g. Tela 2 not yet
 *     reached).
 *   - active/closed: distinct evaluatee_id from cycle_assignments
 *     bounded to this cycle. Subquery instead of a join + group-by
 *     because we want exactly one number per cycle row.
 */
export async function listCycles(
  ctx: CompanyContext,
  companyId: string,
  status?: CycleStatus,
): Promise<CycleRow[]> {
  const whereClause =
    status === undefined
      ? eq(cycles.companyId, companyId)
      : and(eq(cycles.companyId, companyId), eq(cycles.status, status));

  const rows = await withTenant(ctx, (tx) =>
    tx
      .select({
        id: cycles.id,
        name: cycles.name,
        description: cycles.description,
        status: cycles.status,
        evaluationPeriodStart: cycles.evaluationPeriodStart,
        evaluationPeriodEnd: cycles.evaluationPeriodEnd,
        responseWindowStart: cycles.responseWindowStart,
        responseWindowEnd: cycles.responseWindowEnd,
        hasSelfAssessment: cycles.hasSelfAssessment,
        commentsRequired: cycles.commentsRequired,
        sectionComments: cycles.sectionComments,
        createdAt: cycles.createdAt,
        activatedAt: cycles.activatedAt,
        closedAt: cycles.closedAt,
        // Drafts count from the draft_state scratch; active/closed are
        // counted from cycle_assignments in a separate query below. A
        // correlated subquery here returns 0 for active/closed: it
        // mis-binds `cycles.id` against the cycle_assignments RLS
        // policy's own `cycles` reference instead of the outer row.
        draftEvaluateeCount: sql<number>`COALESCE(jsonb_array_length(${cycles.draftState}->'evaluateeIds'), 0)::int`,
      })
      .from(cycles)
      .where(whereClause)
      .orderBy(desc(cycles.createdAt)),
  );

  // Distinct evaluatee count per non-draft cycle, straight from
  // cycle_assignments (the frozen source post-activation). One grouped
  // query + JS merge, NOT a correlated subquery — the latter returned 0
  // because it collides with the cycle_assignments RLS policy's own
  // `cycles` reference.
  const nonDraftIds = rows
    .filter((r) => r.status !== "draft")
    .map((r) => r.id);
  const countByCycle = new Map<string, number>();
  if (nonDraftIds.length > 0) {
    const counts = await withTenant(ctx, (tx) =>
      tx
        .select({
          cycleId: cycleAssignments.cycleId,
          n: sql<number>`count(distinct ${cycleAssignments.evaluateeId})::int`,
        })
        .from(cycleAssignments)
        .where(inArray(cycleAssignments.cycleId, nonDraftIds))
        .groupBy(cycleAssignments.cycleId),
    );
    for (const c of counts) countByCycle.set(c.cycleId, c.n);
  }

  const now = new Date();
  return rows.map(({ draftEvaluateeCount, ...rest }) => ({
    ...rest,
    status: rest.status as CycleStatus,
    evaluateeCount:
      rest.status === "draft"
        ? draftEvaluateeCount
        : (countByCycle.get(rest.id) ?? 0),
    awaitingClose: isAwaitingClose(rest, now),
  }));
}

export interface PreconditionResult {
  ok: boolean;
  evaluateeCount: number;
  validSectionCount: number;
  activeTemplateCount: number;
  problems: string[];
}

/**
 * Gate for "Criar ciclo". The wizard depends on three things being
 * already cadastrados:
 *   - more than 5 colaboradores (admin + member, active + onboarded
 *     — same eligibility rule the evaluatee/evaluator pickers use)
 *   - at least 1 active section with ≥ 2 active questions (so the
 *     wizard's modelos can yield a non-trivial response form)
 *   - at least 1 active template
 *
 * Three SELECTs in parallel inside one withTenant. `problems` is
 * filled with the human-readable issue + a link target so the UI can
 * render them as actionable rows on the empty state.
 *
 * Defense in depth: createCycleDraft re-runs this on the server side
 * before INSERTing, so even if the gate UI is bypassed an empty
 * cycle can't be created.
 */
export async function checkPreconditions(
  ctx: CompanyContext,
  companyId: string,
): Promise<PreconditionResult> {
  const result = await withTenant(ctx, async (tx) => {
    const [evaluatees, sectionsWithEnoughQuestions, activeTemplates] =
      await Promise.all([
        tx
          .select({ count: sql<number>`count(*)::int` })
          .from(users)
          .where(
            and(
              eq(users.companyId, companyId),
              inArray(users.role, ["admin", "member"]),
              eq(users.isActive, true),
            ),
          ),
        tx
          .select({ count: sql<number>`count(*)::int` })
          .from(sections)
          .where(
            and(
              eq(sections.companyId, companyId),
              eq(sections.isActive, true),
              sql`(
                SELECT COUNT(*) FROM ${questions}
                WHERE ${questions.sectionId} = ${sections.id}
                  AND ${questions.isActive} = true
              ) >= 2`,
            ),
          ),
        tx
          .select({ count: sql<number>`count(*)::int` })
          .from(templates)
          .where(
            and(
              eq(templates.companyId, companyId),
              eq(templates.isActive, true),
            ),
          ),
      ]);

    return {
      evaluateeCount: evaluatees[0]?.count ?? 0,
      validSectionCount: sectionsWithEnoughQuestions[0]?.count ?? 0,
      activeTemplateCount: activeTemplates[0]?.count ?? 0,
    };
  });

  const problems: string[] = [];
  if (result.evaluateeCount <= 5) {
    problems.push(
      `Cadastre mais colaboradores (atualmente ${result.evaluateeCount}; mínimo de 6 para iniciar um ciclo).`,
    );
  }
  if (result.validSectionCount < 1) {
    problems.push(
      "Cadastre pelo menos uma seção com 2 ou mais perguntas ativas.",
    );
  }
  if (result.activeTemplateCount < 1) {
    problems.push("Crie pelo menos um modelo ativo.");
  }

  return {
    ok: problems.length === 0,
    ...result,
    problems,
  };
}

export interface CycleDraftRow {
  id: string;
  companyId: string;
  name: string;
  description: string | null;
  status: CycleStatus;
  evaluationPeriodStart: Date;
  evaluationPeriodEnd: Date;
  responseWindowStart: Date;
  responseWindowEnd: Date;
  hasSelfAssessment: boolean;
  commentsRequired: boolean;
  /** cycles.section_comments (M0046): 'off' | 'optional' | 'required'. */
  sectionComments: string;
  scaleId: string | null;
  /** Report release (M0041); null only for pre-M0041 cycles. */
  reportReleaseAt: Date | null;
  draftState: Record<string, unknown>;
}

/**
 * Load a single cycle by id+company. Returns null on miss (out of
 * scope, hard-deleted, or wrong company). Caller decides what status
 * means — the wizard host redirects to listagem if status != 'draft',
 * the read-only details page does the opposite.
 */
export async function getCycle(
  ctx: CompanyContext,
  companyId: string,
  cycleId: string,
): Promise<CycleDraftRow | null> {
  const rows = await withTenant(ctx, (tx) =>
    tx
      .select({
        id: cycles.id,
        companyId: cycles.companyId,
        name: cycles.name,
        description: cycles.description,
        status: cycles.status,
        evaluationPeriodStart: cycles.evaluationPeriodStart,
        evaluationPeriodEnd: cycles.evaluationPeriodEnd,
        responseWindowStart: cycles.responseWindowStart,
        responseWindowEnd: cycles.responseWindowEnd,
        hasSelfAssessment: cycles.hasSelfAssessment,
        commentsRequired: cycles.commentsRequired,
        sectionComments: cycles.sectionComments,
        scaleId: cycles.scaleId,
        reportReleaseAt: cycles.reportReleaseAt,
        draftState: cycles.draftState,
      })
      .from(cycles)
      .where(and(eq(cycles.id, cycleId), eq(cycles.companyId, companyId)))
      .limit(1),
  );

  const row = rows[0];
  if (!row) return null;
  return {
    ...row,
    status: row.status as CycleStatus,
    draftState: (row.draftState ?? {}) as Record<string, unknown>,
  };
}

/**
 * Same as `getCycle` but without the company predicate — for the
 * wizard host where super_admin reaches a cycle by id alone and the
 * company is read off the row. RLS still scopes admin to its own
 * tenant; super_admin sees any. Returns null on miss.
 */
export async function getCycleAnyCompany(
  ctx: CompanyContext,
  cycleId: string,
): Promise<CycleDraftRow | null> {
  const rows = await withTenant(ctx, (tx) =>
    tx
      .select({
        id: cycles.id,
        companyId: cycles.companyId,
        name: cycles.name,
        description: cycles.description,
        status: cycles.status,
        evaluationPeriodStart: cycles.evaluationPeriodStart,
        evaluationPeriodEnd: cycles.evaluationPeriodEnd,
        responseWindowStart: cycles.responseWindowStart,
        responseWindowEnd: cycles.responseWindowEnd,
        hasSelfAssessment: cycles.hasSelfAssessment,
        commentsRequired: cycles.commentsRequired,
        sectionComments: cycles.sectionComments,
        scaleId: cycles.scaleId,
        reportReleaseAt: cycles.reportReleaseAt,
        draftState: cycles.draftState,
      })
      .from(cycles)
      .where(eq(cycles.id, cycleId))
      .limit(1),
  );

  const row = rows[0];
  if (!row) return null;
  return {
    ...row,
    status: row.status as CycleStatus,
    draftState: (row.draftState ?? {}) as Record<string, unknown>,
  };
}

export interface AvailableUserRow {
  id: string;
  name: string;
  email: string;
  onboardingCompleted: boolean;
  /** Current title (M0040); frozen per cycle at activation. */
  jobTitle: string | null;
  /** Direct leader (M0040): Tela 5 suggests them as feedback owner. */
  directLeaderId: string | null;
}

/**
 * Pool for both "quem será avaliado" and "quem responde". Active
 * colaboradores (admin + member); pending-onboarding users are
 * included so the admin can plan ahead with the full headcount.
 * The UI surfaces `onboardingCompleted=false` as "Pendente" — a
 * avaliador que ainda não onboardou ficará com `is_completed=false`
 * até logar e responder.
 */
export async function listAvailableUsers(
  ctx: CompanyContext,
  companyId: string,
): Promise<AvailableUserRow[]> {
  return withTenant(ctx, (tx) =>
    tx
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        onboardingCompleted: users.onboardingCompleted,
        jobTitle: users.jobTitle,
        directLeaderId: users.directLeaderId,
      })
      .from(users)
      .where(
        and(
          eq(users.companyId, companyId),
          inArray(users.role, ["admin", "member"]),
          eq(users.isActive, true),
        ),
      )
      .orderBy(asc(users.name)),
  );
}

export interface AvailableTemplateRow {
  id: string;
  name: string;
  description: string | null;
}

/** Active templates for the company — fed into the Tela 4 dropdown. */
export async function listActiveTemplates(
  ctx: CompanyContext,
  companyId: string,
): Promise<AvailableTemplateRow[]> {
  return withTenant(ctx, (tx) =>
    tx
      .select({
        id: templates.id,
        name: templates.name,
        description: templates.description,
      })
      .from(templates)
      .where(
        and(eq(templates.companyId, companyId), eq(templates.isActive, true)),
      )
      .orderBy(asc(templates.name)),
  );
}

export interface AvailableCategoryRow {
  id: string;
  slug: string;
  displayName: string;
  hierarchyLevel: number;
}

/**
 * Categories the admin may pick in Tela 3 (participating roles). The
 * 'self' system slug is excluded — self assignments are populated by
 * the populate_cycle_self_assignments trigger when the cycle has
 * has_self_assessment=true, never by the admin directly. Active rows
 * only; inactive customs disappear from the picker (validate trigger
 * would reject a row with an inactive role anyway).
 */
export async function listParticipatingCategories(
  ctx: CompanyContext,
  companyId: string,
): Promise<AvailableCategoryRow[]> {
  return withTenant(ctx, (tx) =>
    tx
      .select({
        id: evaluatorRoleCategories.id,
        slug: evaluatorRoleCategories.slug,
        displayName: evaluatorRoleCategories.displayName,
        hierarchyLevel: evaluatorRoleCategories.hierarchyLevel,
      })
      .from(evaluatorRoleCategories)
      .where(
        and(
          eq(evaluatorRoleCategories.companyId, companyId),
          eq(evaluatorRoleCategories.isActive, true),
          notInArray(evaluatorRoleCategories.slug, [...STRUCTURAL_ROLE_SLUGS]),
        ),
      )
      .orderBy(
        asc(evaluatorRoleCategories.hierarchyLevel),
        asc(evaluatorRoleCategories.displayName),
      ),
  );
}

export interface AvailableScaleRow {
  id: string;
  name: string;
  labels: string[];
  isSystem: boolean;
}

/**
 * Active answer scales for the company — fed into the Tela 1 selector + its
 * live preview. System scales (Concordância/Frequência/Satisfação) first,
 * then customs, each alphabetical. This only drives the draft-time pick; the
 * cycle freezes the chosen scale's labels at activation (M0026), so archiving
 * a scale (is_active=false) drops it from new cycles without touching cycles
 * that already froze it.
 */
export async function listAvailableScales(
  ctx: CompanyContext,
  companyId: string,
): Promise<AvailableScaleRow[]> {
  return withTenant(ctx, (tx) =>
    tx
      .select({
        id: scales.id,
        name: scales.name,
        labels: scales.labels,
        isSystem: scales.isSystem,
      })
      .from(scales)
      .where(and(eq(scales.companyId, companyId), eq(scales.isActive, true)))
      .orderBy(desc(scales.isSystem), asc(scales.name)),
  );
}

export type CycleSummary = {
  cycle: {
    id: string;
    companyId: string;
    name: string;
    description: string | null;
    status: CycleStatus;
    evaluationPeriodStart: Date;
    evaluationPeriodEnd: Date;
    responseWindowStart: Date;
    responseWindowEnd: Date;
    hasSelfAssessment: boolean;
    commentsRequired: boolean;
    /** cycles.section_comments (M0046). */
    sectionComments: string;
    activatedAt: Date | null;
    closedAt: Date | null;
    /** Report release (M0041); null = released at close. */
    reportReleaseAt: Date | null;
  };
  evaluatees: {
    id: string;
    name: string;
    email: string;
    templateName: string | null;
    /** Feedback owner (M0042); null for cycles activated before it. */
    feedbackOwnerName: string | null;
    respondentCount: number;
    completedCount: number;
  }[];
  participatingCategories: {
    id: string;
    displayName: string;
    hierarchyLevel: number;
  }[];
  totals: {
    assignmentCount: number;
    completedCount: number;
  };
};

/**
 * Read-only summary for an active or closed cycle. Reads from
 * `cycle_assignments` (the frozen source of truth post-activation;
 * `draft_state` is already empty at this point per the
 * `cycles_draft_state_empty_when_active` CHECK).
 *
 * Aggregations are intentionally minimal for v1: per-evaluatee
 * respondent count + completion count, plus the participating
 * categories surfaced from the assignment set. No per-assignment
 * drill-down — that's a future slice.
 */
export async function getCycleSummary(
  ctx: CompanyContext,
  cycleId: string,
): Promise<CycleSummary | null> {
  return withTenant(ctx, async (tx) => {
    const [cycle] = await tx
      .select({
        id: cycles.id,
        companyId: cycles.companyId,
        name: cycles.name,
        description: cycles.description,
        status: cycles.status,
        evaluationPeriodStart: cycles.evaluationPeriodStart,
        evaluationPeriodEnd: cycles.evaluationPeriodEnd,
        responseWindowStart: cycles.responseWindowStart,
        responseWindowEnd: cycles.responseWindowEnd,
        hasSelfAssessment: cycles.hasSelfAssessment,
        commentsRequired: cycles.commentsRequired,
        sectionComments: cycles.sectionComments,
        activatedAt: cycles.activatedAt,
        closedAt: cycles.closedAt,
        reportReleaseAt: cycles.reportReleaseAt,
      })
      .from(cycles)
      .where(eq(cycles.id, cycleId))
      .limit(1);
    if (!cycle) return null;

    const perEvaluatee = await tx
      .select({
        evaluateeId: cycleAssignments.evaluateeId,
        evaluateeName: users.name,
        evaluateeEmail: users.email,
        templateName: templates.name,
        respondentCount: sql<number>`count(*)::int`,
        completedCount: sql<number>`sum(case when ${cycleAssignments.isCompleted} then 1 else 0 end)::int`,
      })
      .from(cycleAssignments)
      .innerJoin(users, eq(users.id, cycleAssignments.evaluateeId))
      .innerJoin(templates, eq(templates.id, cycleAssignments.templateId))
      .where(eq(cycleAssignments.cycleId, cycleId))
      .groupBy(
        cycleAssignments.evaluateeId,
        users.name,
        users.email,
        templates.name,
      )
      .orderBy(asc(users.name));

    const participating = await tx
      .selectDistinct({
        id: evaluatorRoleCategories.id,
        displayName: evaluatorRoleCategories.displayName,
        hierarchyLevel: evaluatorRoleCategories.hierarchyLevel,
      })
      .from(cycleAssignments)
      .innerJoin(
        evaluatorRoleCategories,
        eq(
          evaluatorRoleCategories.id,
          cycleAssignments.evaluatorRoleCategoryId,
        ),
      )
      .where(eq(cycleAssignments.cycleId, cycleId))
      .orderBy(asc(evaluatorRoleCategories.hierarchyLevel));

    const totals = perEvaluatee.reduce(
      (acc, row) => {
        acc.assignmentCount += row.respondentCount;
        acc.completedCount += row.completedCount;
        return acc;
      },
      { assignmentCount: 0, completedCount: 0 },
    );

    // Feedback owners (M0042), by evaluatee.
    const ownerRows = await tx
      .select({
        evaluateeId: cycleEvaluatees.evaluateeId,
        ownerName: users.name,
      })
      .from(cycleEvaluatees)
      .innerJoin(users, eq(users.id, cycleEvaluatees.feedbackOwnerId))
      .where(eq(cycleEvaluatees.cycleId, cycleId));
    const ownerByEvaluatee = new Map(
      ownerRows.map((row) => [row.evaluateeId, row.ownerName]),
    );

    return {
      cycle: {
        ...cycle,
        status: cycle.status as CycleStatus,
      },
      evaluatees: perEvaluatee.map((row) => ({
        id: row.evaluateeId,
        name: row.evaluateeName,
        email: row.evaluateeEmail,
        templateName: row.templateName,
        feedbackOwnerName: ownerByEvaluatee.get(row.evaluateeId) ?? null,
        respondentCount: row.respondentCount,
        completedCount: row.completedCount,
      })),
      participatingCategories: participating,
      totals,
    };
  });
}

/**
 * The evaluatees the signed-in admin rated in this cycle. Their report
 * download is replaced by a notice (docs/ANONYMITY.md §3.13). Always empty
 * for super_admin, who never takes part in a cycle.
 */
export async function listEvaluateesRatedByViewer(
  ctx: CompanyContext,
  cycleId: string,
): Promise<Set<string>> {
  if (ctx.role !== "admin") return new Set();
  return withTenant(ctx, (tx) =>
    getEvaluateesRatedBy(tx, cycleId, ctx.userId),
  );
}

/** One feedback owner's line on the cycle page (board request 21/12/2026,
 *  item 2): how many of the people they give feedback to they have already
 *  released before the cycle's date. */
export interface ReleaseScore {
  ownerId: string;
  ownerName: string;
  /** Everyone this owner gives feedback to in the cycle, with or without a
   *  report. */
  total: number;
  /** How many of them the owner released early (report_releases, M0047). */
  released: number;
}

/**
 * Early releases per feedback owner, by name (CLAUDE.md §6, decision 10).
 * COUNTS ONLY: the evaluatees are never named here, which is what the board
 * asked for ("3 de 6").
 *
 * The denominator is every evaluatee the owner is responsible for, report
 * or not. Counting only people with a report would need the quorum verdict
 * of each one, and RLS hides that verdict from an admin who was one of
 * exactly 2 anonymous raters of the person (M0037): the same owner would
 * show a different total depending on who looks. cycle_evaluatees and
 * report_releases have no such exception for an admin.
 *
 * What a number means: clicks on "Liberar". Nothing here says the feedback
 * conversation happened (docs/ANONYMITY.md §3.15).
 */
export async function listReleaseScoreboard(
  ctx: CompanyContext,
  cycleId: string,
): Promise<ReleaseScore[]> {
  const rows = await withTenant(ctx, (tx) =>
    tx
      .select({
        ownerId: users.id,
        ownerName: users.name,
        total: count(cycleEvaluatees.evaluateeId),
        // count() skips NULL: only evaluatees with a release row.
        released: count(reportReleases.id),
      })
      .from(cycleEvaluatees)
      .innerJoin(users, eq(users.id, cycleEvaluatees.feedbackOwnerId))
      .leftJoin(
        reportReleases,
        and(
          eq(reportReleases.cycleId, cycleEvaluatees.cycleId),
          eq(reportReleases.evaluateeId, cycleEvaluatees.evaluateeId),
        ),
      )
      .where(
        and(
          eq(cycleEvaluatees.cycleId, cycleId),
          isNotNull(cycleEvaluatees.feedbackOwnerId),
        ),
      )
      .groupBy(users.id, users.name)
      .orderBy(asc(users.name)),
  );
  return rows.map((row) => ({
    ownerId: row.ownerId,
    ownerName: row.ownerName,
    total: Number(row.total),
    released: Number(row.released),
  }));
}

/** Companies for the super_admin EmpresaFilter. Empty for non-super
 *  (the filter isn't rendered for them). */
export async function listCompanies(
  ctx: CompanyContext,
): Promise<{ id: string; name: string }[]> {
  if (ctx.role !== "super_admin") return [];
  return withTenant(ctx, (tx) =>
    tx
      .select({ id: companies.id, name: companies.name })
      .from(companies)
      .orderBy(asc(companies.name)),
  );
}
