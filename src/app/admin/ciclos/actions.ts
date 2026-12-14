"use server";

import { and, eq, inArray, notInArray, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { withTenant } from "@/db";
import {
  cycleAssignments,
  cycleEvaluatees,
  cycles,
  evaluatorRoleCategories,
  scales,
  sections,
  templates,
  users,
} from "@/db/schema";
import { runClosingShuffle } from "@/lib/anonymity/shuffle";
import {
  FEEDBACK_OWNER_SLUG,
  STRUCTURAL_ROLE_SLUGS,
} from "@/lib/anonymity/structural-roles";
import {
  readAdminCompanyCookie,
  resolveAdminCompany,
} from "@/lib/auth/admin-company";
import { getCompanyContext, type CompanyContext } from "@/lib/auth/context";
import { SYSTEM_CONTEXT } from "@/lib/auth/system-context";
import { dispatchCycleCloseNotices } from "@/lib/cycles/dispatch-close-notices";
import { dispatchCycleInvitations } from "@/lib/cycles/dispatch-invitations";
import { dispatchCycleResults } from "@/lib/cycles/dispatch-results";
import {
  parseEndDateBRT,
  parseStartDateBRT,
  toDateInputBRT,
} from "@/lib/dates";
import { summarizeError } from "@/lib/error-summary";
import { audit } from "@/lib/logger";
import {
  defaultReleaseYmd,
  isValidReleaseGap,
  MAX_RELEASE_GAP_DAYS,
  MIN_RELEASE_GAP_DAYS,
  releaseGapDays,
} from "@/lib/reports/release";

import {
  checkPreconditions,
  listCompanies,
  type ActionResult,
} from "./queries";
import { feedbackOwnerProblem } from "./feedback-owner";
import { pruneRespondents } from "./respondents";
import {
  DraftStateSchema,
  FeedbackOwnersSchema,
  Step1Schema,
  Step2Schema,
  Step3Schema,
  Step4Schema,
  Step5Schema,
  type DraftState,
  type RespondentEntry,
} from "./schema";

/**
 * Mutations for /admin/ciclos. The wizard writes JSON into
 * `cycles.draft_state` (M0020) one step at a time; the final step
 * (`activateCycle`) expands the JSON into real `cycle_assignments`
 * rows and clears `draft_state` — the CHECK
 * `cycles_draft_state_empty_when_active` makes that clearing
 * structural.
 *
 * Defense-in-depth: every action re-derives the role via
 * `requireManager()` (proxy + layout already gate the page), and
 * `activateCycle` re-runs `checkPreconditions` + a full Zod parse on
 * the draft_state before touching cycle_assignments. A model/section/
 * member deactivation between Tela 1 and "Iniciar ciclo" must surface
 * as a validation error, not a 500 from the validate_cycle_assignment
 * trigger downstream.
 *
 * RLS: super_admin's in-view company comes from the
 * `sonar_admin_company` cookie (resolveAdminCompany). The cycleId
 * pin (eq(cycles.id, …)) is what scopes the per-row updates — RLS
 * filters to the right tenant, and the explicit company match
 * doubles as a "still mine" check for super_admin.
 */

const LIST_PATH = "/admin/ciclos";

async function requireManager(): Promise<CompanyContext> {
  const ctx = await getCompanyContext();
  if (ctx.role === "member") {
    throw new Error("forbidden: member cannot manage ciclos");
  }
  return ctx;
}

/**
 * Returns the company the action should operate in. Admin → own
 * company. Super_admin → the cookie value, re-validated against
 * `listCompanies(ctx)` so a stale/garbage cookie cannot create a
 * draft against an arbitrary company.
 */
async function resolveTargetCompany(
  ctx: CompanyContext,
): Promise<string | null> {
  if (ctx.role === "admin") return ctx.companyId;
  const cookieValue = await readAdminCompanyCookie();
  const cos = await listCompanies(ctx);
  const resolved = resolveAdminCompany(ctx, cos, cookieValue);
  return resolved.companyId;
}

function fieldErrorsFrom(
  issues: { path: PropertyKey[]; message: string }[],
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of issues) {
    const key = String(issue.path[0] ?? "_");
    out[key] ??= issue.message;
  }
  return out;
}

/**
 * Translate DB trigger / constraint errors to human messages. The
 * activation path is the only place these can fire (validate_cycle_
 * assignment, validate_cycle_status_transition, the unique constraint
 * on (cycle_id, evaluator_id, evaluatee_id), and the date CHECKs).
 */
function mapDbError(err: unknown): string {
  const e = (err ?? {}) as {
    code?: string;
    constraint?: string;
    message?: string;
    cause?: { code?: string; constraint?: string; message?: string };
  };
  const code = e.code ?? e.cause?.code;
  const constraint = e.constraint ?? e.cause?.constraint;
  const message = `${e.message ?? ""} ${e.cause?.message ?? ""}`;

  if (constraint === "cycles_response_after_evaluation") {
    return "A janela de resposta deve começar após o fim do período avaliado.";
  }
  if (constraint === "cycles_evaluation_period_ordered") {
    return "O fim do período avaliado deve ser após o início.";
  }
  if (constraint === "cycles_response_window_ordered") {
    return "O fim da janela de resposta deve ser após o início.";
  }
  if (
    code === "23505" &&
    constraint === "cycle_assignments_cycle_evaluator_evaluatee_unique"
  ) {
    return "Mesmo avaliador atribuído duas vezes ao mesmo avaliado.";
  }
  if (code === "P0001") {
    if (message.includes("self-pair")) {
      return "Auto-avaliação é gerada automaticamente — não inclua o próprio avaliado como avaliador.";
    }
    if (message.includes("company")) {
      return "Avaliador, avaliado, categoria e modelo precisam ser da mesma empresa.";
    }
    if (message.includes("status")) {
      return "Ciclo não está em rascunho.";
    }
  }
  console.error("ciclos action — unexpected DB error:", err);
  return "Erro ao salvar ciclo. Tente novamente em alguns instantes.";
}

/**
 * Builder for `draft_state = jsonb_set(...)` updates. The wizard
 * writes step-scoped payloads + bumps the `step` cursor; doing it
 * in two jsonb_set calls in one UPDATE keeps the patch atomic.
 */
function jsonbSetTwo(
  field: string,
  payload: unknown,
  step: number,
): ReturnType<typeof sql> {
  return sql`jsonb_set(
    jsonb_set(${cycles.draftState}, ${`{${field}}`}, ${JSON.stringify(payload)}::jsonb, true),
    '{step}',
    ${JSON.stringify(step)}::jsonb,
    true
  )`;
}

/**
 * Initial dates filled when creating a draft. The admin overrides
 * these on Tela 1; defaults exist only so the INSERT satisfies
 * NOT NULL + the period/window CHECK constraints. Today + 30 + 30 +
 * 30 days picks a window the date CHECKs will accept regardless of
 * how long the admin takes to reach Tela 1.
 */
/**
 * Defaults that mirror the most common cycle the admin will run:
 * "avalie o semestre que acabou de fechar, com janela de 30 dias a
 * partir de hoje". Reduces noise in Tela 1 — the admin only edits
 * what's different.
 *
 * - evaluation period = the last completed semester (H1 of year Y if
 *   today is H2; H2 of year Y-1 if today is H1)
 * - response window = today → today + 30 days
 */
function initialCycleDates(): {
  evaluationPeriodStart: Date;
  evaluationPeriodEnd: Date;
  responseWindowStart: Date;
  responseWindowEnd: Date;
  reportReleaseAt: Date;
} {
  // Placeholders (overwritten in Step 1) but they must satisfy the same
  // BRT-anchored, inclusive-end semantics the form enforces — see
  // src/lib/dates.ts. Derive the semester from the calendar day in BRT.
  const today = new Date();
  const [yStr, mStr] = toDateInputBRT(today).split("-");
  const y = Number(yStr);
  const m = Number(mStr) - 1; // 0-indexed
  // last semester:
  //   - if today is Jan-Jun (m 0..5), last semester is H2 of y-1 (Jul..Dec)
  //   - if today is Jul-Dec (m 6..11), last semester is H1 of y (Jan..Jun)
  const isFirstHalf = m <= 5;
  const evalStartYmd = isFirstHalf ? `${y - 1}-07-01` : `${y}-01-01`;
  const evalEndYmd = isFirstHalf ? `${y - 1}-12-31` : `${y}-06-30`;

  const respStart = parseStartDateBRT(toDateInputBRT(today));
  const respEndDay = new Date(respStart.getTime() + 30 * 24 * 60 * 60 * 1000);

  return {
    evaluationPeriodStart: parseStartDateBRT(evalStartYmd),
    evaluationPeriodEnd: parseEndDateBRT(evalEndYmd),
    responseWindowStart: respStart,
    responseWindowEnd: parseEndDateBRT(toDateInputBRT(respEndDay)),
    // M0041 default: 14 days after the window's last day.
    reportReleaseAt: parseStartDateBRT(
      defaultReleaseYmd(toDateInputBRT(respEndDay)),
    ),
  };
}

/**
 * Step 1 of the wizard requires a draft row to exist (so the URL
 * `/admin/ciclos/[id]/edit?step=1` can persist into it). This action
 * creates the draft with placeholder dates + an empty draft_state +
 * a placeholder name, then redirects to Tela 1 where the admin fills
 * the real values.
 *
 * Re-runs `checkPreconditions` server-side. The UI gate already
 * blocks "Criar ciclo" when preconditions fail, but a manual POST
 * must hit the same wall.
 */
export async function createCycleDraft(): Promise<ActionResult> {
  const ctx = await requireManager();

  const companyId = await resolveTargetCompany(ctx);
  if (!companyId) {
    return {
      ok: false,
      error:
        ctx.role === "super_admin"
          ? "Selecione uma empresa antes de criar um ciclo."
          : "Empresa não encontrada.",
    };
  }

  const pre = await checkPreconditions(ctx, companyId);
  if (!pre.ok) {
    return {
      ok: false,
      error: pre.problems[0] ?? "Pré-condições não atendidas.",
    };
  }

  const dates = initialCycleDates();

  // Seed the draft with the company's default scale (system "Concordância")
  // so every cycle starts with one: the wizard Tela 1 pre-selects this same
  // scale, and the activation freeze (M0026) + the daily cron never face a
  // scale-less draft — which would abort the whole all-or-nothing cron run.
  // The admin can switch it in Tela 1. (If the seed is somehow missing the
  // lookup returns nothing and Tela 1 still sets a scale before activation.)
  const defaultScale = await withTenant(ctx, (tx) =>
    tx
      .select({ id: scales.id })
      .from(scales)
      .where(
        and(
          eq(scales.companyId, companyId),
          eq(scales.name, "Concordância"),
          eq(scales.isSystem, true),
        ),
      )
      .limit(1),
  );

  let createdId: string | undefined;
  try {
    const inserted = await withTenant(ctx, (tx) =>
      tx
        .insert(cycles)
        .values({
          companyId,
          name: "Novo ciclo",
          description: null,
          status: "draft",
          scaleId: defaultScale[0]?.id ?? null,
          evaluationPeriodStart: dates.evaluationPeriodStart,
          evaluationPeriodEnd: dates.evaluationPeriodEnd,
          responseWindowStart: dates.responseWindowStart,
          responseWindowEnd: dates.responseWindowEnd,
          reportReleaseAt: dates.reportReleaseAt,
          commentsRequired: false,
          hasSelfAssessment: true,
        })
        .returning({ id: cycles.id }),
    );
    createdId = inserted[0]?.id;
  } catch (err) {
    return { ok: false, error: mapDbError(err) };
  }
  if (!createdId) {
    return { ok: false, error: "Falha ao criar rascunho." };
  }

  revalidatePath(LIST_PATH);
  return {
    ok: true,
    redirectTo: `${LIST_PATH}/${createdId}/edit?step=1`,
  };
}

/**
 * Load a draft cycle for write, scoping by id + draft status. Returns
 * the company_id so callers can re-validate referential payloads
 * (templates / users / categories) against the right tenant.
 */
async function loadDraftForWrite(
  ctx: CompanyContext,
  cycleId: string,
): Promise<{ companyId: string } | null> {
  const rows = await withTenant(ctx, (tx) =>
    tx
      .select({ companyId: cycles.companyId, status: cycles.status })
      .from(cycles)
      .where(eq(cycles.id, cycleId))
      .limit(1),
  );
  const row = rows[0];
  if (!row) return null;
  if (row.status !== "draft") return null;
  return { companyId: row.companyId };
}

/**
 * Update Tela 1 (basics). UPDATEs the columns directly (they're
 * first-class on the cycles row, not in draft_state) + bumps
 * draft_state.step to 1. The cycle stays in 'draft' so the CHECK
 * `cycles_draft_state_empty_when_active` is irrelevant here.
 */
export async function updateCycleStep1(
  formData: FormData,
): Promise<ActionResult> {
  const ctx = await requireManager();
  const cycleId = formData.get("cycleId");
  if (typeof cycleId !== "string" || cycleId.length === 0) {
    return { ok: false, error: "Ciclo inválido." };
  }

  const parsed = Step1Schema.safeParse({
    name: formData.get("name"),
    description: formData.get("description"),
    evaluationPeriodStart: formData.get("evaluationPeriodStart"),
    evaluationPeriodEnd: formData.get("evaluationPeriodEnd"),
    responseWindowStart: formData.get("responseWindowStart"),
    responseWindowEnd: formData.get("responseWindowEnd"),
    commentsRequired: formData.get("commentsRequired"),
    hasSelfAssessment: formData.get("hasSelfAssessment"),
    scaleId: formData.get("scaleId"),
    releaseGapDays: formData.get("releaseGapDays"),
  });
  if (!parsed.success) {
    return {
      ok: false,
      error: "Verifique os campos.",
      fieldErrors: fieldErrorsFrom(parsed.error.issues),
    };
  }

  const loaded = await loadDraftForWrite(ctx, cycleId);
  if (!loaded) return { ok: false, error: "Rascunho não encontrado." };

  // Re-validate the scale belongs to the cycle's company and is active. The
  // form only offers in-tenant active scales, but the action is the source of
  // truth (same referential re-check as Tela 2/4). RLS already hides
  // cross-tenant scales, so an empty result means invalid.
  const scaleOk = await withTenant(ctx, (tx) =>
    tx
      .select({ id: scales.id })
      .from(scales)
      .where(
        and(
          eq(scales.id, parsed.data.scaleId),
          eq(scales.companyId, loaded.companyId),
          eq(scales.isActive, true),
        ),
      )
      .limit(1),
  );
  if (scaleOk.length === 0) {
    return {
      ok: false,
      error: "Escala inválida.",
      fieldErrors: { scaleId: "Selecione uma escala da empresa." },
    };
  }

  try {
    await withTenant(ctx, (tx) =>
      tx
        .update(cycles)
        .set({
          name: parsed.data.name,
          description: parsed.data.description ?? null,
          evaluationPeriodStart: parsed.data.evaluationPeriodStart,
          evaluationPeriodEnd: parsed.data.evaluationPeriodEnd,
          responseWindowStart: parsed.data.responseWindowStart,
          responseWindowEnd: parsed.data.responseWindowEnd,
          commentsRequired: parsed.data.commentsRequired,
          hasSelfAssessment: parsed.data.hasSelfAssessment,
          scaleId: parsed.data.scaleId,
          reportReleaseAt: parsed.data.reportReleaseAt,
          draftState: sql`jsonb_set(${cycles.draftState}, '{step}', '1'::jsonb, true)`,
          updatedAt: new Date(),
        })
        .where(eq(cycles.id, cycleId)),
    );
  } catch (err) {
    return { ok: false, error: mapDbError(err) };
  }

  revalidatePath(LIST_PATH);
  return { ok: true, nextStep: 2 };
}

/** Tela 2 — evaluatees. Re-validates each id is a manageable user of
 *  the cycle's company. */
export async function updateCycleStep2(
  formData: FormData,
): Promise<ActionResult> {
  const ctx = await requireManager();
  const cycleId = formData.get("cycleId");
  if (typeof cycleId !== "string" || cycleId.length === 0) {
    return { ok: false, error: "Ciclo inválido." };
  }

  const idsRaw = formData.get("evaluateeIds");
  if (typeof idsRaw !== "string") {
    return { ok: false, error: "Payload inválido." };
  }
  let payload: unknown;
  try {
    payload = JSON.parse(idsRaw);
  } catch {
    return { ok: false, error: "Payload inválido." };
  }

  const parsed = Step2Schema.safeParse({ evaluateeIds: payload });
  if (!parsed.success) {
    return {
      ok: false,
      error: "Verifique os avaliados.",
      fieldErrors: fieldErrorsFrom(parsed.error.issues),
    };
  }

  const loaded = await loadDraftForWrite(ctx, cycleId);
  if (!loaded) return { ok: false, error: "Rascunho não encontrado." };

  const valid = await withTenant(ctx, (tx) =>
    tx
      .select({ id: users.id })
      .from(users)
      .where(
        and(
          eq(users.companyId, loaded.companyId),
          inArray(users.id, parsed.data.evaluateeIds),
          inArray(users.role, ["admin", "member"]),
          eq(users.isActive, true),
        ),
      ),
  );
  if (valid.length !== parsed.data.evaluateeIds.length) {
    return {
      ok: false,
      error:
        "Um ou mais avaliados não estão mais disponíveis. Recarregue a página.",
    };
  }

  try {
    await withTenant(ctx, (tx) =>
      tx
        .update(cycles)
        .set({
          draftState: jsonbSetTwo("evaluateeIds", parsed.data.evaluateeIds, 2),
          updatedAt: new Date(),
        })
        .where(eq(cycles.id, cycleId)),
    );
  } catch (err) {
    return { ok: false, error: mapDbError(err) };
  }

  revalidatePath(LIST_PATH);
  return { ok: true, nextStep: 3 };
}

/** Tela 3 — participating categories (excludes the structural ones: self
 *  and feedback_owner). Unchecking a category also removes the evaluators
 *  Tela 5 had assigned under it. */
export async function updateCycleStep3(
  formData: FormData,
): Promise<ActionResult> {
  const ctx = await requireManager();
  const cycleId = formData.get("cycleId");
  if (typeof cycleId !== "string" || cycleId.length === 0) {
    return { ok: false, error: "Ciclo inválido." };
  }

  const idsRaw = formData.get("participatingCategoryIds");
  if (typeof idsRaw !== "string") {
    return { ok: false, error: "Payload inválido." };
  }
  let payload: unknown;
  try {
    payload = JSON.parse(idsRaw);
  } catch {
    return { ok: false, error: "Payload inválido." };
  }

  const parsed = Step3Schema.safeParse({ participatingCategoryIds: payload });
  if (!parsed.success) {
    return {
      ok: false,
      error: "Verifique as categorias.",
      fieldErrors: fieldErrorsFrom(parsed.error.issues),
    };
  }

  const loaded = await loadDraftForWrite(ctx, cycleId);
  if (!loaded) return { ok: false, error: "Rascunho não encontrado." };

  const valid = await withTenant(ctx, (tx) =>
    tx
      .select({ id: evaluatorRoleCategories.id })
      .from(evaluatorRoleCategories)
      .where(
        and(
          eq(evaluatorRoleCategories.companyId, loaded.companyId),
          inArray(
            evaluatorRoleCategories.id,
            parsed.data.participatingCategoryIds,
          ),
          eq(evaluatorRoleCategories.isActive, true),
          notInArray(evaluatorRoleCategories.slug, [...STRUCTURAL_ROLE_SLUGS]),
        ),
      ),
  );
  if (valid.length !== parsed.data.participatingCategoryIds.length) {
    return {
      ok: false,
      error:
        "Uma ou mais categorias não estão mais disponíveis. Recarregue a página.",
    };
  }

  try {
    await withTenant(ctx, async (tx) => {
      // Evaluators already assigned in Tela 5 under a category that is
      // being unchecked leave the draft with it (respondents.ts): Tela 5
      // has no row for them, so they could never be removed there and
      // every save of Tela 5 would be refused.
      const [current] = await tx
        .select({ draftState: cycles.draftState })
        .from(cycles)
        .where(eq(cycles.id, cycleId))
        .limit(1);
      const draft = DraftStateSchema.safeParse(current?.draftState ?? {});
      const savedRespondents = draft.success
        ? draft.data.respondentsByEvaluatee
        : undefined;

      const withCategories = jsonbSetTwo(
        "participatingCategoryIds",
        parsed.data.participatingCategoryIds,
        3,
      );
      const draftState = savedRespondents
        ? sql`jsonb_set(${withCategories}, '{respondentsByEvaluatee}', ${JSON.stringify(
            pruneRespondents(
              savedRespondents,
              parsed.data.participatingCategoryIds,
            ).respondents,
          )}::jsonb, true)`
        : withCategories;

      await tx
        .update(cycles)
        .set({ draftState, updatedAt: new Date() })
        .where(eq(cycles.id, cycleId));
    });
  } catch (err) {
    return { ok: false, error: mapDbError(err) };
  }

  revalidatePath(LIST_PATH);
  return { ok: true, nextStep: 4 };
}

/** Tela 4 — template per evaluatee. Keys must cover all Tela 2
 *  evaluateeIds; values must be active templates of this company. */
export async function updateCycleStep4(
  formData: FormData,
): Promise<ActionResult> {
  const ctx = await requireManager();
  const cycleId = formData.get("cycleId");
  if (typeof cycleId !== "string" || cycleId.length === 0) {
    return { ok: false, error: "Ciclo inválido." };
  }

  const raw = formData.get("templatesByEvaluatee");
  if (typeof raw !== "string") {
    return { ok: false, error: "Payload inválido." };
  }
  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return { ok: false, error: "Payload inválido." };
  }

  const parsed = Step4Schema.safeParse({ templatesByEvaluatee: payload });
  if (!parsed.success) {
    return {
      ok: false,
      error: "Verifique os modelos.",
      fieldErrors: fieldErrorsFrom(parsed.error.issues),
    };
  }

  const loaded = await loadDraftForWrite(ctx, cycleId);
  if (!loaded) return { ok: false, error: "Rascunho não encontrado." };

  // Cross-step invariant: keys must equal the Tela 2 evaluatee set.
  const draftRows = await withTenant(ctx, (tx) =>
    tx
      .select({ draftState: cycles.draftState })
      .from(cycles)
      .where(eq(cycles.id, cycleId))
      .limit(1),
  );
  const draft = (draftRows[0]?.draftState ?? {}) as DraftState;
  const evaluateeIds = draft.evaluateeIds ?? [];
  const keys = Object.keys(parsed.data.templatesByEvaluatee);
  const missing = evaluateeIds.filter(
    (id) => !parsed.data.templatesByEvaluatee[id],
  );
  const extra = keys.filter((k) => !evaluateeIds.includes(k));
  if (missing.length > 0 || extra.length > 0) {
    return {
      ok: false,
      error: "Cada avaliado precisa de um modelo.",
    };
  }

  const templateIds = Array.from(
    new Set(Object.values(parsed.data.templatesByEvaluatee)),
  );
  const validTemplates = await withTenant(ctx, (tx) =>
    tx
      .select({ id: templates.id })
      .from(templates)
      .where(
        and(
          eq(templates.companyId, loaded.companyId),
          inArray(templates.id, templateIds),
          eq(templates.isActive, true),
        ),
      ),
  );
  if (validTemplates.length !== templateIds.length) {
    return {
      ok: false,
      error:
        "Um ou mais modelos não estão mais ativos. Recarregue a página.",
    };
  }

  try {
    await withTenant(ctx, (tx) =>
      tx
        .update(cycles)
        .set({
          draftState: jsonbSetTwo(
            "templatesByEvaluatee",
            parsed.data.templatesByEvaluatee,
            4,
          ),
          updatedAt: new Date(),
        })
        .where(eq(cycles.id, cycleId)),
    );
  } catch (err) {
    return { ok: false, error: mapDbError(err) };
  }

  revalidatePath(LIST_PATH);
  return { ok: true, nextStep: 5 };
}

/** Tela 5 — respondents per evaluatee. Each evaluator must be an
 *  eligible user of this company; each category must be a Tela 3
 *  participating category. Self-pairs are rejected — self rows
 *  belong to `populate_cycle_self_assignments`. */
export async function updateCycleStep5(
  formData: FormData,
): Promise<ActionResult> {
  const ctx = await requireManager();
  const cycleId = formData.get("cycleId");
  if (typeof cycleId !== "string" || cycleId.length === 0) {
    return { ok: false, error: "Ciclo inválido." };
  }

  const raw = formData.get("respondentsByEvaluatee");
  if (typeof raw !== "string") {
    return { ok: false, error: "Payload inválido." };
  }
  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return { ok: false, error: "Payload inválido." };
  }

  const parsed = Step5Schema.safeParse({ respondentsByEvaluatee: payload });
  if (!parsed.success) {
    return {
      ok: false,
      error: "Verifique os avaliadores.",
      fieldErrors: fieldErrorsFrom(parsed.error.issues),
    };
  }
  let ownersPayload: unknown;
  try {
    ownersPayload = JSON.parse(String(formData.get("feedbackOwnersByEvaluatee") ?? "{}"));
  } catch {
    return { ok: false, error: "Payload inválido." };
  }
  const owners = FeedbackOwnersSchema.safeParse(ownersPayload);
  if (!owners.success) {
    return { ok: false, error: "Responsável pelo feedback inválido." };
  }

  const loaded = await loadDraftForWrite(ctx, cycleId);
  if (!loaded) return { ok: false, error: "Rascunho não encontrado." };

  const draftRows = await withTenant(ctx, (tx) =>
    tx
      .select({ draftState: cycles.draftState })
      .from(cycles)
      .where(eq(cycles.id, cycleId))
      .limit(1),
  );
  const draft = (draftRows[0]?.draftState ?? {}) as DraftState;
  const evaluateeIds = new Set(draft.evaluateeIds ?? []);
  const participatingCategoryIds = new Set(
    draft.participatingCategoryIds ?? [],
  );

  // Cross-step invariants.
  for (const [evaluateeId, entries] of Object.entries(
    parsed.data.respondentsByEvaluatee,
  )) {
    if (!evaluateeIds.has(evaluateeId)) {
      return {
        ok: false,
        error: "Avaliado fora da lista. Recarregue a página.",
      };
    }
    for (const entry of entries) {
      if (entry.evaluatorId === evaluateeId) {
        return {
          ok: false,
          error:
            "Auto-avaliação é gerada automaticamente — não inclua o próprio avaliado como avaliador.",
        };
      }
      if (!participatingCategoryIds.has(entry.categoryId)) {
        return {
          ok: false,
          error:
            "Categoria fora das participantes. Recarregue a página.",
        };
      }
    }
  }
  for (const evaluateeId of evaluateeIds) {
    const entries = parsed.data.respondentsByEvaluatee[evaluateeId];
    if (!entries || entries.length < 2) {
      return {
        ok: false,
        error: "Cada avaliado precisa de pelo menos dois avaliadores.",
      };
    }
  }

  const ownerProblem = feedbackOwnerProblem(
    [...evaluateeIds],
    parsed.data.respondentsByEvaluatee,
    owners.data,
  );
  if (ownerProblem) return { ok: false, error: ownerProblem };

  // All evaluator and owner ids must be eligible users of the company.
  const evaluatorIds = new Set<string>(Object.values(owners.data));
  for (const entries of Object.values(parsed.data.respondentsByEvaluatee)) {
    for (const entry of entries) evaluatorIds.add(entry.evaluatorId);
  }
  if (evaluatorIds.size > 0) {
    const valid = await withTenant(ctx, (tx) =>
      tx
        .select({ id: users.id })
        .from(users)
        .where(
          and(
            eq(users.companyId, loaded.companyId),
            inArray(users.id, [...evaluatorIds]),
            inArray(users.role, ["admin", "member"]),
            eq(users.isActive, true),
          ),
        ),
    );
    if (valid.length !== evaluatorIds.size) {
      return {
        ok: false,
        error:
          "Um ou mais avaliadores ou responsáveis não estão mais disponíveis. Recarregue a página.",
      };
    }
  }

  try {
    await withTenant(ctx, (tx) =>
      tx
        .update(cycles)
        .set({
          draftState: sql`jsonb_set(
            ${jsonbSetTwo("respondentsByEvaluatee", parsed.data.respondentsByEvaluatee, 5)},
            '{feedbackOwnersByEvaluatee}',
            ${JSON.stringify(owners.data)}::jsonb,
            true
          )`,
          updatedAt: new Date(),
        })
        .where(eq(cycles.id, cycleId)),
    );
  } catch (err) {
    return { ok: false, error: mapDbError(err) };
  }

  revalidatePath(LIST_PATH);
  return { ok: true, nextStep: 6 };
}

interface ActivationPlan {
  companyId: string;
  evaluateeIds: string[];
  templatesByEvaluatee: Record<string, string>;
  respondentsByEvaluatee: Record<string, RespondentEntry[]>;
  /** M0042: one per evaluatee; never one of their anonymous evaluators. */
  feedbackOwnersByEvaluatee: Record<string, string>;
  /** The company's `feedback_owner` category (M0043): the owner's own,
   *  identified evaluation of each person. */
  feedbackOwnerCategoryId: string;
}

/**
 * Re-run the full per-step parse over the current draft_state +
 * cross-check that nothing the admin chose has been deactivated
 * since. Returns the assembled plan ready to expand into
 * cycle_assignments rows. On any failure, returns the human-readable
 * issue (the activation surfaces it directly).
 */
async function validateForActivation(
  ctx: CompanyContext,
  cycleId: string,
): Promise<
  | { ok: true; plan: ActivationPlan }
  | { ok: false; error: string }
> {
  const rows = await withTenant(ctx, (tx) =>
    tx
      .select({
        companyId: cycles.companyId,
        status: cycles.status,
        purpose: cycles.description,
        draftState: cycles.draftState,
        responseWindowEnd: cycles.responseWindowEnd,
        reportReleaseAt: cycles.reportReleaseAt,
      })
      .from(cycles)
      .where(eq(cycles.id, cycleId))
      .limit(1),
  );
  const row = rows[0];
  if (!row) return { ok: false, error: "Ciclo não encontrado." };
  if (row.status !== "draft") {
    return { ok: false, error: "Ciclo não está em rascunho." };
  }
  // The purpose opens every evaluation and the respondent declares having
  // read it (decision 14/12/2026). Tela 1 requires it; this catches a draft
  // saved before the rule.
  if (!row.purpose || row.purpose.trim() === "") {
    return {
      ok: false,
      error: "Explique o propósito do ciclo (Tela 1).",
    };
  }
  // M0041: every new cycle has a release date (the evaluatee reads the
  // report from it on). Drafts got the default at the migration or at
  // creation; this catches a draft whose date was never set.
  if (!row.reportReleaseAt) {
    return {
      ok: false,
      error: "Defina a liberação do relatório (Tela 1).",
    };
  }
  // The release sits 1 to 30 days after the window's last day (decision
  // 09/12/2026). Tela 1 always saves it that way; this catches a draft
  // saved before the rule, whose date was picked freely. From here on the
  // date is fixed: nothing writes it after the cycle starts.
  const releaseGap = releaseGapDays(
    toDateInputBRT(row.responseWindowEnd),
    toDateInputBRT(row.reportReleaseAt),
  );
  if (!isValidReleaseGap(releaseGap)) {
    return {
      ok: false,
      error: `A liberação do relatório precisa ficar de ${MIN_RELEASE_GAP_DAYS} a ${MAX_RELEASE_GAP_DAYS} dias depois do fim da janela de resposta. Abra a Tela 1 e salve de novo.`,
    };
  }

  const draftParsed = DraftStateSchema.safeParse(row.draftState ?? {});
  if (!draftParsed.success) {
    return { ok: false, error: "Rascunho com formato inválido." };
  }
  const draft = draftParsed.data;

  // Re-run each step parser to catch a draft that was abandoned
  // mid-step (e.g. the row was created with placeholders and the
  // admin never opened Tela 2).
  const evaluateeIds = draft.evaluateeIds ?? [];
  const e2 = Step2Schema.safeParse({ evaluateeIds });
  if (!e2.success) return { ok: false, error: "Defina os avaliados (Tela 2)." };

  const participatingCategoryIds = draft.participatingCategoryIds ?? [];
  const e3 = Step3Schema.safeParse({ participatingCategoryIds });
  if (!e3.success)
    return { ok: false, error: "Defina as categorias participantes (Tela 3)." };

  const templatesByEvaluatee = draft.templatesByEvaluatee ?? {};
  const e4 = Step4Schema.safeParse({ templatesByEvaluatee });
  if (!e4.success)
    return { ok: false, error: "Atribua um modelo a cada avaliado (Tela 4)." };
  for (const id of evaluateeIds) {
    if (!templatesByEvaluatee[id]) {
      return {
        ok: false,
        error: "Há avaliados sem modelo. Volte à Tela 4.",
      };
    }
  }

  const respondentsByEvaluatee = draft.respondentsByEvaluatee ?? {};
  const e5 = Step5Schema.safeParse({ respondentsByEvaluatee });
  if (!e5.success)
    return {
      ok: false,
      error: "Atribua pelo menos dois avaliadores a cada avaliado (Tela 5).",
    };
  for (const id of evaluateeIds) {
    const entries = respondentsByEvaluatee[id];
    if (!entries || entries.length < 2) {
      return {
        ok: false,
        error:
          "Há avaliados com menos de dois avaliadores. Volte à Tela 5.",
      };
    }
  }

  const feedbackOwnersByEvaluatee = draft.feedbackOwnersByEvaluatee ?? {};
  const ownerProblem = feedbackOwnerProblem(
    evaluateeIds,
    respondentsByEvaluatee,
    feedbackOwnersByEvaluatee,
  );
  if (ownerProblem) return { ok: false, error: `${ownerProblem} (Tela 5)` };

  // Active-state checks against the DB. A category/template/member
  // could have been deactivated between Tela N and "Iniciar ciclo".
  const allUserIds = new Set<string>([
    ...evaluateeIds,
    ...Object.values(feedbackOwnersByEvaluatee),
  ]);
  for (const entries of Object.values(respondentsByEvaluatee)) {
    for (const e of entries) allUserIds.add(e.evaluatorId);
  }
  if (allUserIds.size > 0) {
    const ok = await withTenant(ctx, (tx) =>
      tx
        .select({ id: users.id })
        .from(users)
        .where(
          and(
            eq(users.companyId, row.companyId),
            inArray(users.id, [...allUserIds]),
            inArray(users.role, ["admin", "member"]),
            eq(users.isActive, true),
          ),
        ),
    );
    if (ok.length !== allUserIds.size) {
      return {
        ok: false,
        error:
          "Algum colaborador foi desativado depois de selecionado. Recarregue o rascunho.",
      };
    }
  }

  const okCats = await withTenant(ctx, (tx) =>
    tx
      .select({ id: evaluatorRoleCategories.id })
      .from(evaluatorRoleCategories)
      .where(
        and(
          eq(evaluatorRoleCategories.companyId, row.companyId),
          inArray(evaluatorRoleCategories.id, participatingCategoryIds),
          eq(evaluatorRoleCategories.isActive, true),
          notInArray(evaluatorRoleCategories.slug, [...STRUCTURAL_ROLE_SLUGS]),
        ),
      ),
  );
  if (okCats.length !== participatingCategoryIds.length) {
    return {
      ok: false,
      error:
        "Alguma categoria foi desativada depois de selecionada. Recarregue o rascunho.",
    };
  }

  // M0043: the structural category the owner evaluates under (seeded for
  // every company).
  const [ownerCategory] = await withTenant(ctx, (tx) =>
    tx
      .select({ id: evaluatorRoleCategories.id })
      .from(evaluatorRoleCategories)
      .where(
        and(
          eq(evaluatorRoleCategories.companyId, row.companyId),
          eq(evaluatorRoleCategories.slug, FEEDBACK_OWNER_SLUG),
        ),
      )
      .limit(1),
  );
  if (!ownerCategory) {
    return {
      ok: false,
      error: "Categoria “Responsável pelo feedback” não encontrada. Contate o suporte.",
    };
  }

  const templateIds = Array.from(new Set(Object.values(templatesByEvaluatee)));
  const okTpls = await withTenant(ctx, (tx) =>
    tx
      .select({ id: templates.id })
      .from(templates)
      .where(
        and(
          eq(templates.companyId, row.companyId),
          inArray(templates.id, templateIds),
          eq(templates.isActive, true),
        ),
      ),
  );
  if (okTpls.length !== templateIds.length) {
    return {
      ok: false,
      error:
        "Algum modelo foi desativado depois de selecionado. Recarregue o rascunho.",
    };
  }

  // Sections-with-≥2-questions check on each chosen template — a
  // template whose only section was emptied since Tela 4 would
  // produce an empty response form.
  const sectionRows = await withTenant(ctx, (tx) =>
    tx
      .select({ id: sections.id })
      .from(sections)
      .where(
        and(
          eq(sections.companyId, row.companyId),
          eq(sections.isActive, true),
        ),
      ),
  );
  if (sectionRows.length === 0) {
    return {
      ok: false,
      error: "Não há seções ativas suficientes para iniciar o ciclo.",
    };
  }

  return {
    ok: true,
    plan: {
      companyId: row.companyId,
      evaluateeIds,
      templatesByEvaluatee,
      respondentsByEvaluatee,
      feedbackOwnersByEvaluatee,
      feedbackOwnerCategoryId: ownerCategory.id,
    },
  };
}

/**
 * Activate the cycle. In a single withTenant transaction:
 *   1. INSERT cycle_assignments for every (evaluator, evaluatee,
 *      category) tuple in the plan. template_id is the per-evaluatee
 *      pick. snapshot_template_id stays NULL — the snapshot trigger
 *      fills it during step 2.
 *   2. UPDATE cycles SET status='active', draft_state='{}'. This
 *      fires (in cascade): set_cycle_transition_timestamps
 *      (activated_at), trigger_create_cycle_snapshot (snapshot tables
 *      + back-fills snapshot_template_id on the rows we just inserted),
 *      populate_cycle_self_assignments (self rows when
 *      has_self_assessment=true). The CHECK
 *      `cycles_draft_state_empty_when_active` makes the clearing
 *      structural.
 *
 * Self rows are NOT inserted from here — the trigger handles them.
 * Inserting them would race with populate_cycle_self_assignments and
 * hit the unique constraint.
 */
export async function activateCycle(
  formData: FormData,
): Promise<ActionResult> {
  const ctx = await requireManager();
  const cycleId = formData.get("cycleId");
  if (typeof cycleId !== "string" || cycleId.length === 0) {
    return { ok: false, error: "Ciclo inválido." };
  }

  const validation = await validateForActivation(ctx, cycleId);
  if (!validation.ok) return validation;
  const { plan } = validation;

  const assignmentRows: {
    cycleId: string;
    evaluatorId: string;
    evaluateeId: string;
    evaluatorRoleCategoryId: string;
    templateId: string;
  }[] = [];
  for (const evaluateeId of plan.evaluateeIds) {
    const templateId = plan.templatesByEvaluatee[evaluateeId]!;
    const entries = plan.respondentsByEvaluatee[evaluateeId] ?? [];
    for (const entry of entries) {
      assignmentRows.push({
        cycleId,
        evaluatorId: entry.evaluatorId,
        evaluateeId,
        evaluatorRoleCategoryId: entry.categoryId,
        templateId,
      });
    }
    // M0043: the feedback owner evaluates the person too, identified.
    assignmentRows.push({
      cycleId,
      evaluatorId: plan.feedbackOwnersByEvaluatee[evaluateeId]!,
      evaluateeId,
      evaluatorRoleCategoryId: plan.feedbackOwnerCategoryId,
      templateId,
    });
  }

  try {
    await withTenant(ctx, async (tx) => {
      // M0040 + M0042: one row per evaluatee with the title of today and
      // the feedback owner. FIRST, because the assignment trigger (M0043)
      // checks the owner's feedback_owner assignment against these rows.
      // The freeze trigger later finds them and only fills in gaps.
      const evaluateeTitles = await tx
        .select({ id: users.id, jobTitle: users.jobTitle })
        .from(users)
        .where(inArray(users.id, plan.evaluateeIds));
      await tx.insert(cycleEvaluatees).values(
        evaluateeTitles.map((evaluatee) => ({
          cycleId,
          evaluateeId: evaluatee.id,
          jobTitle: evaluatee.jobTitle,
          feedbackOwnerId: plan.feedbackOwnersByEvaluatee[evaluatee.id]!,
        })),
      );
      if (assignmentRows.length > 0) {
        await tx.insert(cycleAssignments).values(assignmentRows);
      }
      // responseWindowStart is intentionally rewritten to "now" at the
      // moment of activation. Step 1 stores a placeholder value (locked
      // to "today" in the UI for visual feedback), but the placeholder
      // can go stale if the admin saves the draft and activates days
      // later — overwriting here guarantees the window opens at the
      // exact instant the cycle goes live, which is also when the
      // invitation emails are dispatched.
      await tx
        .update(cycles)
        .set({
          status: "active",
          responseWindowStart: new Date(),
          draftState: sql`'{}'::jsonb`,
          updatedAt: new Date(),
        })
        .where(eq(cycles.id, cycleId));
    });
  } catch (err) {
    return { ok: false, error: mapDbError(err) };
  }

  // Email dispatch sits OUTSIDE the activation transaction on purpose:
  // Resend latency would hold a Postgres connection open for seconds,
  // and a partial send cannot be rolled back anyway. A throw here must
  // not undo the activation — the cycle is already live; missed mails
  // can be re-dispatched manually later.
  try {
    await dispatchCycleInvitations(ctx, cycleId);
  } catch (err) {
    console.error(`[activateCycle] dispatch threw for cycle ${cycleId}:`, err);
  }

  revalidatePath(LIST_PATH);
  return {
    ok: true,
    redirectTo: `${LIST_PATH}?flash=activated`,
  };
}

/**
 * Close an active cycle NOW (active → closed) and finalize it immediately, so
 * the report is available at once instead of at the next daily cron.
 *
 * Two steps, deliberately in separate transactions: (1) the admin closes their
 * OWN cycle (their right — the status-transition trigger validates
 * active→closed and stamps closed_at); (2) the SYSTEM context runs the closing
 * shuffle (drain pending → responses + write cycle_report_meta) — the SAME
 * finalization the daily cron does, under super_admin because
 * pending_submissions is super_admin-only. The admin triggers it but never sees
 * buffer data. If step 2 throws, the cycle is already closed and the next cron
 * finalizes it, so the close itself never fails on a finalize error.
 */
export async function closeCycle(formData: FormData): Promise<ActionResult> {
  const ctx = await requireManager();
  const cycleId = formData.get("cycleId");
  if (typeof cycleId !== "string" || cycleId.length === 0) {
    return { ok: false, error: "Ciclo inválido." };
  }

  let closed = false;
  try {
    const rows = await withTenant(ctx, (tx) =>
      tx
        .update(cycles)
        .set({ status: "closed", updatedAt: new Date() })
        .where(and(eq(cycles.id, cycleId), eq(cycles.status, "active")))
        .returning({ id: cycles.id }),
    );
    closed = rows.length > 0;
  } catch (err) {
    return { ok: false, error: mapDbError(err) };
  }
  if (!closed) {
    return {
      ok: false,
      error: "Ciclo não está ativo (já encerrado ou ainda em rascunho).",
    };
  }

  // §3.11 external trail: who closed which cycle ahead of the deadline.
  audit.cycleClosed({ cycleId, adminUserId: ctx.userId });

  // Finalize now (see header). Never fails the close — the cron is the backstop.
  try {
    const drained = await withTenant(SYSTEM_CONTEXT, (tx) =>
      runClosingShuffle(tx),
    );
    // §3.11: the buffer was drained — counts only, never content.
    audit.bufferDrain({
      trigger: "admin_close",
      evaluatees: drained.evaluatees,
      rows: drained.shuffled,
      omitted: drained.omitted,
      metaWritten: drained.metaWritten,
    });
  } catch (err) {
    // Name and code only: a failed shuffle insert carries comments in the
    // error message (src/lib/error-summary.ts).
    console.error(
      `[closeCycle] finalize threw for cycle ${cycleId}:`,
      summarizeError(err),
    );
  }

  // E-mails to the evaluatees of THIS cycle, right away (PRODUCT §3.10):
  // the close notice when the report release is still ahead (M0041), the
  // results e-mail when it is not. Outside any transaction; a throw never
  // undoes the close — the daily cron retries whatever is still unmarked.
  // SYSTEM_CONTEXT: sending is a system step (like the finalize above), and
  // under the admin's RLS a rated evaluatee's report meta can be hidden
  // (M0037), which would pick the wrong e-mail variant.
  try {
    await dispatchCycleCloseNotices(SYSTEM_CONTEXT, "admin_close", cycleId);
    await dispatchCycleResults(SYSTEM_CONTEXT, "admin_close", cycleId);
  } catch (err) {
    console.error(
      `[closeCycle] e-mail dispatch threw for ${cycleId}:`,
      summarizeError(err),
    );
  }

  revalidatePath(LIST_PATH);
  revalidatePath(`${LIST_PATH}/${cycleId}`);
  return { ok: true };
}

/**
 * Hard DELETE a draft. Safe: drafts have no cycle_assignments yet
 * (they're inserted only at activation), so no snapshot or historical
 * data exists to lose. Form-action; redirects with a flash.
 */
export async function deleteCycleDraft(formData: FormData): Promise<void> {
  const ctx = await requireManager();
  const id = formData.get("id");
  if (typeof id !== "string" || id.length === 0) {
    redirect(`${LIST_PATH}?error=not_found`);
  }

  let outcome: "ok" | "not_draft" | "not_found" | "unknown" = "ok";
  try {
    const rows = await withTenant(ctx, (tx) =>
      tx
        .delete(cycles)
        .where(and(eq(cycles.id, id), eq(cycles.status, "draft")))
        .returning({ id: cycles.id }),
    );
    if (!rows[0]) {
      // Either not found or the status filter rejected it.
      const stillThere = await withTenant(ctx, (tx) =>
        tx
          .select({ status: cycles.status })
          .from(cycles)
          .where(eq(cycles.id, id))
          .limit(1),
      );
      outcome = stillThere[0] ? "not_draft" : "not_found";
    }
  } catch (err) {
    console.error("deleteCycleDraft unexpected error:", err);
    outcome = "unknown";
  }

  if (outcome === "ok") {
    revalidatePath(LIST_PATH);
    redirect(`${LIST_PATH}?flash=deleted`);
  }
  if (outcome === "not_draft") {
    redirect(`${LIST_PATH}?error=not_draft`);
  }
  if (outcome === "not_found") {
    redirect(`${LIST_PATH}?error=not_found`);
  }
  redirect(`${LIST_PATH}?error=unknown`);
}
